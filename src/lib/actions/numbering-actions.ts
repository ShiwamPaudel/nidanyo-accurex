"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { labSettings, users } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { verifyPassword } from "@/lib/crypto";
import { rateLimit, rateLimitReset, retryAfterLabel } from "@/lib/rate-limit";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { previewNextBillCode } from "@/lib/numbering";

const ADMIN_ROLES = new Set(["super_admin", "lab_admin"]);
type Mode = "continuous" | "fiscal_year";

/**
 * Switch bill numbers between one running series and a series that restarts
 * every fiscal year. Admins only, and only after they type their password
 * again: the change shows on every bill from then on.
 */
export async function setBillNumbering(input: { mode: Mode; password: string }): Promise<ActionResult<{ next: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    if (!ADMIN_ROLES.has(user.roleKey)) return fail("Only an admin can change bill numbering.");
    if (input.mode !== "continuous" && input.mode !== "fiscal_year") return fail("Choose how bills are numbered.");
    if (!input.password) return fail("Type your password to confirm.");

    const key = `bill-numbering:${user.id}`;
    const limit = await rateLimit(key, 5, 15 * 60);
    if (!limit.ok) return fail(`Too many wrong passwords. Try again in ${retryAfterLabel(limit.retryAfter)}.`);
    const me = (await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id))).at(0);
    if (!me || !(await verifyPassword(input.password, me.hash))) return fail("That password is not right.");
    await rateLimitReset(key);

    const current = (await db.select({ mode: labSettings.billNumbering }).from(labSettings).where(eq(labSettings.labId, user.labId))).at(0);
    if (!current) return fail("Lab settings not found.");
    if (current.mode === input.mode) return fail("Bills are already numbered this way.");

    await db.update(labSettings).set({ billNumbering: input.mode }).where(eq(labSettings.labId, user.labId));
    const next = await previewNextBillCode(user.labId, input.mode);
    const label = input.mode === "fiscal_year" ? "restart every fiscal year" : "one running series";
    await audit(user, "settings.bill_numbering", { entity: "lab_settings", entityId: user.labId, summary: `Bill numbers now ${label}; next bill ${next}`, meta: { from: current.mode, to: input.mode } });
    revalidatePath("/settings/bill-numbering");
    return ok({ next }, `Saved. The next bill will be ${next}.`);
  });
}
