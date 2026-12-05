import type { SessionUser } from "./session";
import { PERMISSIONS } from "@/lib/rbac/permissions";

/** Where a user lands after sign-in: field collectors go to their phone app. */
export function homeRouteFor(user: Pick<SessionUser, "permissions">) {
  const p = user.permissions;
  if (p.includes(PERMISSIONS.FIELD_COLLECT) && !p.includes(PERMISSIONS.DASHBOARD_VIEW)) return "/m";
  return "/dashboard";
}
