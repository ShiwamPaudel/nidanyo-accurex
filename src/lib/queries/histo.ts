import "server-only";
import { db } from "@/db/client";
import { histoCases, histoTemplates, resultEntries, resultValues, visits, patients, clients } from "@/db/schema";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { HISTO_STAGES, type HistoStage } from "@/db/schema/operations";

export const STAGE_LABEL: Record<HistoStage, string> = {
  received: "Received",
  grossed: "Grossed",
  processed: "Processed & embedded",
  slides_ready: "Slides ready",
  reporting: "Reporting",
  signed_out: "Signed out",
};

const caseSelect = {
  c: histoCases,
  entryStatus: resultEntries.status,
  testName: resultEntries.testName,
  visitCode: visits.code,
  referredBy: visits.referredBy,
  patientId: patients.id,
  patientName: patients.fullName,
  patientCode: patients.code,
  gender: patients.gender,
  ageValue: patients.ageValue,
  ageUnit: patients.ageUnit,
  clientName: clients.name,
};

export async function listHistoCases(labId: string, stage: string) {
  const where =
    stage === "open" ? and(eq(histoCases.labId, labId), ne(histoCases.stage, "signed_out"))
    : stage === "all" ? eq(histoCases.labId, labId)
    : and(eq(histoCases.labId, labId), eq(histoCases.stage, stage as HistoStage));
  return db
    .select(caseSelect)
    .from(histoCases)
    .innerJoin(resultEntries, eq(histoCases.resultEntryId, resultEntries.id))
    .innerJoin(visits, eq(histoCases.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(clients, eq(visits.clientId, clients.id))
    .where(where)
    .orderBy(desc(histoCases.createdAt))
    .limit(200);
}

export async function histoStageCounts(labId: string) {
  const rows = await db.select({ stage: histoCases.stage }).from(histoCases).where(eq(histoCases.labId, labId));
  return Object.fromEntries(HISTO_STAGES.map((s) => [s, rows.filter((r) => r.stage === s).length])) as Record<HistoStage, number>;
}

export async function getHistoCase(labId: string, id: string) {
  const row = (
    await db
      .select(caseSelect)
      .from(histoCases)
      .innerJoin(resultEntries, eq(histoCases.resultEntryId, resultEntries.id))
      .innerJoin(visits, eq(histoCases.visitId, visits.id))
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .leftJoin(clients, eq(visits.clientId, clients.id))
      .where(and(eq(histoCases.labId, labId), eq(histoCases.id, id)))
  ).at(0);
  if (!row) return null;
  const values = await db.select().from(resultValues).where(eq(resultValues.resultEntryId, row.c.resultEntryId)).orderBy(asc(resultValues.displayOrder));
  // The patient's earlier cases, with their diagnosis.
  const prev = await db
    .select({ id: histoCases.id, caseNo: histoCases.caseNo, entryId: histoCases.resultEntryId, testName: resultEntries.testName, createdAt: histoCases.createdAt })
    .from(histoCases)
    .innerJoin(resultEntries, eq(histoCases.resultEntryId, resultEntries.id))
    .innerJoin(visits, eq(histoCases.visitId, visits.id))
    .where(and(eq(visits.patientId, row.patientId), ne(histoCases.id, row.c.id)))
    .orderBy(desc(histoCases.createdAt))
    .limit(5);
  const prevDx = prev.length
    ? await db.select({ entryId: resultValues.resultEntryId, value: resultValues.valueText }).from(resultValues).where(and(inArray(resultValues.resultEntryId, prev.map((p) => p.entryId)), eq(resultValues.label, "Diagnosis")))
    : [];
  return { ...row, values, previous: prev.map((p) => ({ ...p, diagnosis: prevDx.find((d) => d.entryId === p.entryId)?.value ?? null })) };
}

export async function listHistoTemplates(labId: string) {
  return db.select().from(histoTemplates).where(eq(histoTemplates.labId, labId)).orderBy(asc(histoTemplates.name));
}
