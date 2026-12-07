import "server-only";
import { unstable_cache } from "next/cache";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import {
  activityLogs,
  bills,
  clients,
  collectionJobs,
  departments,
  patients,
  payments,
  resultEntries,
  sampleEvents,
  samples,
  tests,
  visits,
  visitTests,
} from "@/db/schema";
import { dayBounds, fmtDate, labDaysAgo, labYmd } from "@/lib/datetime";
import { approvedTat } from "@/lib/queries/tat";

/*
 * Dashboard numbers. Rules that keep them right:
 *  - Cancelled visits and bills never count. Cancelling a visit leaves its tubes
 *    and result entries as they were, so every queue has to check the visit.
 *  - Days are days at the lab: labDaysAgo in code, labDay() in SQL.
 *  - Collected = payments less refunds, as on Financial Reports.
 *  - Money is only ever fetched by the *Money functions, which the page calls
 *    only for people who may see it.
 */

const num = (v: unknown) => Number(v ?? 0);
const n = sql<number>`count(*)`;
/** `n` rows matching a condition, within a wider query. */
const countIf = (cond: SQL) => sql<number>`coalesce(sum(case when ${cond} then 1 else 0 end), 0)`;
const sumIf = (cond: SQL, value: SQL) => sql<number>`coalesce(sum(case when ${cond} then ${value} else 0 end), 0)`;
/** A timestamp's calendar day at the lab, as YYYY-MM-DD. Not 'localtime': the database server is in UTC. */
const labDay = (col: unknown) => sql<string>`date(${col}, 'unixepoch', '+5 hours', '+45 minutes')`;
const notCancelled = (visitId: unknown) => sql`not exists (select 1 from visits v where v.id = ${visitId} and v.status = 'cancelled')`;
const signedAmount = sql`case when ${payments.kind} = 'refund' then -${payments.amount} else ${payments.amount} end`;
const secs = (d: Date) => Math.floor(d.getTime() / 1000);

// ── Today: work ───────────────────────────────────────────────────────────

/** Where the day's work stands. Live. */
export async function getWorkToday(labId: string) {
  const today = dayBounds();
  const yesterday = labDaysAgo(1);
  const isToday = (col: unknown) => sql`${col} >= ${secs(today.start)}`;

  const [visitRows, sampleRows, collected, entryRows, approvedRows, readyRows, handed, jobs, dues] = await db.batch([
    db
      .select({
        today: countIf(isToday(visits.visitDate)),
        yesterday: countIf(sql`${visits.visitDate} < ${secs(today.start)}`),
        urgent: countIf(sql`${isToday(visits.visitDate)} and ${visits.priority} = 'urgent'`),
        fromClients: countIf(sql`${isToday(visits.visitDate)} and ${visits.clientId} is not null`),
      })
      .from(visits)
      .where(and(eq(visits.labId, labId), gte(visits.visitDate, yesterday), lte(visits.visitDate, today.end), ne(visits.status, "cancelled"))),
    db
      .select({ status: samples.status, n })
      .from(samples)
      .where(and(eq(samples.labId, labId), inArray(samples.status, ["waiting", "recollection"]), notCancelled(samples.visitId)))
      .groupBy(samples.status),
    db
      .select({ n })
      .from(samples)
      .where(and(eq(samples.labId, labId), inArray(samples.status, ["collected", "sent_to_lab", "processing", "completed"]), gte(samples.collectedAt, today.start))),
    // Open tests. One whose tube hasn't been drawn isn't the bench's yet.
    db
      .select({ status: resultEntries.status, n, undrawn: countIf(sql`${samples.status} in ('waiting','recollection','rejected')`), critical: countIf(sql`${resultEntries.hasCritical} = 1`), visits: sql<number>`count(distinct ${resultEntries.visitId})` })
      .from(resultEntries)
      .leftJoin(samples, eq(samples.id, resultEntries.sampleId))
      .where(and(eq(resultEntries.labId, labId), inArray(resultEntries.status, ["pending", "draft", "correction_required", "submitted"]), notCancelled(resultEntries.visitId)))
      .groupBy(resultEntries.status),
    db
      .select({ n, visits: sql<number>`count(distinct ${resultEntries.visitId})` })
      .from(resultEntries)
      .where(and(sql`+${resultEntries.labId} = ${labId}`, sql`+${resultEntries.status} in ('approved','dispatched')`, gte(resultEntries.approvedAt, today.start))),
    db
      .select({ n, unpaid: countIf(sql`${bills.clientId} is null and ${bills.dueAmount} > 0`) })
      .from(visits)
      .leftJoin(bills, eq(bills.visitId, visits.id))
      .where(and(eq(visits.labId, labId), eq(visits.status, "approved"))),
    db.select({ n }).from(visits).where(and(eq(visits.labId, labId), eq(visits.status, "dispatched"), gte(visits.updatedAt, today.start))),
    db
      .select({ n, done: countIf(sql`${collectionJobs.status} in ('collected','delivered')`) })
      .from(collectionJobs)
      .where(and(eq(collectionJobs.labId, labId), gte(collectionJobs.scheduledAt, today.start), lte(collectionJobs.scheduledAt, today.end), ne(collectionJobs.status, "cancelled"))),
    // How many, not how much: the front desk sees this.
    db.select({ n }).from(bills).where(and(eq(bills.labId, labId), eq(bills.status, "active"), gt(bills.dueAmount, 0), sql`${bills.clientId} is null`)),
  ]);

  const tube = (s: string) => num(sampleRows.find((r) => r.status === s)?.n);
  const entry = (s: string) => entryRows.find((r) => r.status === s);
  const onBench = ["pending", "draft", "correction_required"].map(entry);
  return {
    visits: num(visitRows[0]?.today),
    visitsYesterday: num(visitRows[0]?.yesterday),
    urgent: num(visitRows[0]?.urgent),
    fromClients: num(visitRows[0]?.fromClients),
    toCollect: tube("waiting"),
    toRedraw: tube("recollection"),
    collectedToday: num(collected[0]?.n),
    toTest: onBench.reduce((s, e) => s + num(e?.n) - num(e?.undrawn), 0),
    sentBack: num(entry("correction_required")?.n),
    toApprove: num(entry("submitted")?.n),
    toApproveVisits: num(entry("submitted")?.visits),
    toApproveCritical: num(entry("submitted")?.critical),
    reportedToday: num(approvedRows[0]?.n),
    reportedVisitsToday: num(approvedRows[0]?.visits),
    ready: num(readyRows[0]?.n),
    readyUnpaid: num(readyRows[0]?.unpaid),
    handedToday: num(handed[0]?.n),
    homeToday: num(jobs[0]?.n),
    homeDone: num(jobs[0]?.done),
    unpaidBills: num(dues[0]?.n),
  };
}
export type WorkToday = Awaited<ReturnType<typeof getWorkToday>>;

// ── Today: money ──────────────────────────────────────────────────────────

/** Today's money and what is owed. Live. Only for people who may see finances. */
export async function getMoneyToday(labId: string) {
  const start = secs(dayBounds().start);
  const yesterday = labDaysAgo(1);
  const [billed, collected, owed, modes] = await db.batch([
    db
      .select({
        count: countIf(sql`${bills.createdAt} >= ${start}`),
        today: sumIf(sql`${bills.createdAt} >= ${start}`, sql`${bills.grandTotal}`),
        yesterday: sumIf(sql`${bills.createdAt} < ${start}`, sql`${bills.grandTotal}`),
      })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, yesterday))),
    db
      .select({
        today: sumIf(sql`${payments.paidAt} >= ${start}`, signedAmount),
        yesterday: sumIf(sql`${payments.paidAt} < ${start}`, signedAmount),
      })
      .from(payments)
      .innerJoin(bills, eq(bills.id, payments.billId))
      .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), gte(payments.paidAt, yesterday))),
    db
      .select({
        patientDue: sumIf(sql`${bills.clientId} is null`, sql`${bills.dueAmount}`),
        patientBills: countIf(sql`${bills.clientId} is null`),
        clientDue: sumIf(sql`${bills.clientId} is not null`, sql`${bills.dueAmount}`),
        clientBills: countIf(sql`${bills.clientId} is not null`),
      })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gt(bills.dueAmount, 0))),
    db
      .select({ mode: payments.mode, total: sql<number>`coalesce(sum(${signedAmount}), 0)` })
      .from(payments)
      .innerJoin(bills, eq(bills.id, payments.billId))
      .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), sql`${payments.paidAt} >= ${start}`))
      .groupBy(payments.mode),
  ]);
  return {
    bills: num(billed[0]?.count),
    billed: num(billed[0]?.today),
    billedYesterday: num(billed[0]?.yesterday),
    collected: num(collected[0]?.today),
    collectedYesterday: num(collected[0]?.yesterday),
    patientDue: num(owed[0]?.patientDue),
    patientBills: num(owed[0]?.patientBills),
    clientDue: num(owed[0]?.clientDue),
    clientBills: num(owed[0]?.clientBills),
    byMode: modes.map((m) => ({ label: m.mode, value: num(m.total) })).sort((a, b) => b.value - a.value),
  };
}

// ── Analytics (at most every 15 minutes, however many people look) ────────

/** The last `days` days at the lab, oldest first, with today last. Labelled in the lab's calendar, without the year. */
function lastDays(days: number) {
  const { y, m, d } = labYmd(new Date());
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.UTC(y, m - 1, d) - (days - 1 - i) * 86_400_000);
    return { key: day.toISOString().slice(0, 10), label: fmtDate(day).replace(/ \d{4}$/, "") };
  });
}

const CHART_DAYS = 14;

/** Volume, turnaround and quality. No money. */
export const getLabAnalytics = unstable_cache(
  async (labId: string) => {
    const month = labDaysAgo(30);
    const [daily, hours, topTests, tubes, reasons, tat] = await Promise.all([
      db
        .select({ day: labDay(visits.visitDate), clients: countIf(sql`${visits.clientId} is not null`), n })
        .from(visits)
        .where(and(eq(visits.labId, labId), ne(visits.status, "cancelled"), gte(visits.visitDate, labDaysAgo(CHART_DAYS - 1))))
        .groupBy(labDay(visits.visitDate)),
      db
        .select({ hour: sql<string>`strftime('%H', ${visits.visitDate}, 'unixepoch', '+5 hours', '+45 minutes')`, n })
        .from(visits)
        .where(and(eq(visits.labId, labId), ne(visits.status, "cancelled"), gte(visits.visitDate, month)))
        .groupBy(sql`1`),
      // A profile (CBC…) counts as itself, not as its member tests. Billing-only
      // departments (consultation, X-ray) aren't lab tests.
      db
        .select({ name: sql<string>`coalesce(${visitTests.groupName}, ${visitTests.testName})`, n: sql<number>`count(distinct ${visitTests.visitId})` })
        .from(visits)
        .innerJoin(visitTests, eq(visitTests.visitId, visits.id))
        .leftJoin(departments, eq(departments.id, visitTests.departmentId))
        .where(
          and(eq(visits.labId, labId), gte(visits.visitDate, month), ne(visits.status, "cancelled"), ne(visitTests.status, "cancelled"), sql`coalesce(${departments.billingOnly}, 0) = 0`),
        )
        .groupBy(sql`coalesce(${visitTests.groupId}, ${visitTests.testId})`)
        .orderBy(desc(sql`2`))
        .limit(6),
      db.select({ n }).from(samples).where(and(eq(samples.labId, labId), gte(samples.createdAt, month), ne(samples.status, "waiting"))),
      // From the history rather than the tube: redrawing clears the tube's reason.
      db
        .select({ sampleId: samples.id, reason: sampleEvents.note })
        .from(samples)
        .innerJoin(sampleEvents, eq(sampleEvents.sampleId, samples.id))
        .where(and(eq(samples.labId, labId), gte(samples.createdAt, month), inArray(sampleEvents.toStatus, ["rejected", "recollection"]))),
      approvedTat(labId, labDaysAgo(6), dayBounds().end),
    ]);

    // Opening hours: 6am to 9pm, wider if anyone came outside them.
    const byHour = new Map(hours.map((h) => [Number(h.hour), num(h.n)]));
    const from = Math.min(6, ...byHour.keys());
    const to = Math.max(21, ...byHour.keys());

    const reasonCount = new Map<string, number>();
    for (const r of reasons) {
      const key = r.reason?.trim() || "No reason given";
      reasonCount.set(key, (reasonCount.get(key) ?? 0) + 1);
    }
    const rejectedTubes = new Set(reasons.map((r) => r.sampleId)).size;

    // On time is only known for tests that have a target time.
    const onTime = (rows: typeof tat) => {
      const timed = rows.filter((r) => r.tatHours);
      return timed.length ? (timed.filter((r) => r.onTime).length / timed.length) * 100 : null;
    };
    const byDept = new Map<string, typeof tat>();
    for (const r of tat) byDept.set(r.department ?? "Other", [...(byDept.get(r.department ?? "Other") ?? []), r]);

    return {
      daily: lastDays(CHART_DAYS).map(({ key, label }) => {
        const r = daily.find((x) => x.day === key);
        return { label, clients: num(r?.clients), walkIns: num(r?.n) - num(r?.clients) };
      }),
      hours: Array.from({ length: to - from + 1 }, (_, i) => {
        const h = from + i;
        return { label: `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`, count: byHour.get(h) ?? 0 };
      }),
      topTests: topTests.map((t) => ({ label: t.name, value: num(t.n) })),
      rejection: {
        tubes: num(tubes[0]?.n),
        rejected: rejectedTubes,
        reasons: [...reasonCount].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 5),
      },
      onTimePct: onTime(tat),
      departments: [...byDept]
        .map(([name, rows]) => {
          const mins = rows.map((r) => r.minutes).sort((a, b) => a - b);
          return { name, count: rows.length, medianMinutes: mins[Math.floor(mins.length / 2)], onTimePct: onTime(rows) };
        })
        .sort((a, b) => b.count - a.count),
    };
  },
  ["dashboard-lab"],
  { revalidate: 900 },
);
export type LabAnalytics = Awaited<ReturnType<typeof getLabAnalytics>>;

/** Sales, receivables and who sends the work. Only for people who may see finances. */
export const getMoneyAnalytics = unstable_cache(
  async (labId: string) => {
    const month = labDaysAgo(30);
    const since = labDaysAgo(CHART_DAYS - 1);
    const now = secs(new Date());
    const monthBills = and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, month));
    // Days since the bill was made.
    const age = sql`((${now} - ${bills.createdAt}) / 86400)`;

    const [billed, collected, byClient, clientDues, byReferrer, byDept, ageing] = await Promise.all([
      db
        .select({ day: labDay(bills.createdAt), total: sql<number>`sum(${bills.grandTotal})` })
        .from(bills)
        .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, since)))
        .groupBy(labDay(bills.createdAt)),
      db
        .select({ day: labDay(payments.paidAt), total: sql<number>`sum(${signedAmount})` })
        .from(payments)
        .innerJoin(bills, eq(bills.id, payments.billId))
        .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), gte(payments.paidAt, since)))
        .groupBy(labDay(payments.paidAt)),
      db
        .select({ id: clients.id, name: clients.name, creditLimit: clients.creditLimit, billed: sql<number>`sum(${bills.grandTotal})`, patients: n })
        .from(bills)
        .innerJoin(clients, eq(clients.id, bills.clientId))
        .where(monthBills)
        .groupBy(clients.id)
        .orderBy(desc(sql`4`))
        .limit(6),
      db
        .select({ id: bills.clientId, due: sql<number>`sum(${bills.dueAmount})` })
        .from(bills)
        .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gt(bills.dueAmount, 0), isNotNull(bills.clientId)))
        .groupBy(bills.clientId),
      db
        .select({ name: sql<string>`coalesce(nullif(trim(${visits.referredBy}), ''), 'Self / walk-in')`, total: sql<number>`sum(${bills.grandTotal})` })
        .from(bills)
        .innerJoin(visits, eq(visits.id, bills.visitId))
        .where(monthBills)
        .groupBy(sql`1`)
        .orderBy(desc(sql`2`))
        .limit(6),
      // A bill is one amount over many tests (profile prices, discounts), so it
      // is shared among its tests by their list price: the parts add up to the bill.
      db
        .select({
          name: sql<string>`coalesce(${departments.name}, 'Other')`,
          total: sql<number>`sum(${bills.grandTotal} * ${visitTests.price} / (select nullif(sum(x.price), 0) from visit_tests x where x.visit_id = ${visitTests.visitId}))`,
        })
        .from(bills)
        .innerJoin(visitTests, eq(visitTests.visitId, bills.visitId))
        .leftJoin(departments, eq(departments.id, visitTests.departmentId))
        .where(monthBills)
        .groupBy(sql`1`)
        .orderBy(desc(sql`2`))
        .limit(8),
      db
        .select({
          bucket: sql<number>`case when ${age} <= 30 then 0 when ${age} <= 60 then 1 when ${age} <= 90 then 2 else 3 end`,
          total: sql<number>`sum(${bills.dueAmount})`,
        })
        .from(bills)
        .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gt(bills.dueAmount, 0)))
        .groupBy(sql`1`),
    ]);

    const due = new Map(clientDues.map((c) => [c.id, num(c.due)]));
    return {
      daily: lastDays(CHART_DAYS).map(({ key, label }) => ({
        label,
        billed: num(billed.find((r) => r.day === key)?.total),
        collected: num(collected.find((r) => r.day === key)?.total),
      })),
      clients: byClient.map((c) => ({
        id: c.id,
        name: c.name,
        patients: num(c.patients),
        billed: num(c.billed),
        due: due.get(c.id) ?? 0,
        overLimit: c.creditLimit > 0 && (due.get(c.id) ?? 0) > c.creditLimit,
      })),
      referrers: byReferrer.map((r) => ({ label: r.name, value: num(r.total) })),
      departments: byDept.map((r) => ({ label: r.name, value: num(r.total) })).filter((r) => r.value > 0),
      ageing: ["Up to 30 days", "31–60 days", "61–90 days", "Over 90 days"].map((label, i) => ({
        label,
        value: num(ageing.find((a) => Number(a.bucket) === i)?.total),
      })),
    };
  },
  ["dashboard-money"],
  { revalidate: 900 },
);

// ── Short lists ───────────────────────────────────────────────────────────

const LIST = 6;
const visitRow = { visitId: visits.id, code: visits.code, patient: patients.fullName, urgent: sql<number>`${visits.priority} = 'urgent'` };

/** The day's newest visits. */
export async function listVisitsToday(labId: string) {
  return db
    .select({ ...visitRow, status: visits.status, at: visits.visitDate })
    .from(visits)
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .where(and(eq(visits.labId, labId), gte(visits.visitDate, dayBounds().start)))
    .orderBy(desc(visits.visitDate))
    .limit(LIST);
}

/** Tubes to draw: urgent first, then longest waiting. */
export async function listToCollect(labId: string) {
  return db
    .select({ ...visitRow, sampleId: samples.id, tube: samples.sampleTypeName, status: samples.status, at: samples.createdAt })
    .from(samples)
    .innerJoin(visits, eq(visits.id, samples.visitId))
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .where(and(eq(samples.labId, labId), inArray(samples.status, ["waiting", "recollection"]), ne(visits.status, "cancelled")))
    .orderBy(desc(sql`${visits.priority} = 'urgent'`), asc(samples.createdAt))
    .limit(LIST);
}

/** Visits to approve: critical first, then urgent, then longest waiting. */
export async function listToApprove(labId: string) {
  return db
    .select({ ...visitRow, tests: n, critical: sql<number>`max(${resultEntries.hasCritical})`, at: sql<number>`min(${resultEntries.submittedAt})` })
    .from(resultEntries)
    .innerJoin(visits, eq(visits.id, resultEntries.visitId))
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .where(and(eq(resultEntries.labId, labId), eq(resultEntries.status, "submitted"), ne(visits.status, "cancelled")))
    .groupBy(visits.id)
    .orderBy(desc(sql`max(${resultEntries.hasCritical})`), desc(sql`${visits.priority} = 'urgent'`), asc(sql`min(${resultEntries.submittedAt})`))
    .limit(LIST);
}

/** Finished reports still at the desk, longest waiting first. */
export async function listToHandOver(labId: string) {
  return db
    .select({ ...visitRow, unpaid: sql<number>`${bills.clientId} is null and ${bills.dueAmount} > 0`, at: visits.updatedAt })
    .from(visits)
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .leftJoin(bills, eq(bills.visitId, visits.id))
    .where(and(eq(visits.labId, labId), eq(visits.status, "approved")))
    .orderBy(asc(visits.updatedAt))
    .limit(LIST);
}

/** What everyone has been doing. Mentions amounts, so for admins only. */
export async function getRecentActivity(labId: string) {
  return db.select().from(activityLogs).where(eq(activityLogs.labId, labId)).orderBy(desc(activityLogs.createdAt)).limit(LIST + 2);
}
