"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { backupsEnabled, runBackup } from "@/lib/backup";

/** Make a backup now (Settings → Backups). At most a few an hour: each one reads every row. */
export async function backupNow(): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    if (!["super_admin", "lab_admin"].includes(user.roleKey)) return fail("Only an admin can make a backup.");
    if (!backupsEnabled()) return fail("Backups can't be saved yet. File storage is not connected.");
    const limit = await rateLimit(`backup-now:${user.labId}`, 3, 60 * 60);
    if (!limit.ok) return fail("Three backups were made in the last hour. Try again later.");
    const b = await runBackup("manual");
    await audit(user, "backup.create", { entity: "backup", entityId: b.name, summary: `Backup made by hand (${b.rows} rows)` });
    revalidatePath("/settings/backups");
    return ok(undefined, "Backup saved");
  });
}
