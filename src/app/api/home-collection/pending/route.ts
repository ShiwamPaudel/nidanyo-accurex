import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { pendingAddonCount } from "@/lib/queries/home-collection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Polled by the front desk: how many collector add-on requests are waiting. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, PERMISSIONS.HOME_COLLECTION_MANAGE)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const r = await pendingAddonCount(user.labId);
  return NextResponse.json(r, { headers: { "cache-control": "no-store" } });
}
