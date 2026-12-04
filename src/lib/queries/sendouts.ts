import "server-only";
import { db } from "@/db/client";
import { sendouts, partnerLabs, visits, patients, resultEntries } from "@/db/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

export async function listSendouts(labId: string, status: string) {
  const conds = [eq(sendouts.labId, labId)];
  if (status === "to_send") conds.push(eq(sendouts.status, "to_send"));
  else if (status === "sent") conds.push(eq(sendouts.status, "sent"));
  else if (status === "received") conds.push(eq(sendouts.status, "received"));
  const rows = await db
    .select({
      s: sendouts,
      visitCode: visits.code,
      patientName: patients.fullName,
      patientCode: patients.code,
      entryStatus: resultEntries.status,
    })
    .from(sendouts)
    .innerJoin(visits, eq(sendouts.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(resultEntries, eq(sendouts.resultEntryId, resultEntries.id))
    .where(and(...conds))
    .orderBy(desc(sendouts.createdAt))
    .limit(200);
  return rows;
}

export async function sendoutStats(labId: string) {
  const [r] = await db
    .select({
      toSend: sql<number>`coalesce(sum(case when ${sendouts.status} = 'to_send' then 1 else 0 end),0)`,
      sent: sql<number>`coalesce(sum(case when ${sendouts.status} = 'sent' then 1 else 0 end),0)`,
      overdue: sql<number>`coalesce(sum(case when ${sendouts.status} = 'sent' and ${sendouts.expectedAt} < unixepoch() then 1 else 0 end),0)`,
      monthCost: sql<number>`coalesce(sum(case when ${sendouts.status} != 'cancelled' and ${sendouts.createdAt} >= unixepoch() - 30*86400 then ${sendouts.cost} else 0 end),0)`,
    })
    .from(sendouts)
    .where(eq(sendouts.labId, labId));
  return { toSend: Number(r?.toSend ?? 0), sent: Number(r?.sent ?? 0), overdue: Number(r?.overdue ?? 0), monthCost: Number(r?.monthCost ?? 0) };
}

export async function listPartnerLabs(labId: string) {
  return db.select().from(partnerLabs).where(eq(partnerLabs.labId, labId)).orderBy(desc(partnerLabs.isActive), asc(partnerLabs.name));
}

/** Pending tests on a visit that can be referred out (not already on a send-out). */
export async function sendoutCandidates(labId: string, visitCode: string) {
  const v = (await db.select().from(visits).where(and(eq(visits.labId, labId), eq(visits.code, visitCode.trim().toUpperCase())))).at(0);
  if (!v) return null;
  const entries = await db
    .select({ id: resultEntries.id, testName: resultEntries.testName, status: resultEntries.status })
    .from(resultEntries)
    .where(and(eq(resultEntries.visitId, v.id), inArray(resultEntries.status, ["pending", "draft"])));
  const taken = entries.length
    ? new Set((await db.select({ id: sendouts.resultEntryId }).from(sendouts).where(and(inArray(sendouts.resultEntryId, entries.map((e) => e.id)), sql`${sendouts.status} != 'cancelled'`))).map((r) => r.id))
    : new Set<string>();
  const p = (await db.select().from(patients).where(eq(patients.id, v.patientId))).at(0);
  return { visitId: v.id, visitCode: v.code, patientName: p?.fullName ?? "", tests: entries.filter((e) => !taken.has(e.id)) };
}
