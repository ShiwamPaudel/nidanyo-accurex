import "server-only";
import { db } from "@/db/client";
import { resultEntries, resultValues, visits, patients, bills, reportSignatories, tests, departments } from "@/db/schema";
import { and, asc, desc, eq, inArray, like, or, sql, ne } from "drizzle-orm";
import { getLab } from "@/lib/queries/lab";
import { signatoriesForDepartment } from "@/lib/report-signatories";

/** Visits that have submitted results awaiting approval. */
export async function listApprovalQueue(labId: string, opts: { q?: string } = {}) {
  const term = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const conds = [eq(resultEntries.labId, labId), eq(resultEntries.status, "submitted"), ne(visits.status, "cancelled")];
  if (term) conds.push(or(like(visits.code, term), like(patients.fullName, term), like(patients.phone, term))!);

  const rows = await db
    .select({
      visitId: resultEntries.visitId,
      visitCode: visits.code,
      priority: visits.priority,
      patientName: patients.fullName,
      patientCode: patients.code,
      submitted: sql<number>`count(*)`,
      hasCritical: sql<number>`max(${resultEntries.hasCritical})`,
      hasAbnormal: sql<number>`max(${resultEntries.hasAbnormal})`,
      submittedAt: sql<number>`max(${resultEntries.submittedAt})`,
    })
    .from(resultEntries)
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(...conds))
    .groupBy(resultEntries.visitId)
    .orderBy(desc(sql`max(${resultEntries.submittedAt})`))
    .limit(200);

  return rows.map((r) => ({ ...r, submitted: Number(r.submitted), hasCritical: Number(r.hasCritical) > 0, hasAbnormal: Number(r.hasAbnormal) > 0 }));
}

/** Full review data for a visit (only submitted/approved entries shown). */
export async function getVisitForApproval(labId: string, visitId: string) {
  const visit = (await db.select().from(visits).where(and(eq(visits.id, visitId), eq(visits.labId, labId)))).at(0);
  if (!visit) return null;
  const patient = (await db.select().from(patients).where(eq(patients.id, visit.patientId))).at(0);
  const bill = (await db.select().from(bills).where(eq(bills.visitId, visitId))).at(0);
  const entries = await db
    .select()
    .from(resultEntries)
    .where(and(eq(resultEntries.visitId, visitId), inArray(resultEntries.status, ["submitted", "approved", "correction_required"] as never)))
    .orderBy(asc(resultEntries.testName));
  const entryIds = entries.map((e) => e.id);
  const values = entryIds.length ? await db.select().from(resultValues).where(inArray(resultValues.resultEntryId, entryIds)).orderBy(asc(resultValues.displayOrder)) : [];
  const valuesByEntry = new Map<string, typeof values>();
  for (const v of values) {
    const arr = valuesByEntry.get(v.resultEntryId) ?? [];
    arr.push(v);
    valuesByEntry.set(v.resultEntryId, arr);
  }
  return {
    visit,
    patient,
    bill,
    entries: entries.map((e) => ({ entry: e, values: valuesByEntry.get(e.id) ?? [] })),
  };
}

/** The lab's signature blocks, in configured order. */
export async function listSignatories(labId: string) {
  return db
    .select({
      id: reportSignatories.id,
      name: reportSignatories.name,
      description: reportSignatories.description,
      registrationNo: reportSignatories.registrationNo,
      url: reportSignatories.url,
      allReports: reportSignatories.allReports,
      departmentIds: reportSignatories.departmentIds,
    })
    .from(reportSignatories)
    .where(and(eq(reportSignatories.labId, labId), eq(reportSignatories.isActive, true)))
    .orderBy(asc(reportSignatories.displayOrder), asc(reportSignatories.createdAt));
}

/**
 * How the results now waiting on a visit will be signed.
 *
 * `pick`: the approver chooses from `options`. Otherwise `byEntry` says which
 * blocks sign each waiting test, `options` are those blocks, and `unsigned`
 * names the departments nobody is set up to sign for.
 */
export async function getSigningPlan(labId: string, visitId: string) {
  const [all, { settings }] = await Promise.all([listSignatories(labId), getLab(labId)]);
  const mode = settings?.signatureMode ?? "approver";
  const byEntry = new Map<string, string[]>();
  const unsigned = new Set<string>();
  if (mode === "approver") return { pick: true, options: all, byEntry, unsigned: [] as string[] };

  const waiting = await db
    .select({ id: resultEntries.id, departmentId: tests.departmentId, department: departments.name })
    .from(resultEntries)
    .leftJoin(tests, eq(tests.id, resultEntries.testId))
    .leftJoin(departments, eq(departments.id, tests.departmentId))
    .where(and(eq(resultEntries.visitId, visitId), eq(resultEntries.labId, labId), eq(resultEntries.status, "submitted")));
  for (const e of waiting) {
    const ids = signatoriesForDepartment(all, mode, e.departmentId).map((s) => s.id);
    byEntry.set(e.id, ids);
    if (ids.length === 0) unsigned.add(e.department ?? "tests without a department");
  }
  const used = new Set([...byEntry.values()].flat());
  return { pick: false, options: all.filter((s) => used.has(s.id)), byEntry, unsigned: [...unsigned] };
}
