import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { worklistFileRows } from "@/lib/queries/worklists";

export const runtime = "nodejs";

/** Analyzer order file (CSV): the same columns come back with values filled in. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, PERMISSIONS.WORKLIST_VIEW)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const dept = new URL(req.url).searchParams.get("dept");
  if (!dept) return NextResponse.json({ error: "dept required" }, { status: 400 });
  const rows = await worklistFileRows(user.labId, dept);
  const esc = (s: string | number) => {
    const v = String(s);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const csv = ["position,sample_code,patient,test_code,parameter,value", ...rows.map((r) => [r.pos, r.sampleCode, r.patient, r.testCode, r.parameter, ""].map(esc).join(","))].join("\n");
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="worklist-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
