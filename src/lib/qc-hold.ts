import "server-only";
import { db } from "@/db/client";
import { qcMaterials, qcRuns } from "@/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";

/**
 * Tests whose QC is currently failed: the latest run of any active control
 * material linked to the test is a rejection. Patient results for these tests
 * are held (kept as draft) until a control run passes.
 */
export async function qcHeldTests(labId: string, testIds: string[]): Promise<Map<string, string>> {
  const held = new Map<string, string>();
  if (testIds.length === 0) return held;
  const mats = await db
    .select()
    .from(qcMaterials)
    .where(and(eq(qcMaterials.labId, labId), eq(qcMaterials.isActive, true), inArray(qcMaterials.testId, testIds)));
  for (const m of mats) {
    const last = (await db.select().from(qcRuns).where(eq(qcRuns.materialId, m.id)).orderBy(desc(qcRuns.runAt)).limit(1)).at(0);
    if (last?.status === "rejected" && m.testId) held.set(m.testId, `${m.analyte} L${m.level}`);
  }
  return held;
}
