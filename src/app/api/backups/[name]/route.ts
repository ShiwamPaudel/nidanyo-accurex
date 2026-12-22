import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { readBackup } from "@/lib/backup";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Download one backup. Admins only: it holds every patient's data. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, PERMISSIONS.SETTINGS_MANAGE) || !["super_admin", "lab_admin"].includes(user.roleKey)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  const { name } = await params;
  const stream = await readBackup(name);
  if (!stream) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await audit(user, "backup.download", { entity: "backup", entityId: name, summary: `Downloaded backup ${name}` });
  return new Response(stream, {
    headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="nidanyo-${name}"`, "Cache-Control": "no-store" },
  });
}
