"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { criticalCalls, resultEntries, resultValues } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";

/** Log the phone call that notified a clinician of a critical result. */
export async function logCriticalCall(input: { resultEntryId: string; calledTo: string; readBack: boolean; notes?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CRITICAL_LOG);
    if (!input.calledTo || input.calledTo.trim().length < 3) return fail("Enter who was called (name and role).");
    const e = (await db.select().from(resultEntries).where(and(eq(resultEntries.id, input.resultEntryId), eq(resultEntries.labId, user.labId)))).at(0);
    if (!e) return fail("Result not found.");
    const vals = await db
      .select()
      .from(resultValues)
      .where(and(eq(resultValues.resultEntryId, e.id), sql`${resultValues.flag} in ('critical_low','critical_high')`));
    const analyte = vals.map((v) => v.label).join(", ") || e.testName;
    const value = vals.map((v) => `${v.valueText ?? ""}${v.unit ? ` ${v.unit}` : ""}`.trim()).join(", ") || "—";
    const flag = vals.map((v) => (v.flag === "critical_low" ? "LL" : "HH")).join(",") || "C";
    await db.insert(criticalCalls).values({
      labId: user.labId,
      resultEntryId: e.id,
      visitId: e.visitId,
      analyte,
      value,
      flag,
      calledTo: input.calledTo.trim(),
      readBack: input.readBack,
      notes: input.notes?.trim() || null,
      calledBy: user.id,
      calledByName: user.name,
      calledAt: new Date(),
    });
    await audit(user, "critical.call", { entity: "result_entry", entityId: e.id, summary: `Critical ${analyte} ${value} called to ${input.calledTo.trim()}${input.readBack ? " (read back)" : ""}` });
    revalidatePath("/tat");
    revalidatePath(`/visits/${e.visitId}`);
    return ok(undefined, "Critical call logged");
  });
}
