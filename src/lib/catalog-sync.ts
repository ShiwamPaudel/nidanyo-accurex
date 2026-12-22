import "server-only";
import { and, asc, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/db/client";
import {
  appSettings, billItems, bills, histoCases, patients, resultEntries, resultValues, resultVersions,
  sampleEvents, samples, sampleTypes, sendouts, testGroups, testParameters, tests, visits, visitTests,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { loadCatalogCtx, type CatalogCtx } from "@/lib/catalog-expand";
import { registerHistoCases } from "@/lib/histo";
import { nextCode } from "@/lib/numbering";
import { activateReportLinkIfReady } from "@/lib/report-engine";
import { resolveRange, type RangePatient } from "@/lib/ref-ranges";
import { computeFlag, isAbnormal, isCritical, type ResultFlag } from "@/lib/result-flags";
import { isSpecialKind } from "@/lib/special-results";
import { appendToVisit } from "@/lib/visit-tests";

/**
 * Sync: carry changes made to tests, profiles and packages into visits that
 * already exist. A visit keeps its own copy of names, units and reference
 * ranges, so an edit in the test list reaches it only through here.
 *
 *  - Every visit, approved reports included: names, units, reference ranges,
 *    High/Low flags and line order.
 *  - Unfinished visits only: tests gained or lost by the ordered profile or
 *    package, and the tube of a test whose sample type was set later. An
 *    approved report never gains a test nobody ran.
 *  - Never: bills, payments, prices, entered values, cancelled visits.
 *
 * Runs in steps of VISITS_PER_STEP so a large lab does not hit the request
 * time limit. The sync time is recorded only after the last step, and every
 * step can be repeated safely.
 */
const VISITS_PER_STEP = 150;
const SETTING_KEY = "catalog_sync";

type Entry = typeof resultEntries.$inferSelect;
type VisitTest = typeof visitTests.$inferSelect;
type Visit = typeof visits.$inferSelect;
type Value = typeof resultValues.$inferSelect;
type Test = typeof tests.$inferSelect;
type Param = typeof testParameters.$inferSelect;

function groupBy<T>(rows: T[], key: (row: T) => string) {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(key(r));
    if (list) list.push(r);
    else out.set(key(r), [r]);
  }
  return out;
}

const isDone = (e: { status: string }) => e.status === "approved" || e.status === "dispatched";

/**
 * The writes that bring one result's stored lines in line with its test as it
 * is now, for this patient. Typed values never change. Empty when nothing differs.
 */
function refreshValues(user: SessionUser, e: Entry, test: Test, paramById: Map<string, Param>, stored: Value[], patient: RangePatient | undefined) {
  const writes: BatchItem<"sqlite">[] = [];
  const patch: Partial<typeof resultEntries.$inferInsert> = {};
  const rank = (v: Value) => (v.parameterId ? paramById.get(v.parameterId)?.displayOrder ?? 9999 : 0);
  const fresh = [...stored]
    .sort((a, b) => rank(a) - rank(b) || a.displayOrder - b.displayOrder)
    .map((v, i) => {
      const p = v.parameterId ? paramById.get(v.parameterId) : null;
      // A line since removed from the test keeps its result as it was entered.
      if (v.parameterId && !p) return { ...v, displayOrder: i };
      const ref = resolveRange(p ?? test, patient);
      return {
        ...v,
        label: p ? p.name : test.name,
        unit: p ? p.unit ?? test.unit : test.unit,
        refText: ref.refText,
        refLow: ref.refLow,
        refHigh: ref.refHigh,
        flag: (v.valueNum != null ? computeFlag(v.valueNum, ref) : v.flag) as ResultFlag,
        displayOrder: i,
      };
    });
  const before = new Map(stored.map((v) => [v.id, v]));
  const keys = ["label", "unit", "refText", "refLow", "refHigh", "flag", "displayOrder"] as const;
  const diff = fresh.filter((v) => keys.some((k) => v[k] !== before.get(v.id)![k]));
  for (const v of diff) {
    writes.push(db.update(resultValues).set(Object.fromEntries(keys.map((k) => [k, v[k]]))).where(eq(resultValues.id, v.id)));
  }
  if (diff.length) {
    patch.hasAbnormal = fresh.some((v) => isAbnormal(v.flag));
    patch.hasCritical = fresh.some((v) => isCritical(v.flag));
    // What was approved or sent for approval stays on record as a version.
    if (isDone(e) || e.status === "submitted") {
      patch.version = e.version + 1;
      writes.push(db.insert(resultVersions).values({ resultEntryId: e.id, version: e.version + 1, snapshot: fresh, reason: "Synced with the test list", actorId: user.id, actorName: user.name }));
    }
  }
  return { writes, patch, flagChanged: diff.some((v) => v.flag !== before.get(v.id)!.flag) };
}

/**
 * A corrected age or gender can move a patient to another reference range.
 * Results not yet approved follow it; an approved report stays as it was signed.
 */
export async function refreshPatientRanges(user: SessionUser, patientId: string): Promise<void> {
  const rows = await db
    .select({ entry: resultEntries, patient: patients })
    .from(resultEntries)
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(eq(visits.patientId, patientId), eq(visits.labId, user.labId), ne(visits.status, "cancelled"), inArray(resultEntries.status, ["draft", "submitted", "correction_required"])));
  if (rows.length === 0) return;
  const testIds = [...new Set(rows.map((r) => r.entry.testId))];
  const [testRows, params, values] = await Promise.all([
    db.select().from(tests).where(inArray(tests.id, testIds)),
    db.select().from(testParameters).where(inArray(testParameters.testId, testIds)),
    db.select().from(resultValues).where(inArray(resultValues.resultEntryId, rows.map((r) => r.entry.id))).orderBy(asc(resultValues.displayOrder)),
  ]);
  const testById = new Map(testRows.map((t) => [t.id, t]));
  const paramById = new Map(params.map((p) => [p.id, p]));
  const valuesByEntry = groupBy(values, (v) => v.resultEntryId);
  for (const { entry: e, patient } of rows) {
    const test = testById.get(e.testId);
    const stored = valuesByEntry.get(e.id);
    if (!test || !stored || isSpecialKind(test.resultType)) continue;
    const { writes, patch } = refreshValues(user, e, test, paramById, stored, patient);
    if (writes.length === 0) continue;
    const [first, ...rest] = [...writes, db.update(resultEntries).set({ ...patch, updatedAt: e.updatedAt }).where(eq(resultEntries.id, e.id))];
    await db.batch([first, ...rest]);
  }
}

export interface SyncStep {
  /** Pass back for the next step; null when finished. */
  next: string | null;
  checked: number;
  reports: number;
  pending: number;
  testsAdded: number;
  testsRemoved: number;
  /** Approved reports where a High/Low mark changed. */
  flagged: { visitId: string; code: string; patient: string }[];
}

async function lastSync(labId: string) {
  const row = (await db.select().from(appSettings).where(eq(appSettings.key, `${SETTING_KEY}:${labId}`))).at(0);
  const at = (row?.value as { at?: number } | null)?.at;
  return at ? new Date(at * 1000) : null;
}

/** When Sync last finished, and how many tests, profiles and packages were edited since. */
export async function getSyncState(labId: string) {
  const since = await lastSync(labId);
  const count = async (t: typeof tests | typeof testGroups) =>
    Number((await db.select({ n: sql<number>`count(*)` }).from(t).where(and(eq(t.labId, labId), since ? gte(t.updatedAt, since) : undefined))).at(0)?.n ?? 0);
  const [t, g] = await Promise.all([count(tests), count(testGroups)]);
  return { syncedAt: since, changes: t + g };
}

export async function recordSync(labId: string, startedAt: Date) {
  const key = `${SETTING_KEY}:${labId}`;
  const value = { at: Math.floor(startedAt.getTime() / 1000) };
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function syncStep(user: SessionUser, after: string | null): Promise<SyncStep> {
  const labId = user.labId;
  const out: SyncStep = { next: null, checked: 0, reports: 0, pending: 0, testsAdded: 0, testsRemoved: 0, flagged: [] };

  const visitRows = await db
    .select()
    .from(visits)
    .where(and(eq(visits.labId, labId), ne(visits.status, "cancelled"), after ? gt(visits.id, after) : undefined))
    .orderBy(asc(visits.id))
    .limit(VISITS_PER_STEP);
  if (visitRows.length === 0) return out;
  out.checked = visitRows.length;
  out.next = visitRows.length === VISITS_PER_STEP ? visitRows[visitRows.length - 1].id : null;

  const syncedAt = await lastSync(labId);
  const visitIds = visitRows.map((v) => v.id);
  const [ctx, testRows, changedParams, entries, vts] = await Promise.all([
    loadCatalogCtx(labId),
    db.select().from(tests).where(eq(tests.labId, labId)),
    syncedAt ? db.selectDistinct({ id: testParameters.testId }).from(testParameters).where(gte(testParameters.updatedAt, syncedAt)) : [],
    db.select().from(resultEntries).where(inArray(resultEntries.visitId, visitIds)),
    db.select().from(visitTests).where(inArray(visitTests.visitId, visitIds)),
  ]);
  const testById = new Map(testRows.map((t) => [t.id, t]));
  const paramTouched = new Set(changedParams.map((p) => p.id));
  const changed = (testId: string) => {
    const t = testById.get(testId);
    return !!t && (!syncedAt || t.updatedAt >= syncedAt || paramTouched.has(testId));
  };

  // Values are only read for tests edited since the last sync.
  const toCheck = entries.filter((e) => changed(e.testId) && !isSpecialKind(testById.get(e.testId)!.resultType));
  const checkIds = new Set(toCheck.map((e) => e.id));
  const params = toCheck.length ? await db.select().from(testParameters).where(inArray(testParameters.testId, [...new Set(toCheck.map((e) => e.testId))])) : [];
  const paramById = new Map(params.map((p) => [p.id, p]));
  const values = toCheck.length
    ? await db.select().from(resultValues).where(inArray(resultValues.resultEntryId, toCheck.map((e) => e.id))).orderBy(asc(resultValues.displayOrder))
    : [];
  const patientRows = toCheck.length ? await db.select().from(patients).where(inArray(patients.id, [...new Set(visitRows.map((v) => v.patientId))])) : [];
  const patientById = new Map(patientRows.map((p) => [p.id, p]));
  const valuesByEntry = groupBy(values, (v) => v.resultEntryId);
  const entriesByVisit = groupBy(entries, (e) => e.visitId);
  const vtsByVisit = groupBy(vts, (v) => v.visitId);

  const flaggedIds = new Set<string>();
  for (const visit of visitRows) {
    const own = entriesByVisit.get(visit.id) ?? [];
    const writes: BatchItem<"sqlite">[] = [];
    let touchedReport = false;
    let touchedPending = false;

    for (const vt of vtsByVisit.get(visit.id) ?? []) {
      const t = testById.get(vt.testId);
      if (!t) continue;
      const groupName = vt.groupId ? ctx.groupById.get(vt.groupId)?.name ?? vt.groupName : vt.groupName;
      if (vt.testName === t.name && vt.departmentId === t.departmentId && vt.groupName === groupName) continue;
      writes.push(db.update(visitTests).set({ testName: t.name, departmentId: t.departmentId, groupName }).where(eq(visitTests.id, vt.id)));
      const e = own.find((x) => x.visitTestId === vt.id);
      if (e) isDone(e) ? (touchedReport = true) : (touchedPending = true);
    }

    for (const e of own) {
      const test = testById.get(e.testId);
      if (!test) continue;
      const patch: Partial<typeof resultEntries.$inferInsert> = {};
      if (e.testName !== test.name) patch.testName = test.name;

      const stored = checkIds.has(e.id) ? valuesByEntry.get(e.id) ?? [] : [];
      if (stored.length) {
        const r = refreshValues(user, e, test, paramById, stored, patientById.get(visit.patientId));
        writes.push(...r.writes);
        Object.assign(patch, r.patch);
        if (isDone(e) && r.flagChanged) flaggedIds.add(visit.id);
      }
      if (Object.keys(patch).length === 0) continue;
      // updatedAt is kept: queues sort by it, and nobody worked on this result.
      writes.push(db.update(resultEntries).set({ ...patch, updatedAt: e.updatedAt }).where(eq(resultEntries.id, e.id)));
      isDone(e) ? (touchedReport = true) : (touchedPending = true);
    }

    const [first, ...rest] = writes;
    if (first) await db.batch([first, ...rest]);

    if (own.some((e) => !isDone(e))) {
      const r = await syncOrder(user, ctx, visit, vtsByVisit.get(visit.id) ?? [], own);
      out.testsAdded += r.added;
      out.testsRemoved += r.removed;
      if (r.added || r.removed || r.tubes) touchedPending = true;
      if (own.some((e) => !isDone(e) && changed(e.testId) && testById.get(e.testId)!.resultType === "histopathology")) {
        await registerHistoCases(labId, visit.id, user.id);
      }
    }
    if (touchedReport) out.reports++;
    if (touchedPending) out.pending++;
  }

  if (flaggedIds.size) {
    const rows = await db
      .select({ visitId: visits.id, code: visits.code, patient: patients.fullName })
      .from(visits)
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .where(inArray(visits.id, [...flaggedIds]));
    out.flagged = rows;
  }
  return out;
}

/** Bring an unfinished visit's list of tests, and their tubes, in line with what was ordered. */
async function syncOrder(user: SessionUser, ctx: CatalogCtx, visit: Visit, vts: VisitTest[], entries: Entry[]) {
  const result = { added: 0, removed: 0, tubes: 0 };
  const billed = await db
    .select({ kind: billItems.kind, refId: billItems.refId })
    .from(billItems)
    .innerJoin(bills, eq(billItems.billId, bills.id))
    .where(and(eq(bills.visitId, visit.id), eq(bills.status, "active"), eq(billItems.status, "active")));
  const groups = billed.flatMap((b) => (b.kind === "group" && b.refId && ctx.groupById.get(b.refId)) || []);

  // ── Removed from the profile or package ──
  const ordered = new Map<string, string[]>(); // testId -> profiles that order it
  for (const g of groups) {
    for (const id of g.kind === "package" ? g.childGroupIds ?? [] : [g.id]) {
      for (const t of ctx.itemsByGroup.get(id) ?? []) ordered.set(t, [...(ordered.get(t) ?? []), id]);
    }
  }
  const complete = groups.length > 0 && groups.length === billed.filter((b) => b.kind === "group").length;
  if (complete && ordered.size) {
    const billedAlone = new Set(billed.filter((b) => b.kind === "test").map((b) => b.refId));
    const gone = vts.filter((v) => v.groupId && v.status !== "cancelled" && !ordered.get(v.testId)?.includes(v.groupId) && !billedAlone.has(v.testId));
    const removed: Entry[] = [];
    for (const vt of gone) {
      const other = ordered.get(vt.testId)?.[0];
      if (other) {
        // Another ordered profile still includes it.
        await db.update(visitTests).set({ groupId: other, groupName: ctx.groupById.get(other)!.name }).where(eq(visitTests.id, vt.id));
        continue;
      }
      const e = entries.find((x) => x.visitTestId === vt.id);
      if (!e || e.status !== "pending" || e.sentToAnalyzerAt || removed.length + 1 >= entries.length) continue;
      // Only a test nobody has started on.
      const [value, sendout, histo] = await Promise.all([
        db.select({ id: resultValues.id }).from(resultValues).where(eq(resultValues.resultEntryId, e.id)).limit(1),
        db.select({ id: sendouts.id }).from(sendouts).where(eq(sendouts.resultEntryId, e.id)).limit(1),
        db.select({ id: histoCases.id }).from(histoCases).where(eq(histoCases.resultEntryId, e.id)).limit(1),
      ]);
      if (value.length || sendout.length || histo.length) continue;
      await db.batch([
        db.update(visitTests).set({ status: "cancelled" }).where(eq(visitTests.id, vt.id)),
        db.delete(resultEntries).where(and(eq(resultEntries.id, e.id), eq(resultEntries.status, "pending"))),
      ]);
      removed.push(e);
    }
    result.removed = removed.length;
    // A tube opened only for a removed test is no longer to be collected.
    await dropUnusedTubes(removed);
  }

  // ── Added to the profile or package ──
  const active = groups.filter((g) => g.isActive);
  if (active.length) {
    const res = await appendToVisit(user, visit.id, active.map((g) => ({ kind: "group" as const, refId: g.id })), { bill: false, ctx });
    if (res.ok) result.added = res.added;
  }

  result.tubes = await syncTubes(user, ctx, visit);
  if (result.removed && !result.added) await settleVisit(visit.id);
  return result;
}

/**
 * Tests ordered before their sample type was set have no tube, and a changed
 * type leaves the wrong one. Only while the visit still waits for collection
 * and nothing is entered for the test.
 */
async function syncTubes(user: SessionUser, ctx: CatalogCtx, visit: Visit): Promise<number> {
  if (visit.status !== "sample_pending") return 0;
  const [entries, tubes] = await Promise.all([
    db.select().from(resultEntries).where(eq(resultEntries.visitId, visit.id)),
    db.select().from(samples).where(eq(samples.visitId, visit.id)),
  ]);
  const typeOf = (e: Entry) => ctx.testById.get(e.testId)?.sampleTypeId ?? null;
  const tubeById = new Map(tubes.map((s) => [s.id, s]));
  const wrong = entries.filter((e) => {
    const type = typeOf(e);
    if (e.status !== "pending" || !type) return false;
    const tube = e.sampleId ? tubeById.get(e.sampleId) : null;
    return !tube || (tube.status === "waiting" && tube.sampleTypeId !== type);
  });
  if (!wrong.length) return 0;

  const names = new Map((await db.select().from(sampleTypes).where(eq(sampleTypes.labId, user.labId))).map((t) => [t.id, t.name]));
  const wrongIds = new Set(wrong.map((e) => e.id));
  const byType = new Map(tubes.filter((s) => s.sampleTypeId && s.status !== "rejected").map((s) => [s.sampleTypeId!, s.id]));
  for (const e of wrong) {
    const type = typeOf(e)!;
    const sampleTypeName = names.get(type) ?? "Sample";
    let sampleId = byType.get(type);
    if (!sampleId) {
      const tube = e.sampleId ? tubeById.get(e.sampleId) : null;
      // Nothing else needs the old tube: it becomes the right type.
      if (tube && byType.get(tube.sampleTypeId ?? "") === tube.id && entries.every((x) => x.sampleId !== tube.id || wrongIds.has(x.id))) {
        await db.update(samples).set({ sampleTypeId: type, sampleTypeName }).where(eq(samples.id, tube.id));
        byType.delete(tube.sampleTypeId ?? "");
        sampleId = tube.id;
      } else {
        const code = await nextCode(user.labId, "sample");
        const [s] = await db.insert(samples).values({ labId: user.labId, code, visitId: visit.id, sampleTypeId: type, sampleTypeName, status: "waiting", createdBy: user.id }).returning({ id: samples.id });
        sampleId = s.id;
      }
      byType.set(type, sampleId);
    }
    await db.batch([
      db.update(resultEntries).set({ sampleId, updatedAt: e.updatedAt }).where(eq(resultEntries.id, e.id)),
      db.update(visitTests).set({ sampleTypeId: type }).where(eq(visitTests.id, e.visitTestId)),
    ]);
  }
  await dropUnusedTubes(wrong);
  // Adding a test above may have moved the visit on; these tubes are still to be collected.
  const waiting = await db.select({ id: samples.id }).from(samples).where(and(eq(samples.visitId, visit.id), eq(samples.status, "waiting"))).limit(1);
  if (waiting.length) await db.update(visits).set({ status: "sample_pending" }).where(eq(visits.id, visit.id));
  return wrong.length;
}

/** Remove tubes these tests were on, if never collected and no test is left on them. */
async function dropUnusedTubes(entries: Entry[]) {
  for (const sampleId of new Set(entries.flatMap((e) => e.sampleId ?? []))) {
    const [used, events] = await Promise.all([
      db.select({ id: resultEntries.id }).from(resultEntries).where(eq(resultEntries.sampleId, sampleId)).limit(1),
      db.select({ id: sampleEvents.id }).from(sampleEvents).where(eq(sampleEvents.sampleId, sampleId)).limit(1),
    ]);
    if (!used.length && !events.length) await db.delete(samples).where(and(eq(samples.id, sampleId), eq(samples.status, "waiting")));
  }
}

/** With its last open test removed, a visit moves on as if that test had been approved. */
async function settleVisit(visitId: string) {
  const left = await db.select({ status: resultEntries.status }).from(resultEntries).where(eq(resultEntries.visitId, visitId));
  if (left.length === 0) return;
  if (left.every(isDone)) {
    await db.update(visits).set({ status: "approved" }).where(eq(visits.id, visitId));
    await activateReportLinkIfReady(visitId);
  } else if (left.every((e) => isDone(e) || e.status === "submitted")) {
    await db.update(visits).set({ status: "awaiting_approval" }).where(eq(visits.id, visitId));
  }
}
