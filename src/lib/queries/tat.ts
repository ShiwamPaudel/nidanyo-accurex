import "server-only";
import { db } from "@/db/client";
import { criticalCalls, departments, resultEntries, resultValues, samples, tests, visits, visitTests, patients, clients } from "@/db/schema";
import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { dayBounds, labDaysAgo } from "@/lib/datetime";

const ms = (d: Date | number | null | undefined) => (d == null ? null : new Date(d).getTime());

/** The clock starts when the tube reaches the lab (or is drawn, for in-house collection). */
const startOf = (r: { receivedAt: Date | null; collectedAt: Date | null }) => ms(r.receivedAt) ?? ms(r.collectedAt);

export type TatStage = "Awaiting run" | "On analyzer" | "Result entry" | "Correction" | "Approval";

/** Tests approved in a window with their turnaround against the promised time. */
export async function approvedTat(labId: string, from: Date, to: Date) {
  const rows = await db
    .select({
      testId: resultEntries.testId,
      testName: resultEntries.testName,
      groupName: visitTests.groupName,
      sampleId: resultEntries.sampleId,
      tatHours: tests.tatHours,
      department: departments.name,
      approvedAt: resultEntries.approvedAt,
      receivedAt: samples.receivedAt,
      collectedAt: samples.collectedAt,
    })
    .from(resultEntries)
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .innerJoin(samples, eq(resultEntries.sampleId, samples.id))
    .leftJoin(visitTests, eq(resultEntries.visitTestId, visitTests.id))
    .leftJoin(departments, eq(tests.departmentId, departments.id))
    .where(and(eq(resultEntries.labId, labId), isNotNull(resultEntries.approvedAt), gte(resultEntries.approvedAt, from), lt(resultEntries.approvedAt, to)));
  const list = rows
    .map((r) => {
      const s = startOf(r);
      const e = ms(r.approvedAt);
      if (s == null || e == null || e < s) return null;
      const minutes = (e - s) / 60000;
      // A profile (CBC, LFT…) is reported as one line, keyed by its sample.
      const key = r.groupName ? `g:${r.groupName}` : `t:${r.testId}`;
      return { key, unit: r.groupName ? `${key}|${r.sampleId}` : `${key}|${r.sampleId}|${r.testId}`, testName: r.groupName ?? r.testName, department: r.department, tatHours: r.tatHours, minutes, onTime: r.tatHours ? minutes <= r.tatHours * 60 : true };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    // One measurement per profile per tube: the slowest member decides.
    .reduce((acc, x) => {
      const cur = acc.get(x.unit);
      if (!cur || x.minutes > cur.minutes) acc.set(x.unit, x);
      return acc;
    }, new Map<string, { key: string; unit: string; testName: string; department: string | null; tatHours: number | null; minutes: number; onTime: boolean }>());
  return [...list.values()];
}

/** Per-test summary: volume, average and median TAT, and on-time rate. */
export function summariseByTest(rows: Awaited<ReturnType<typeof approvedTat>>) {
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.key, [...(by.get(r.key) ?? []), r]);
  return [...by.values()]
    .map((list) => {
      const sorted = list.map((x) => x.minutes).sort((a, b) => a - b);
      const n = sorted.length;
      return {
        testName: list[0].testName,
        tatHours: list[0].tatHours,
        n,
        avg: sorted.reduce((s, x) => s + x, 0) / n,
        median: n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2,
        p90: sorted[Math.min(n - 1, Math.floor(n * 0.9))],
        onTimePct: (list.filter((x) => x.onTime).length / n) * 100,
      };
    })
    .sort((a, b) => b.n - a.n);
}

/** Tests not yet approved whose promised time has passed, with where they are stuck. */
export async function overdueNow(labId: string) {
  const since = labDaysAgo(10);
  const rows = await db
    .select({
      entryId: resultEntries.id,
      status: resultEntries.status,
      sentAt: resultEntries.sentToAnalyzerAt,
      testName: resultEntries.testName,
      groupName: visitTests.groupName,
      tatHours: tests.tatHours,
      sampleCode: samples.code,
      receivedAt: samples.receivedAt,
      collectedAt: samples.collectedAt,
      visitId: visits.id,
      visitCode: visits.code,
      priority: visits.priority,
      patientName: patients.fullName,
      clientName: clients.name,
    })
    .from(resultEntries)
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .innerJoin(samples, eq(resultEntries.sampleId, samples.id))
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(clients, eq(visits.clientId, clients.id))
    .leftJoin(visitTests, eq(resultEntries.visitTestId, visitTests.id))
    .where(
      and(
        eq(resultEntries.labId, labId),
        inArray(resultEntries.status, ["pending", "draft", "correction_required", "submitted"]),
        isNotNull(tests.tatHours),
        sql`coalesce(${samples.receivedAt}, ${samples.collectedAt}) >= ${Math.floor(since.getTime() / 1000)}`,
        sql`${visits.status} != 'cancelled'`,
        sql`${samples.status} not in ('waiting','recollection','rejected')`,
      ),
    );
  const now = Date.now();
  const late = rows
    .map((r) => {
      const s = startOf(r);
      if (s == null || !r.tatHours) return null;
      const due = s + r.tatHours * 3600000;
      if (due >= now) return null;
      const stage: TatStage =
        r.status === "submitted" ? "Approval" : r.status === "correction_required" ? "Correction" : r.status === "draft" ? "Result entry" : r.sentAt ? "On analyzer" : "Awaiting run";
      return { ...r, due: new Date(due), lateMinutes: (now - due) / 60000, stage };
    })
    .filter((x): x is NonNullable<typeof x> => x != null);
  // One row per tube: its tests (profiles collapsed), the earliest due time and
  // the least-advanced stage — that is where the tube is stuck.
  const RANK: Record<TatStage, number> = { "Awaiting run": 0, Correction: 1, "On analyzer": 2, "Result entry": 3, Approval: 4 };
  const bySample = new Map<string, (typeof late)[number] & { tests: string[] }>();
  for (const r of late) {
    const label = r.groupName ?? r.testName;
    const cur = bySample.get(r.sampleCode);
    if (!cur) bySample.set(r.sampleCode, { ...r, tests: [label] });
    else {
      if (!cur.tests.includes(label)) cur.tests.push(label);
      if (r.lateMinutes > cur.lateMinutes) { cur.lateMinutes = r.lateMinutes; cur.due = r.due; }
      if (RANK[r.stage] < RANK[cur.stage]) cur.stage = r.stage;
    }
  }
  return [...bySample.values()].sort((a, b) => b.lateMinutes - a.lateMinutes);
}

/** Critical results that still need a phone call (submitted or approved in the last 7 days). */
export async function criticalsToCall(labId: string) {
  const rows = await db
    .select({
      entryId: resultEntries.id,
      testName: resultEntries.testName,
      status: resultEntries.status,
      updatedAt: resultEntries.updatedAt,
      visitId: visits.id,
      visitCode: visits.code,
      referredBy: visits.referredBy,
      patientName: patients.fullName,
      patientPhone: patients.phone,
      clientName: clients.name,
    })
    .from(resultEntries)
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(clients, eq(visits.clientId, clients.id))
    .where(
      and(
        eq(resultEntries.labId, labId),
        // Literal "= 1" and "+status" so SQLite uses result_entries_critical_idx.
        sql`${resultEntries.hasCritical} = 1`,
        sql`+${resultEntries.status} in ('submitted','approved')`,
        sql`not exists (select 1 from critical_calls c where c.result_entry_id = ${resultEntries.id})`,
        gte(resultEntries.updatedAt, labDaysAgo(7)),
      ),
    )
    .orderBy(desc(resultEntries.updatedAt));
  const vals = rows.length
    ? await db
        .select({ entryId: resultValues.resultEntryId, label: resultValues.label, value: resultValues.valueText, unit: resultValues.unit, flag: resultValues.flag })
        .from(resultValues)
        .where(and(inArray(resultValues.resultEntryId, rows.map((r) => r.entryId)), sql`${resultValues.flag} in ('critical_low','critical_high')`))
    : [];
  return rows.map((r) => ({ ...r, values: vals.filter((v) => v.entryId === r.entryId) }));
}

export async function recentCalls(labId: string, days = 7) {
  return db
    .select({ c: criticalCalls, visitCode: visits.code, patientName: patients.fullName })
    .from(criticalCalls)
    .innerJoin(visits, eq(criticalCalls.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(eq(criticalCalls.labId, labId), gte(criticalCalls.calledAt, labDaysAgo(days))))
    .orderBy(desc(criticalCalls.calledAt))
    .limit(30);
}

export async function tatDashboard(labId: string) {
  const today = dayBounds();
  const [todayRows, weekRows, overdue, toCall, calls] = await Promise.all([
    approvedTat(labId, today.start, today.end),
    approvedTat(labId, labDaysAgo(7), today.end),
    overdueNow(labId),
    criticalsToCall(labId),
    recentCalls(labId),
  ]);
  const byTest = summariseByTest(weekRows);
  const callsToday = calls.filter((x) => new Date(x.c.calledAt) >= today.start);
  return {
    today: { n: todayRows.length, onTimePct: todayRows.length ? (todayRows.filter((r) => r.onTime).length / todayRows.length) * 100 : null },
    week: { n: weekRows.length, onTimePct: weekRows.length ? (weekRows.filter((r) => r.onTime).length / weekRows.length) * 100 : null },
    byTest,
    overdue,
    toCall,
    calls,
    callsToday: { n: callsToday.length, readBack: callsToday.filter((x) => x.c.readBack).length },
  };
}

export function fmtMinutes(m: number) {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const mm = Math.round(m % 60);
  if (h >= 48) return `${Math.round(h / 24)} d`;
  return mm ? `${h} h ${mm} m` : `${h} h`;
}

/** "Dr. X" for a referring doctor; walk-ins and self-referrals read as such. */
export function referrerLabel(referredBy: string | null | undefined, clientName?: string | null) {
  const r = (referredBy ?? "").trim();
  if (!r || /self|walk/i.test(r)) return clientName ?? "Walk-in";
  return /^dr\.?\s/i.test(r) ? r : `Dr. ${r}`;
}
