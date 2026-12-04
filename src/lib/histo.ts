import "server-only";
import { db } from "@/db/client";
import { histoCases, resultEntries, tests } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { nextCode } from "@/lib/numbering";

/**
 * Open a histopathology case (HP-YY-NNNN) for every histopathology test on a
 * visit that does not have one yet. Never throws: case tracking must not
 * block billing.
 */
export async function registerHistoCases(labId: string, visitId: string, actorId?: string | null) {
  try {
    const rows = await db
      .select({ id: resultEntries.id })
      .from(resultEntries)
      .innerJoin(tests, eq(resultEntries.testId, tests.id))
      .where(and(eq(resultEntries.visitId, visitId), eq(resultEntries.labId, labId), eq(tests.resultType, "histopathology")));
    for (const r of rows) {
      const has = (await db.select({ id: histoCases.id }).from(histoCases).where(eq(histoCases.resultEntryId, r.id))).at(0);
      if (has) continue;
      const caseNo = await nextCode(labId, "histo");
      await db.insert(histoCases).values({
        labId,
        caseNo,
        resultEntryId: r.id,
        visitId,
        stage: "received",
        stageTimes: { received: Math.floor(Date.now() / 1000) },
        createdBy: actorId ?? null,
      });
    }
  } catch (e) {
    console.error("histo case registration failed", e);
  }
}

/** Approval of a histopathology result signs the case out. */
export async function signOutHistoCases(entryIds: string[]) {
  try {
    for (const id of entryIds) {
      const c = (await db.select().from(histoCases).where(eq(histoCases.resultEntryId, id))).at(0);
      if (!c || c.stage === "signed_out") continue;
      await db.update(histoCases).set({ stage: "signed_out", stageTimes: { ...c.stageTimes, signed_out: Math.floor(Date.now() / 1000) } }).where(eq(histoCases.id, c.id));
    }
  } catch (e) {
    console.error("histo sign-out failed", e);
  }
}
