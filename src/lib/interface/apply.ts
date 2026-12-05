import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { analyzers, resultEntries, resultValues, samples, tests, testParameters } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { saveResultsAs, type ResultEntryInput } from "@/lib/results-core";

export type ResultItem = {
  sampleCode: string;
  testId: string;
  /** null = single-value test, or the test's only parameter */
  parameterId: string | null;
  value: string;
  /** Instrument flag / comment (H, L, A, >, Hemolysed…) kept with the value. */
  instrumentFlag?: string | null;
};

export type ApplyResult = { tests: number; values: number; autoVerified: number; skipped: string[]; entryIds: string[]; visits: string[] };

/** Flags that never block auto-verification: none, normal, and the H/L the LIS computes itself. */
const BENIGN_FLAGS = new Set(["", "N", "H", "L", "HH", "LL"]);

/**
 * Write analyzer results onto the ordered tests. Values land as drafts flagged
 * against their reference ranges; tests already submitted or approved are
 * never overwritten. With auto-verify on, a complete test with every value in
 * range, no critical and no instrument flag goes straight to approval.
 */
export async function applyResults(actor: SessionUser, analyzer: typeof analyzers.$inferSelect, items: ResultItem[], opts: { autoVerify: boolean }): Promise<ApplyResult> {
  const skipped: string[] = [];
  const codes = [...new Set(items.map((i) => i.sampleCode.trim().toUpperCase()).filter(Boolean))];
  if (codes.length === 0) return { tests: 0, values: 0, autoVerified: 0, skipped: ["No sample IDs"], entryIds: [], visits: [] };

  const sampleRows = await db.select().from(samples).where(and(eq(samples.labId, analyzer.labId), inArray(samples.code, codes)));
  const sampleByCode = new Map(sampleRows.map((s) => [s.code.toUpperCase(), s]));
  const entries = sampleRows.length
    ? await db
        .select({ entry: resultEntries, testName: tests.name })
        .from(resultEntries)
        .innerJoin(tests, eq(resultEntries.testId, tests.id))
        .where(inArray(resultEntries.sampleId, sampleRows.map((s) => s.id)))
    : [];
  const testIds = [...new Set(entries.map((e) => e.entry.testId))];
  const params = testIds.length ? await db.select().from(testParameters).where(inArray(testParameters.testId, testIds)) : [];
  const existing = entries.length ? await db.select().from(resultValues).where(inArray(resultValues.resultEntryId, entries.map((e) => e.entry.id))) : [];

  // entryId -> key (parameterId | "single") -> { value, flag }
  const updates = new Map<string, Map<string, { value: string; flag: string | null }>>();
  const flagged = new Set<string>();
  let valueCount = 0;
  for (const it of items) {
    const code = it.sampleCode.trim().toUpperCase();
    const s = sampleByCode.get(code);
    if (!s) { skipped.push(`${code}: unknown sample`); continue; }
    const e = entries.find((x) => x.entry.sampleId === s.id && x.entry.testId === it.testId);
    if (!e) { skipped.push(`${code}: test not ordered on this tube`); continue; }
    if (["submitted", "approved", "dispatched"].includes(e.entry.status)) { skipped.push(`${code} ${e.testName}: already submitted`); continue; }
    const tp = params.filter((p) => p.testId === e.entry.testId && p.isActive);
    let key = "single";
    if (tp.length) {
      const p = it.parameterId ? tp.find((x) => x.id === it.parameterId) : tp.length === 1 ? tp[0] : null;
      if (!p) { skipped.push(`${code} ${e.testName}: parameter not mapped`); continue; }
      key = p.id;
    }
    const m = updates.get(e.entry.id) ?? new Map();
    const flag = (it.instrumentFlag ?? "").trim();
    m.set(key, { value: it.value, flag: flag || null });
    if (!BENIGN_FLAGS.has(flag.toUpperCase())) flagged.add(e.entry.id);
    updates.set(e.entry.id, m);
    valueCount++;
  }
  if (updates.size === 0) return { tests: 0, values: 0, autoVerified: 0, skipped, entryIds: [], visits: [] };

  // Complete value lists per visit: incoming values over what is already there.
  const byVisit = new Map<string, ResultEntryInput[]>();
  const complete = new Set<string>();
  for (const [entryId, vals] of updates) {
    const e = entries.find((x) => x.entry.id === entryId)!;
    const tp = params.filter((p) => p.testId === e.entry.testId && p.isActive).sort((a, b) => a.displayOrder - b.displayOrder);
    const prev = existing.filter((v) => v.resultEntryId === entryId);
    const values = tp.length
      ? tp.map((p) => {
          const inc = vals.get(p.id);
          const old = prev.find((v) => v.parameterId === p.id);
          return { parameterId: p.id, label: p.name, value: inc?.value ?? old?.valueText ?? "", remarks: inc ? (inc.flag && inc.flag.toUpperCase() !== "N" ? `Analyzer flag: ${inc.flag}` : null) : old?.remarks ?? null };
        })
      : (() => {
          const inc = vals.get("single");
          const old = prev.find((v) => !v.parameterId);
          return [{ parameterId: null, label: e.testName, value: inc?.value ?? old?.valueText ?? "", remarks: inc ? (inc.flag && inc.flag.toUpperCase() !== "N" ? `Analyzer flag: ${inc.flag}` : null) : old?.remarks ?? null }];
        })();
    if (values.every((v) => v.value.trim() !== "")) complete.add(entryId);
    const list = byVisit.get(e.entry.visitId) ?? [];
    list.push({ entryId, technicianRemarks: e.entry.technicianRemarks, values });
    byVisit.set(e.entry.visitId, list);
  }

  for (const [visitId, list] of byVisit) {
    const res = await saveResultsAs(actor, { visitId, entries: list, mode: "draft" });
    if (!res.ok) skipped.push(`${visitId}: ${res.error}`);
  }
  const ids = [...updates.keys()];
  await db.update(resultEntries).set({ resultSource: "analyzer", analyzerId: analyzer.id }).where(inArray(resultEntries.id, ids));
  await db.update(analyzers).set({ lastResultAt: new Date(), connection: "connected" }).where(eq(analyzers.id, analyzer.id));

  let autoVerified = 0;
  if (opts.autoVerify) {
    const fresh = await db.select().from(resultEntries).where(inArray(resultEntries.id, [...complete]));
    const ready = fresh.filter((e) => !e.hasAbnormal && !e.hasCritical && e.status === "draft" && !flagged.has(e.id));
    const readyByVisit = new Map<string, ResultEntryInput[]>();
    for (const e of ready) {
      const l = byVisit.get(e.visitId)?.find((x) => x.entryId === e.id);
      if (l) readyByVisit.set(e.visitId, [...(readyByVisit.get(e.visitId) ?? []), l]);
    }
    for (const [visitId, list] of readyByVisit) {
      const res = await saveResultsAs(actor, { visitId, entries: list, mode: "submit" });
      if (res.ok) autoVerified += res.data.submitted;
    }
  }
  return { tests: updates.size, values: valueCount, autoVerified, skipped, entryIds: ids, visits: [...byVisit.keys()] };
}
