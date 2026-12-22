import "server-only";
import { gzipSync } from "zlib";
import { del, get, list, put } from "@vercel/blob";
import { rawClient } from "@/db/client";
import { labYmd } from "@/lib/datetime";

/**
 * Whole-database backups. Each one is a gzipped SQL file (schema + every row)
 * saved in the PRIVATE Blob store under backups/. A copy is made every night by
 * the cron job (vercel.json) and can be made by hand in Settings → Backups.
 * Copies older than KEEP_DAYS are deleted, but the newest KEEP_MIN always stay.
 * Restore: `npx tsx db/restore-backup.ts <file.sql.gz> <new.db>` (see database.md).
 */
const PREFIX = "backups/";
const KEEP_DAYS = 30;
const KEEP_MIN = 7;
/** Transient tables a restore doesn't need: login throttling and signed-in sessions. */
const SKIP = new Set(["rate_limits", "sessions"]);
const PAGE = 2000;

export const backupsEnabled = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    return `X'${Buffer.from(bytes).toString("hex")}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Every table's CREATE statement and rows, then the indexes, as one SQL script. */
export async function dumpDatabase(): Promise<{ sql: string; tables: number; rows: number }> {
  const schema = await rawClient.execute("select type, name, sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by type = 'index', name");
  const out: string[] = [`-- Nidanyo backup ${new Date().toISOString()}`, "PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
  const indexes: string[] = [];
  let tables = 0;
  let rows = 0;
  for (const r of schema.rows) {
    const type = String(r.type);
    const name = String(r.name);
    if (type !== "table") {
      if (!SKIP.has(name)) indexes.push(`${r.sql};`);
      continue;
    }
    out.push(`${r.sql};`);
    if (SKIP.has(name)) continue;
    tables++;
    // Page by rowid, not OFFSET: OFFSET re-reads every skipped row, and Turso bills rows read.
    let last = -Infinity;
    for (;;) {
      const page = await rawClient.execute({ sql: `select rowid as "__rowid", * from ${ident(name)} where rowid > ? order by rowid limit ${PAGE}`, args: [Number.isFinite(last) ? last : -9007199254740991] });
      if (page.rows.length === 0) break;
      const cols = page.columns.filter((c) => c !== "__rowid");
      const head = `INSERT INTO ${ident(name)} (${cols.map(ident).join(", ")}) VALUES `;
      for (const row of page.rows) {
        out.push(`${head}(${cols.map((c) => literal(row[c])).join(", ")});`);
        rows++;
      }
      last = Number(page.rows[page.rows.length - 1].__rowid);
      if (page.rows.length < PAGE) break;
    }
  }
  out.push(...indexes, "COMMIT;", "");
  return { sql: out.join("\n"), tables, rows };
}

export interface BackupFile {
  pathname: string;
  name: string;
  size: number;
  uploadedAt: Date;
  how: "auto" | "manual";
}

/** Make a backup now and save it. Old copies are tidied afterwards. */
export async function runBackup(how: "auto" | "manual"): Promise<BackupFile & { tables: number; rows: number }> {
  if (!backupsEnabled()) throw new Error("File storage is not connected, so backups can't be saved.");
  const { sql, tables, rows } = await dumpDatabase();
  const gz = gzipSync(Buffer.from(sql, "utf8"), { level: 9 });
  const now = new Date();
  const { y, m, d } = labYmd(now);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", hour12: false }).format(now).replace(":", "");
  const pad = (n: number) => String(n).padStart(2, "0");
  const pathname = `${PREFIX}${y}-${pad(m)}-${pad(d)}-${hm}-${how}.sql.gz`;
  await put(pathname, gz, { access: "private", contentType: "application/gzip", addRandomSuffix: false, allowOverwrite: true });
  await prune();
  return { pathname, name: pathname.slice(PREFIX.length), size: gz.length, uploadedAt: now, how, tables, rows };
}

/** All saved backups, newest first. */
export async function listBackups(): Promise<BackupFile[]> {
  if (!backupsEnabled()) return [];
  const files: BackupFile[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
    for (const b of page.blobs) {
      if (!b.pathname.endsWith(".sql.gz")) continue;
      files.push({ pathname: b.pathname, name: b.pathname.slice(PREFIX.length), size: b.size, uploadedAt: new Date(b.uploadedAt), how: b.pathname.includes("-manual") ? "manual" : "auto" });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
}

async function prune() {
  const files = await listBackups();
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  const old = files.slice(KEEP_MIN).filter((f) => f.uploadedAt.getTime() < cutoff);
  if (old.length > 0) await del(old.map((f) => f.pathname));
}

/** One backup's bytes, for downloading. Only names under backups/ are served. */
export async function readBackup(name: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}-(auto|manual)\.sql\.gz$/.test(name)) return null;
  const file = await get(`${PREFIX}${name}`, { access: "private" });
  return file?.statusCode === 200 ? file.stream : null;
}
