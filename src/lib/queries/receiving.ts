import "server-only";
import { db } from "@/db/client";
import { sampleManifests, samples, visits, patients, clients, sampleTypes } from "@/db/schema";
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { labDaysAgo } from "@/lib/datetime";

/** Sample rows with patient, tube colour and the tests drawn into each tube. */
async function sampleRows(where: ReturnType<typeof and>) {
  const rows = await db
    .select({
      id: samples.id,
      code: samples.code,
      status: samples.status,
      sampleTypeName: samples.sampleTypeName,
      colorHex: sampleTypes.colorHex,
      collectedAt: samples.collectedAt,
      receivedAt: samples.receivedAt,
      receivedByName: samples.receivedByName,
      receiveCondition: samples.receiveCondition,
      rejectionReason: samples.rejectionReason,
      manifestId: samples.manifestId,
      visitId: visits.id,
      visitCode: visits.code,
      priority: visits.priority,
      clientId: visits.clientId,
      patientName: patients.fullName,
      gender: patients.gender,
      ageValue: patients.ageValue,
      tests: sql<string>`(select group_concat(re.test_name, ', ') from result_entries re where re.sample_id = ${samples.id})`,
    })
    .from(samples)
    .innerJoin(visits, eq(samples.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(sampleTypes, eq(samples.sampleTypeId, sampleTypes.id))
    .where(where)
    .orderBy(samples.code)
    .limit(200);
  return rows;
}
export type ReceivingSample = Awaited<ReturnType<typeof sampleRows>>[number];

/** Open manifests plus those received in the last week, with tube counts. */
export async function listManifests(labId: string) {
  const since = labDaysAgo(7);
  const rows = await db
    .select({
      id: sampleManifests.id,
      code: sampleManifests.code,
      status: sampleManifests.status,
      courierName: sampleManifests.courierName,
      packedAt: sampleManifests.packedAt,
      receivedAt: sampleManifests.receivedAt,
      clientName: clients.name,
      expected: sql<number>`(select count(*) from samples s where s.manifest_id = ${sampleManifests.id})`,
      received: sql<number>`(select count(*) from samples s where s.manifest_id = ${sampleManifests.id} and s.received_at is not null and s.status not in ('rejected','recollection'))`,
      rejected: sql<number>`(select count(*) from samples s where s.manifest_id = ${sampleManifests.id} and s.status in ('rejected','recollection'))`,
    })
    .from(sampleManifests)
    .leftJoin(clients, eq(sampleManifests.clientId, clients.id))
    .where(and(eq(sampleManifests.labId, labId), or(ne(sampleManifests.status, "received"), gte(sampleManifests.createdAt, since))))
    .orderBy(desc(sampleManifests.createdAt))
    .limit(30);
  return rows.map((r) => ({ ...r, expected: Number(r.expected), received: Number(r.received), rejected: Number(r.rejected) }));
}

/** A manifest with its client and every tube in the box. */
export async function getManifest(labId: string, id: string) {
  const m = (await db.select().from(sampleManifests).where(and(eq(sampleManifests.id, id), eq(sampleManifests.labId, labId)))).at(0);
  if (!m) return null;
  const client = m.clientId ? (await db.select().from(clients).where(eq(clients.id, m.clientId))).at(0) ?? null : null;
  const items = await sampleRows(and(eq(samples.labId, labId), eq(samples.manifestId, id)));
  const expected = items.length;
  const rejected = items.filter((s) => s.status === "rejected" || s.status === "recollection").length;
  const received = items.filter((s) => s.receivedAt && s.status !== "rejected" && s.status !== "recollection").length;
  const missing = m.status === "received" ? expected - received - rejected : 0;
  return { manifest: m, client, items, stats: { expected, received, rejected, missing, pending: expected - received - rejected } };
}

/** Resolve a scanned code to a manifest or a sample. */
export async function resolveScan(labId: string, code: string) {
  const c = code.trim().toUpperCase();
  if (!c) return null;
  const m = (await db.select({ id: sampleManifests.id }).from(sampleManifests).where(and(eq(sampleManifests.labId, labId), eq(sampleManifests.code, c)))).at(0);
  if (m) return { kind: "manifest" as const, id: m.id };
  const s = (await db.select({ id: samples.id, manifestId: samples.manifestId }).from(samples).where(and(eq(samples.labId, labId), eq(samples.code, c)))).at(0);
  if (s) return { kind: "sample" as const, id: s.id, manifestId: s.manifestId };
  return { kind: "none" as const };
}

export async function getSampleForReceiving(labId: string, id: string) {
  return (await sampleRows(and(eq(samples.labId, labId), eq(samples.id, id)))).at(0) ?? null;
}

/** In-house tubes collected in the last 2 days that have not been received at the bench. */
export async function pendingInHouse(labId: string) {
  return sampleRows(
    and(
      eq(samples.labId, labId),
      eq(samples.status, "collected"),
      isNull(samples.receivedAt),
      isNull(samples.manifestId),
      gte(samples.collectedAt, labDaysAgo(1)),
    ),
  );
}

/** Collected client tubes that are not yet on any manifest (candidates for a new box). */
export async function manifestCandidates(labId: string, clientId: string) {
  const rows = await db
    .select({ id: samples.id })
    .from(samples)
    .innerJoin(visits, eq(samples.visitId, visits.id))
    .where(and(eq(samples.labId, labId), eq(visits.clientId, clientId), inArray(samples.status, ["collected", "waiting"]), isNull(samples.manifestId), isNull(samples.receivedAt)));
  return rows.map((r) => r.id);
}

/** Receiving stats for today. */
export async function receivingToday(labId: string) {
  const since = labDaysAgo(0);
  const [row] = await db
    .select({
      received: sql<number>`coalesce(sum(case when ${samples.receivedAt} >= ${Math.floor(since.getTime() / 1000)} then 1 else 0 end),0)`,
      rejected: sql<number>`coalesce(sum(case when ${samples.receivedAt} >= ${Math.floor(since.getTime() / 1000)} and ${samples.status} in ('rejected','recollection') then 1 else 0 end),0)`,
    })
    .from(samples)
    .where(eq(samples.labId, labId));
  return { received: Number(row?.received ?? 0), rejected: Number(row?.rejected ?? 0) };
}
