/**
 * Turn a backup (Settings → Backups → Download) into a SQLite database file.
 *
 *   npx tsx db/restore-backup.ts nidanyo-2026-12-22-0200-auto.sql.gz restored.db
 *
 * Writes only to a NEW local file and refuses anything else, so it can never
 * touch the live database. Open the file to look at it, or load it into a new
 * Turso database with `turso db import restored.db`.
 */
import { existsSync, readFileSync } from "fs";
import { gunzipSync } from "zlib";
import { createClient } from "@libsql/client";

async function main() {
  const [src, target] = process.argv.slice(2);
  if (!src || !target) {
    console.error("Usage: npx tsx db/restore-backup.ts <backup.sql.gz> <new-file.db>");
    process.exit(1);
  }
  if (/^(libsql|https?|wss?):/i.test(target)) throw new Error("The target must be a local file path, not a database address.");
  if (existsSync(target)) throw new Error(`${target} already exists. Choose a new file name.`);
  const raw = readFileSync(src);
  const sql = (src.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8");
  const client = createClient({ url: `file:${target}` });
  await client.executeMultiple(sql);
  const tables = await client.execute("select count(*) n from sqlite_master where type = 'table'");
  console.log(`Restored into ${target}: ${tables.rows[0].n} tables.`);
  client.close();
}

main().catch((e) => {
  console.error("Restore failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
