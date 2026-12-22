import "server-only";
import { and, desc, eq, inArray, lt, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { resultEntries, resultValues, visits } from "@/db/schema";

export interface PreviousResult {
  value: string;
  flag: string | null;
  unit: string | null;
  at: Date | null;
  visitCode: string;
}

/** Key for a test's single value or one of its parameters. */
export const prevKey = (testId: string, parameterId: string | null) => `${testId}|${parameterId ?? "single"}`;

/**
 * The patient's last approved value for each of these tests, from an earlier
 * visit, so a new result can be compared with it. Keyed by prevKey().
 */
export async function getPreviousResults(labId: string, patientId: string, visit: { id: string; visitDate: Date }, testIds: string[]): Promise<Map<string, PreviousResult>> {
  const out = new Map<string, PreviousResult>();
  if (!patientId || testIds.length === 0) return out;
  const rows = await db
    .select({
      testId: resultEntries.testId,
      parameterId: resultValues.parameterId,
      value: resultValues.valueText,
      flag: resultValues.flag,
      unit: resultValues.unit,
      approvedAt: resultEntries.approvedAt,
      visitCode: visits.code,
    })
    .from(resultValues)
    .innerJoin(resultEntries, eq(resultEntries.id, resultValues.resultEntryId))
    .innerJoin(visits, eq(visits.id, resultEntries.visitId))
    .where(
      and(
        eq(visits.labId, labId),
        eq(visits.patientId, patientId),
        ne(visits.id, visit.id),
        ne(visits.status, "cancelled"),
        lt(visits.visitDate, visit.visitDate),
        inArray(resultEntries.testId, [...new Set(testIds)]),
        inArray(resultEntries.status, ["approved", "dispatched"] as never),
      ),
    )
    .orderBy(desc(visits.visitDate))
    .limit(500);
  for (const r of rows) {
    const k = prevKey(r.testId, r.parameterId);
    if (out.has(k) || r.value == null || r.value === "") continue;
    out.set(k, { value: r.value, flag: r.flag && r.flag !== "normal" ? r.flag : null, unit: r.unit, at: r.approvedAt, visitCode: r.visitCode });
  }
  return out;
}
