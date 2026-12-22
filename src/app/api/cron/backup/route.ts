import { NextResponse } from "next/server";
import { runBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Nightly backup, called by Vercel Cron (vercel.json). Vercel sends
 * "Authorization: Bearer <CRON_SECRET>"; without that secret set in the
 * project, the route refuses every call.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const b = await runBackup("auto");
    return NextResponse.json({ ok: true, name: b.name, size: b.size, tables: b.tables, rows: b.rows });
  } catch (e) {
    console.error("[backup] failed", e);
    return NextResponse.json({ ok: false, error: "backup failed" }, { status: 500 });
  }
}
