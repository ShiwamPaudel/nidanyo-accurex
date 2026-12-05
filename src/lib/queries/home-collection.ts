import "server-only";
import { and, asc, desc, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { users, roles, collectionJobs, addonRequests, visits, patients, samples, visitTests, sampleTypes, bills, clients, tests } from "@/db/schema";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { dayBounds } from "@/lib/datetime";

/** Active staff whose role includes the collector app. */
export async function listCollectors(labId: string) {
  const roleRows = await db.select({ id: roles.id, permissions: roles.permissions }).from(roles);
  const roleIds = roleRows.filter((r) => (r.permissions ?? []).includes(PERMISSIONS.FIELD_COLLECT)).map((r) => r.id);
  if (roleIds.length === 0) return [];
  return db
    .select({ id: users.id, name: users.name, phone: users.phone })
    .from(users)
    .where(and(eq(users.labId, labId), eq(users.isActive, true), inArray(users.roleId, roleIds)))
    .orderBy(asc(users.name));
}

const jobSelect = {
  job: collectionJobs,
  visitCode: visits.code,
  visitStatus: visits.status,
  priority: visits.priority,
  patientId: patients.id,
  patientName: patients.fullName,
  patientCode: patients.code,
  gender: patients.gender,
  ageValue: patients.ageValue,
  ageUnit: patients.ageUnit,
  patientPhone: patients.phone,
  clientName: clients.name,
};

/** Jobs for the front-desk board (one lab day, or a status filter). */
export async function listJobs(labId: string, opts: { day?: Date; status?: string; collectorId?: string }) {
  const b = dayBounds(opts.day ?? new Date());
  const conds = [eq(collectionJobs.labId, labId)];
  if (opts.status === "open") conds.push(inArray(collectionJobs.status, ["assigned", "en_route", "arrived"]));
  else if (opts.status && opts.status !== "all") conds.push(eq(collectionJobs.status, opts.status as never));
  if (opts.status !== "open") conds.push(gte(collectionJobs.scheduledAt, b.start), lt(collectionJobs.scheduledAt, b.end));
  if (opts.collectorId) conds.push(eq(collectionJobs.collectorId, opts.collectorId));
  const rows = await jobQuery().where(and(...conds)).orderBy(asc(collectionJobs.scheduledAt)).limit(300);
  return withTubes(rows);
}

/** A collector's own jobs: today's and anything still open from earlier, plus upcoming. */
export async function collectorJobs(labId: string, collectorId: string, tab: "today" | "upcoming" | "done") {
  const b = dayBounds(new Date());
  const conds = [eq(collectionJobs.labId, labId), eq(collectionJobs.collectorId, collectorId)];
  if (tab === "today") {
    conds.push(
      or(
        and(gte(collectionJobs.scheduledAt, b.start), lt(collectionJobs.scheduledAt, b.end), ne(collectionJobs.status, "cancelled")),
        and(lt(collectionJobs.scheduledAt, b.start), inArray(collectionJobs.status, ["assigned", "en_route", "arrived", "collected"])),
      )!,
    );
  } else if (tab === "upcoming") {
    conds.push(gte(collectionJobs.scheduledAt, b.end), ne(collectionJobs.status, "cancelled"));
  } else {
    conds.push(inArray(collectionJobs.status, ["delivered", "cancelled"]), gte(collectionJobs.scheduledAt, new Date(b.start.getTime() - 7 * 86400_000)));
  }
  const rows = await jobQuery()
    .where(and(...conds))
    .orderBy(tab === "done" ? desc(collectionJobs.scheduledAt) : asc(collectionJobs.scheduledAt))
    .limit(100);
  return withTubes(rows);
}

const jobQuery = () =>
  db.select(jobSelect).from(collectionJobs).innerJoin(visits, eq(collectionJobs.visitId, visits.id)).innerJoin(patients, eq(visits.patientId, patients.id)).leftJoin(clients, eq(visits.clientId, clients.id));
type JobRow = Awaited<ReturnType<typeof jobQuery>>[number];

async function withTubes(rows: JobRow[]) {
  const visitIds = rows.map((r) => r.job.visitId);
  if (visitIds.length === 0) return [];
  const [tubes, pending] = await Promise.all([
    db
      .select({ visitId: samples.visitId, status: samples.status })
      .from(samples)
      .where(inArray(samples.visitId, visitIds)),
    db
      .select({ visitId: addonRequests.visitId, n: sql<number>`count(*)` })
      .from(addonRequests)
      .where(and(inArray(addonRequests.visitId, visitIds), eq(addonRequests.status, "pending")))
      .groupBy(addonRequests.visitId),
  ]);
  const pendingBy = new Map(pending.map((p) => [p.visitId, Number(p.n)]));
  return rows.map((r) => {
    const t = tubes.filter((x) => x.visitId === r.job.visitId && x.status !== "rejected");
    return {
      ...r,
      tubesTotal: t.length,
      tubesCollected: t.filter((x) => x.status !== "waiting" && x.status !== "recollection").length,
      pendingAddons: pendingBy.get(r.job.visitId) ?? 0,
    };
  });
}
export type JobListRow = Awaited<ReturnType<typeof listJobs>>[number];

/** Everything the collector needs on the job screen. */
export async function getJob(labId: string, jobId: string) {
  const row = (
    await db
      .select({ ...jobSelect, address: patients.address })
      .from(collectionJobs)
      .innerJoin(visits, eq(collectionJobs.visitId, visits.id))
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .leftJoin(clients, eq(visits.clientId, clients.id))
      .where(and(eq(collectionJobs.id, jobId), eq(collectionJobs.labId, labId)))
  ).at(0);
  if (!row) return null;
  const [tubeRows, testRows, addons, bill] = await Promise.all([
    db
      .select({ s: samples, colorHex: sampleTypes.colorHex })
      .from(samples)
      .leftJoin(sampleTypes, eq(samples.sampleTypeId, sampleTypes.id))
      .where(eq(samples.visitId, row.job.visitId))
      .orderBy(asc(samples.createdAt)),
    db
      .select({ name: visitTests.testName, groupName: visitTests.groupName, sampleTypeId: visitTests.sampleTypeId, shortCode: tests.shortCode })
      .from(visitTests)
      .leftJoin(tests, eq(visitTests.testId, tests.id))
      .where(and(eq(visitTests.visitId, row.job.visitId), ne(visitTests.status, "cancelled"))),
    db.select().from(addonRequests).where(eq(addonRequests.visitId, row.job.visitId)).orderBy(desc(addonRequests.createdAt)),
    db.select({ code: bills.code, grandTotal: bills.grandTotal, dueAmount: bills.dueAmount, clientId: bills.clientId }).from(bills).where(and(eq(bills.visitId, row.job.visitId), eq(bills.status, "active"))).then((r) => r.at(0) ?? null),
  ]);
  const tubes = tubeRows
    .filter((t) => t.s.status !== "rejected")
    .map((t) => {
      const forTube = testRows.filter((x) => x.sampleTypeId === t.s.sampleTypeId);
      // Show profiles by their billed name (CBC), loose tests by name.
      const labels = [...new Set(forTube.map((x) => x.groupName ?? x.name))];
      return { ...t.s, colorHex: t.colorHex, tests: labels };
    });
  return { ...row, tubes, addons, bill };
}
export type JobDetail = NonNullable<Awaited<ReturnType<typeof getJob>>>;

/** Pending add-on requests for the front desk, newest first. */
export async function pendingAddons(labId: string) {
  return db
    .select({
      r: addonRequests,
      visitCode: visits.code,
      patientName: patients.fullName,
      patientCode: patients.code,
      clientName: clients.name,
      jobCode: collectionJobs.code,
    })
    .from(addonRequests)
    .innerJoin(visits, eq(addonRequests.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(clients, eq(visits.clientId, clients.id))
    .leftJoin(collectionJobs, eq(addonRequests.jobId, collectionJobs.id))
    .where(and(eq(addonRequests.labId, labId), eq(addonRequests.status, "pending")))
    .orderBy(desc(addonRequests.createdAt))
    .limit(100);
}

export async function recentAddonDecisions(labId: string) {
  return db
    .select({ r: addonRequests, visitCode: visits.code, patientName: patients.fullName })
    .from(addonRequests)
    .innerJoin(visits, eq(addonRequests.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(eq(addonRequests.labId, labId), ne(addonRequests.status, "pending")))
    .orderBy(desc(addonRequests.decidedAt))
    .limit(10);
}

export async function pendingAddonCount(labId: string) {
  const r = await db.select({ n: sql<number>`count(*)`, latest: sql<number>`max(${addonRequests.createdAt})` }).from(addonRequests).where(and(eq(addonRequests.labId, labId), eq(addonRequests.status, "pending")));
  return { n: Number(r[0]?.n ?? 0), latest: Number(r[0]?.latest ?? 0) };
}

/** Visits still waiting for collection that have no open job — for "assign home collection". */
export async function unassignedVisits(labId: string, q?: string) {
  const assigned = db.select({ v: collectionJobs.visitId }).from(collectionJobs).where(and(eq(collectionJobs.labId, labId), ne(collectionJobs.status, "cancelled")));
  const conds = [eq(visits.labId, labId), eq(visits.status, "sample_pending"), sql`${visits.id} not in ${assigned}`];
  if (q) conds.push(or(sql`${visits.code} like ${"%" + q + "%"}`, sql`${patients.fullName} like ${"%" + q + "%"}`, sql`${patients.phone} like ${"%" + q + "%"}`)!);
  return db
    .select({ visitId: visits.id, visitCode: visits.code, patientName: patients.fullName, phone: patients.phone, address: patients.address, visitDate: visits.visitDate })
    .from(visits)
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(...conds))
    .orderBy(desc(visits.visitDate))
    .limit(20);
}
