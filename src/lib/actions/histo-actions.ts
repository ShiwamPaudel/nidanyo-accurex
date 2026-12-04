"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { histoCases, histoTemplates } from "@/db/schema";
import { HISTO_STAGES, type HistoStage } from "@/db/schema/operations";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";

const refresh = (id?: string) => {
  revalidatePath("/histopathology");
  if (id) revalidatePath(`/histopathology/${id}`);
};

const caseSchema = z.object({
  id: z.string(),
  specimen: z.string().trim().max(200).optional().nullable(),
  clinicalHistory: z.string().trim().max(1000).optional().nullable(),
  blocks: z.coerce.number().int().min(0).max(99),
  slides: z.coerce.number().int().min(0).max(199),
  stain: z.string().trim().max(60).optional().nullable(),
  templateId: z.string().optional().nullable(),
});

export async function saveHistoCase(input: z.input<typeof caseSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.RESULT_ENTER);
    const p = caseSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
    const d = p.data;
    await db
      .update(histoCases)
      .set({ specimen: d.specimen || null, clinicalHistory: d.clinicalHistory || null, blocks: d.blocks, slides: d.slides, stain: d.stain || null, templateId: d.templateId || null, updatedBy: user.id })
      .where(and(eq(histoCases.id, d.id), eq(histoCases.labId, user.labId)));
    refresh(d.id);
    return ok(undefined, "Case details saved");
  });
}

/** Move a case to a bench stage (forward, or back to correct a mistake). Sign-out happens on approval. */
export async function setHistoStage(input: { id: string; stage: HistoStage }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.RESULT_ENTER);
    if (!HISTO_STAGES.includes(input.stage) || input.stage === "signed_out") return fail("Sign-out happens when the pathologist approves the report.");
    const c = (await db.select().from(histoCases).where(and(eq(histoCases.id, input.id), eq(histoCases.labId, user.labId)))).at(0);
    if (!c) return fail("Case not found.");
    if (c.stage === "signed_out") return fail("This case is already signed out.");
    const idx = HISTO_STAGES.indexOf(input.stage);
    const times = { ...c.stageTimes };
    for (const s of HISTO_STAGES.slice(idx + 1)) delete times[s];
    times[input.stage] = times[input.stage] ?? Math.floor(Date.now() / 1000);
    for (const s of HISTO_STAGES.slice(0, idx)) times[s] = times[s] ?? times[input.stage];
    await db.update(histoCases).set({ stage: input.stage, stageTimes: times, updatedBy: user.id }).where(eq(histoCases.id, c.id));
    await audit(user, "histo.stage", { entity: "histo_case", entityId: c.id, summary: `${c.caseNo} → ${input.stage.replace("_", " ")}` });
    refresh(c.id);
    return ok(undefined, `${c.caseNo} moved to ${input.stage.replace("_", " ")}`);
  });
}

const templateSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter a template name").max(80),
  gross: z.string().trim().max(3000).optional().nullable(),
  microscopic: z.string().trim().max(5000).optional().nullable(),
  diagnosis: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function saveHistoTemplate(input: z.input<typeof templateSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.RESULT_ENTER);
    const p = templateSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
    const d = p.data;
    const values = { name: d.name, gross: d.gross || null, microscopic: d.microscopic || null, diagnosis: d.diagnosis || null, isActive: d.isActive };
    if (d.id) await db.update(histoTemplates).set(values).where(and(eq(histoTemplates.id, d.id), eq(histoTemplates.labId, user.labId)));
    else await db.insert(histoTemplates).values({ ...values, labId: user.labId });
    refresh();
    return ok(undefined, d.id ? "Template updated" : "Template added");
  });
}
