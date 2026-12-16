"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { recordSync, syncStep, type SyncStep } from "@/lib/catalog-sync";

/**
 * One step of Sync. The screen calls it until `next` is null, passing back the
 * start time so edits made while it runs still count as waiting afterwards.
 */
export async function syncCatalog(input: { after: string | null; startedAt: number | null }): Promise<ActionResult<SyncStep & { startedAt: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_MANAGE);
    // Sync rewrites approved reports, so it also needs the right to approve.
    await authorize(PERMISSIONS.APPROVAL_ACT);
    const startedAt = Math.min(Number(input.startedAt) || Date.now(), Date.now());
    const step = await syncStep(user, input.after || null);
    if (step.reports || step.pending) {
      await audit(user, "catalog.sync", {
        entity: "catalog",
        summary: `Synced tests and profiles: ${step.reports} approved report${step.reports === 1 ? "" : "s"}, ${step.pending} pending visit${step.pending === 1 ? "" : "s"}, ${step.testsAdded} test${step.testsAdded === 1 ? "" : "s"} added, ${step.testsRemoved} removed`,
        meta: { flagChanges: step.flagged.map((f) => f.code) },
      });
    }
    if (!step.next) {
      await recordSync(user.labId, new Date(startedAt));
      revalidatePath("/", "layout");
    }
    return ok({ ...step, startedAt });
  });
}
