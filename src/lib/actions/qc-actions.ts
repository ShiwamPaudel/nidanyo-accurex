"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { qcMaterials, qcRuns } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { evaluateWestgard, zScore } from "@/lib/qc";

const refresh = () => {
  revalidatePath("/qc");
  revalidatePath("/worklists");
};

/** Enter today's control values (any subset of materials) and evaluate each. */
export async function enterQcRuns(input: { values: { materialId: string; value: number }[] }): Promise<ActionResult<{ rejected: string[]; warnings: string[] }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.QC_ENTER);
    const entries = input.values.filter((v) => Number.isFinite(v.value));
    if (entries.length === 0) return fail("Enter at least one control value.");
    const now = new Date();
    const rejected: string[] = [];
    const warnings: string[] = [];
    for (const e of entries) {
      const m = (await db.select().from(qcMaterials).where(and(eq(qcMaterials.id, e.materialId), eq(qcMaterials.labId, user.labId)))).at(0);
      if (!m) continue;
      const history = (await db.select({ z: qcRuns.zScore }).from(qcRuns).where(and(eq(qcRuns.materialId, m.id), lt(qcRuns.runAt, now))).orderBy(asc(qcRuns.runAt))).map((r) => r.z).slice(-12);
      const z = zScore(e.value, m.mean, m.sd);
      const ev = evaluateWestgard(history, z);
      await db.insert(qcRuns).values({
        labId: user.labId,
        materialId: m.id,
        value: e.value,
        zScore: Math.round(z * 100) / 100,
        status: ev.status,
        violations: ev.violations,
        enteredBy: user.id,
        enteredByName: user.name,
        runAt: now,
      });
      const label = `${m.analyte} L${m.level}`;
      if (ev.status === "rejected") rejected.push(`${label} (${ev.violations.join(", ")})`);
      if (ev.status === "warning") warnings.push(label);
    }
    await audit(user, "qc.run", { summary: `Entered ${entries.length} QC values${rejected.length ? ` — rejected: ${rejected.join("; ")}` : ""}` });
    if (rejected.length) await activity(user, "qc_rejected", `QC rejected: ${rejected.join("; ")} — patient results held`);
    refresh();
    return ok(
      { rejected, warnings },
      rejected.length ? `QC rejected for ${rejected.join("; ")} — patient results for those tests are on hold` : warnings.length ? `QC accepted with warnings: ${warnings.join(", ")}` : "QC accepted — all rules pass",
    );
  });
}

/** Record the corrective action for a rejected run. */
export async function saveCorrectiveAction(input: { runId: string; text: string; reviewedByName?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.QC_MANAGE);
    if (!input.text || input.text.trim().length < 5) return fail("Please describe the corrective action.");
    const r = (await db.select().from(qcRuns).where(and(eq(qcRuns.id, input.runId), eq(qcRuns.labId, user.labId)))).at(0);
    if (!r) return fail("QC run not found.");
    await db.update(qcRuns).set({ correctiveAction: input.text.trim(), reviewedByName: input.reviewedByName || user.name }).where(eq(qcRuns.id, r.id));
    await audit(user, "qc.corrective", { entity: "qc_run", entityId: r.id, summary: `Corrective action: ${input.text.trim()}` });
    refresh();
    return ok(undefined, "Corrective action recorded");
  });
}

const materialSchema = z.object({
  id: z.string().optional().nullable(),
  analyte: z.string().trim().min(2).max(80),
  testId: z.string().optional().nullable(),
  analyzerId: z.string().optional().nullable(),
  level: z.coerce.number().int().min(1).max(3),
  lotNo: z.string().trim().min(1).max(40),
  unit: z.string().trim().max(20).optional().nullable(),
  mean: z.coerce.number(),
  sd: z.coerce.number().positive("SD must be above zero"),
  expiry: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function saveQcMaterial(input: z.input<typeof materialSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.QC_MANAGE);
    const parsed = materialSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    const values = {
      analyte: d.analyte,
      testId: d.testId || null,
      analyzerId: d.analyzerId || null,
      level: d.level,
      lotNo: d.lotNo,
      unit: d.unit || null,
      mean: d.mean,
      sd: d.sd,
      expiryDate: d.expiry ? new Date(d.expiry) : null,
      isActive: d.isActive,
    };
    if (d.id) await db.update(qcMaterials).set(values).where(and(eq(qcMaterials.id, d.id), eq(qcMaterials.labId, user.labId)));
    else await db.insert(qcMaterials).values({ ...values, labId: user.labId });
    await audit(user, "qc.material", { summary: `${d.id ? "Updated" : "Added"} QC material ${d.analyte} L${d.level} lot ${d.lotNo}` });
    refresh();
    return ok(undefined, d.id ? "Control material updated" : "Control material added");
  });
}
