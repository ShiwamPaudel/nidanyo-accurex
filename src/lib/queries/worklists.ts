import "server-only";
import { db } from "@/db/client";
import { analyzers, departments, resultEntries, samples, visits, patients, clients, tests, testParameters, resultValues } from "@/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { labDaysAgo } from "@/lib/datetime";

/** Departments that run lab work (billing-only ones never get a bench). */
export async function benchDepartments(labId: string) {
  return db
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(and(eq(departments.labId, labId), eq(departments.isActive, true), eq(departments.billingOnly, false)))
    .orderBy(asc(departments.displayOrder));
}

export type WorklistStatus = "queued" | "on_analyzer" | "result_received" | "needs_review" | "draft" | "correction" | "awaiting_approval" | "auto_verified";

const RANK: Record<WorklistStatus, number> = {
  correction: 0,
  queued: 1,
  on_analyzer: 2,
  needs_review: 3,
  result_received: 4,
  draft: 4,
  awaiting_approval: 5,
  auto_verified: 6,
};

/**
 * The bench worklist for a department: one row per tube, with its tests and
 * the least-advanced state among them (that is where the tube is "stuck").
 */
export async function getWorklist(labId: string, departmentId: string) {
  const since = labDaysAgo(3);
  const rows = await db
    .select({
      entryId: resultEntries.id,
      entryStatus: resultEntries.status,
      testName: resultEntries.testName,
      shortCode: tests.shortCode,
      hasCritical: resultEntries.hasCritical,
      hasAbnormal: resultEntries.hasAbnormal,
      analyzerId: resultEntries.analyzerId,
      sentAt: resultEntries.sentToAnalyzerAt,
      source: resultEntries.resultSource,
      sampleId: samples.id,
      sampleCode: samples.code,
      sampleStatus: samples.status,
      collectedAt: samples.collectedAt,
      visitId: visits.id,
      visitCode: visits.code,
      priority: visits.priority,
      patientName: patients.fullName,
      gender: patients.gender,
      ageValue: patients.ageValue,
      clientName: clients.name,
    })
    .from(resultEntries)
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .innerJoin(samples, eq(resultEntries.sampleId, samples.id))
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(clients, eq(visits.clientId, clients.id))
    .where(
      and(
        eq(resultEntries.labId, labId),
        eq(tests.departmentId, departmentId),
        inArray(samples.status, ["collected", "sent_to_lab", "processing", "completed"]),
        // Implied by the next line, but this one can use an index.
        inArray(resultEntries.status, ["pending", "draft", "correction_required", "submitted"]),
        sql`(${resultEntries.status} in ('pending','draft','correction_required') or (${resultEntries.status} = 'submitted' and ${resultEntries.updatedAt} >= ${Math.floor(since.getTime() / 1000)}))`,
        sql`${visits.status} != 'cancelled'`,
      ),
    )
    .orderBy(asc(samples.collectedAt))
    .limit(400);

  // Critical parameter names for "Needs review · K+ 6.9"
  const critIds = rows.filter((r) => r.hasCritical && r.entryStatus !== "pending").map((r) => r.entryId);
  const critVals = critIds.length
    ? await db
        .select({ entryId: resultValues.resultEntryId, label: resultValues.label, value: resultValues.valueText })
        .from(resultValues)
        .where(and(inArray(resultValues.resultEntryId, critIds), sql`${resultValues.flag} in ('critical_low','critical_high')`))
    : [];
  const critByEntry = new Map(critVals.map((c) => [c.entryId, `${c.label} ${c.value ?? ""}`.trim()]));

  const bySample = new Map<string, { sample: (typeof rows)[number]; tests: string[]; entryIds: string[]; status: WorklistStatus; note: string | null; analyzerId: string | null }>();
  for (const r of rows) {
    let st: WorklistStatus;
    if (r.entryStatus === "correction_required") st = "correction";
    else if (r.entryStatus === "pending") st = r.sentAt ? "on_analyzer" : "queued";
    else if (r.entryStatus === "draft") st = r.source === "analyzer" ? (r.hasCritical || r.hasAbnormal ? "needs_review" : "result_received") : "draft";
    else st = r.source === "analyzer" && !r.hasAbnormal ? "auto_verified" : "awaiting_approval";
    const cur = bySample.get(r.sampleId);
    const note = st === "needs_review" ? critByEntry.get(r.entryId) ?? "flagged value" : null;
    if (!cur) {
      bySample.set(r.sampleId, { sample: r, tests: [r.shortCode || r.testName], entryIds: [r.entryId], status: st, note, analyzerId: r.analyzerId });
    } else {
      cur.tests.push(r.shortCode || r.testName);
      cur.entryIds.push(r.entryId);
      if (RANK[st] < RANK[cur.status]) cur.status = st;
      if (note && !cur.note) cur.note = note;
      cur.analyzerId ??= r.analyzerId;
    }
  }
  const list = [...bySample.values()].sort((a, b) => {
    const pa = a.sample.priority === "urgent" ? 0 : 1;
    const pb = b.sample.priority === "urgent" ? 0 : 1;
    return pa - pb || new Date(a.sample.collectedAt ?? 0).getTime() - new Date(b.sample.collectedAt ?? 0).getTime();
  });
  return list.map((x, i) => ({ ...x, pos: i + 1 }));
}
export type WorklistRow = Awaited<ReturnType<typeof getWorklist>>[number];

/** Analyzers with today's result counts, optionally for one department. */
export async function listAnalyzers(labId: string, departmentId?: string) {
  const since = labDaysAgo(0);
  const rows = await db
    .select({
      id: analyzers.id,
      name: analyzers.name,
      departmentId: analyzers.departmentId,
      protocol: analyzers.protocol,
      bridgeId: analyzers.bridgeId,
      direction: analyzers.direction,
      connection: analyzers.connection,
      lastResultAt: analyzers.lastResultAt,
      notes: analyzers.notes,
      isActive: analyzers.isActive,
      resultsToday: sql<number>`(select count(*) from result_entries re where re.analyzer_id = analyzers.id and re.result_source = 'analyzer' and re.updated_at >= ${Math.floor(since.getTime() / 1000)})`,
    })
    .from(analyzers)
    .where(and(eq(analyzers.labId, labId), departmentId ? eq(analyzers.departmentId, departmentId) : sql`1=1`))
    .orderBy(asc(analyzers.name));
  return rows.map((r) => ({ ...r, resultsToday: Number(r.resultsToday) }));
}

/**
 * Rows for the analyzer order file: one line per parameter of every queued or
 * on-analyzer test, in worklist order. The same columns come back in the
 * result file (with the value filled in).
 */
export async function worklistFileRows(labId: string, departmentId: string) {
  const wl = await getWorklist(labId, departmentId);
  const open = wl.filter((w) => w.status === "queued" || w.status === "on_analyzer");
  const entryIds = open.flatMap((w) => w.entryIds);
  if (entryIds.length === 0) return [];
  const entries = await db
    .select({ id: resultEntries.id, testId: resultEntries.testId, status: resultEntries.status, sampleId: resultEntries.sampleId, shortCode: tests.shortCode, testName: tests.name })
    .from(resultEntries)
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .where(inArray(resultEntries.id, entryIds));
  const params = await db
    .select({ testId: testParameters.testId, name: testParameters.name, order: testParameters.displayOrder })
    .from(testParameters)
    .where(and(inArray(testParameters.testId, [...new Set(entries.map((e) => e.testId))]), eq(testParameters.isActive, true)))
    .orderBy(asc(testParameters.displayOrder));
  const paramsByTest = new Map<string, string[]>();
  for (const p of params) paramsByTest.set(p.testId, [...(paramsByTest.get(p.testId) ?? []), p.name]);

  const out: { pos: number; sampleCode: string; patient: string; testCode: string; parameter: string }[] = [];
  for (const w of open) {
    for (const e of entries.filter((x) => x.sampleId === w.sample.sampleId && x.status === "pending")) {
      const ps = paramsByTest.get(e.testId);
      for (const p of ps && ps.length ? ps : [""]) {
        out.push({ pos: w.pos, sampleCode: w.sample.sampleCode, patient: w.sample.patientName, testCode: e.shortCode || e.testName, parameter: p });
      }
    }
  }
  return out;
}
