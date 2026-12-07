import "server-only";
import { and, asc, eq, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { qcMaterials, qcRuns } from "@/db/schema";
import { notifyQcRejected } from "@/lib/notify";
import { evaluateWestgard, zScore, type QcStatus } from "@/lib/qc";

/**
 * Record one control measurement and evaluate it against the Westgard rules
 * using the material's previous 12 runs. Used by manual QC entry and by the
 * analyzer interface (control sample IDs).
 */
export async function recordQcRun(
  labId: string,
  materialId: string,
  value: number,
  actor: { id: string | null; name: string },
  at = new Date(),
): Promise<{ material: typeof qcMaterials.$inferSelect; status: QcStatus; violations: string[]; label: string } | null> {
  const m = (await db.select().from(qcMaterials).where(and(eq(qcMaterials.id, materialId), eq(qcMaterials.labId, labId)))).at(0);
  if (!m) return null;
  const history = (await db.select({ z: qcRuns.zScore }).from(qcRuns).where(and(eq(qcRuns.materialId, m.id), lt(qcRuns.runAt, at))).orderBy(asc(qcRuns.runAt))).map((r) => r.z).slice(-12);
  const z = zScore(value, m.mean, m.sd);
  const ev = evaluateWestgard(history, z);
  await db.insert(qcRuns).values({
    labId,
    materialId: m.id,
    value,
    zScore: Math.round(z * 100) / 100,
    status: ev.status,
    violations: ev.violations,
    enteredBy: actor.id,
    enteredByName: actor.name,
    runAt: at,
  });
  if (ev.status === "rejected") notifyQcRejected(labId, m.id, `${m.analyte} L${m.level}`);
  return { material: m, status: ev.status, violations: ev.violations, label: `${m.analyte} L${m.level}` };
}
