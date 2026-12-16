import "server-only";
import { createHash, randomBytes } from "crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analyzers,
  analyzerTestMaps,
  interfaceBridges,
  interfaceMessages,
  qcMaterials,
  resultEntries,
  samples,
  tests,
  visits,
  patients,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { applyResults } from "@/lib/interface/apply";
import { recordQcRun } from "@/lib/qc-record";
import { activity } from "@/lib/audit";

type Analyzer = typeof analyzers.$inferSelect;
type Bridge = typeof interfaceBridges.$inferSelect;

// ── Bridge keys ───────────────────────────────────────────────────────────

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function generateBridgeKey() {
  const bytes = randomBytes(32);
  let s = "";
  for (const b of bytes) s += ALPHA[b % ALPHA.length];
  return `nbk_${s}`;
}
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** Authenticate a bridge call: `Authorization: Bearer nbk_…`. */
export async function authenticateBridge(req: Request): Promise<Bridge | null> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(nbk_[A-Za-z0-9]{20,64})$/.exec(h.trim());
  if (!m) return null;
  const row = (await db.select().from(interfaceBridges).where(eq(interfaceBridges.apiKeyHash, hashKey(m[1])))).at(0);
  if (!row || !row.isActive) return null;
  return row;
}

/** The identity results are entered under: "<analyzer> (interface)". */
export function interfaceActor(analyzer: Analyzer): SessionUser {
  return { id: `analyzer:${analyzer.id}`, labId: analyzer.labId, name: `${analyzer.name} (interface)`, email: "", roleKey: "system", roleName: "Analyzer interface", designation: null, permissions: [],
    theme: "light" };
}

export async function bridgeAnalyzer(bridge: Bridge, analyzerId: string | null | undefined) {
  if (!analyzerId) return null;
  const a = (await db.select().from(analyzers).where(and(eq(analyzers.id, analyzerId), eq(analyzers.labId, bridge.labId)))).at(0);
  if (!a || a.bridgeId !== bridge.id || !a.isActive) return null;
  return a;
}

export async function logInterface(entry: {
  labId: string;
  bridgeId?: string | null;
  analyzerId?: string | null;
  direction: "in" | "out";
  kind: "result" | "query" | "order" | "qc" | "status" | "error";
  sampleCode?: string | null;
  status?: "ok" | "partial" | "error" | "ignored";
  summary?: string | null;
  raw?: string | null;
}) {
  try {
    await db.insert(interfaceMessages).values({
      labId: entry.labId,
      bridgeId: entry.bridgeId ?? null,
      analyzerId: entry.analyzerId ?? null,
      direction: entry.direction,
      kind: entry.kind,
      sampleCode: entry.sampleCode ?? null,
      status: entry.status ?? "ok",
      summary: entry.summary ? entry.summary.slice(0, 500) : null,
      raw: entry.raw ? entry.raw.slice(0, 16000) : null,
    });
  } catch {
    // logging must never break the interface
  }
}

// ── Orders (LIS → analyzer) ───────────────────────────────────────────────

export type AnalyzerOrder = {
  sampleCode: string;
  priority: "S" | "R";
  collectedAt: string | null;
  sampleType: string | null;
  patient: { id: string; code: string; name: string; sex: "M" | "F" | "U"; age: number | null; ageUnit: string | null; birthYear: number | null };
  tests: { code: string; name: string }[];
};

const OPEN = ["pending", "draft", "correction_required"] as const;

async function buildOrders(analyzer: Analyzer, sampleRows: (typeof samples.$inferSelect)[]): Promise<AnalyzerOrder[]> {
  if (sampleRows.length === 0) return [];
  const maps = await db.select().from(analyzerTestMaps).where(and(eq(analyzerTestMaps.analyzerId, analyzer.id), eq(analyzerTestMaps.isActive, true), eq(analyzerTestMaps.sendInOrders, true)));
  if (maps.length === 0) return [];
  const entries = await db
    .select({ e: resultEntries, testName: tests.name })
    .from(resultEntries)
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .where(and(inArray(resultEntries.sampleId, sampleRows.map((s) => s.id)), inArray(resultEntries.status, [...OPEN])));
  const visitIds = [...new Set(sampleRows.map((s) => s.visitId))];
  const people = await db
    .select({ visitId: visits.id, priority: visits.priority, pid: patients.id, code: patients.code, name: patients.fullName, gender: patients.gender, ageValue: patients.ageValue, ageUnit: patients.ageUnit })
    .from(visits)
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(inArray(visits.id, visitIds));
  const out: AnalyzerOrder[] = [];
  for (const s of sampleRows) {
    const mine = entries.filter((x) => x.e.sampleId === s.id);
    const codes = new Map<string, string>();
    for (const x of mine) for (const m of maps.filter((mm) => mm.testId === x.e.testId)) codes.set(m.analyzerCode, x.testName);
    if (codes.size === 0) continue;
    const p = people.find((pp) => pp.visitId === s.visitId);
    const years = p?.ageValue == null ? null : p.ageUnit === "months" ? p.ageValue / 12 : p.ageUnit === "days" ? p.ageValue / 365 : p.ageValue;
    out.push({
      sampleCode: s.code,
      priority: p?.priority === "urgent" ? "S" : "R",
      collectedAt: s.collectedAt ? s.collectedAt.toISOString() : null,
      sampleType: s.sampleTypeName,
      patient: {
        id: p?.pid ?? "",
        code: p?.code ?? "",
        name: p?.name ?? "",
        sex: p?.gender === "male" ? "M" : p?.gender === "female" ? "F" : "U",
        age: p?.ageValue ?? null,
        ageUnit: p?.ageUnit ?? null,
        birthYear: years == null ? null : new Date().getFullYear() - Math.floor(years),
      },
      tests: [...codes.entries()].map(([code, name]) => ({ code, name })),
    });
  }
  return out;
}

/** Host query: the analyzer read this barcode — which of its tests should it run? */
export async function ordersForSample(analyzer: Analyzer, sampleCode: string, opts: { mark?: boolean } = {}) {
  const s = (await db.select().from(samples).where(and(eq(samples.labId, analyzer.labId), eq(samples.code, sampleCode.trim().toUpperCase())))).at(0);
  if (!s) return null;
  const [order] = await buildOrders(analyzer, [s]);
  if (order && opts.mark !== false) await markSent(analyzer, [s.id]);
  return order ?? null;
}

/** Batch mode: tubes on this analyzer's bench with mapped tests not yet sent. */
export async function pendingBatch(analyzer: Analyzer, limit = 100) {
  if (!analyzer.departmentId) return [];
  const rows = await db
    .selectDistinct({ s: samples })
    .from(resultEntries)
    .innerJoin(samples, eq(resultEntries.sampleId, samples.id))
    .innerJoin(tests, eq(resultEntries.testId, tests.id))
    .innerJoin(visits, eq(resultEntries.visitId, visits.id))
    .where(
      and(
        eq(resultEntries.labId, analyzer.labId),
        eq(tests.departmentId, analyzer.departmentId),
        inArray(resultEntries.status, [...OPEN]),
        isNull(resultEntries.sentToAnalyzerAt),
        or(isNull(resultEntries.analyzerId), eq(resultEntries.analyzerId, analyzer.id)),
        inArray(samples.status, ["collected", "sent_to_lab", "processing"]),
        sql`${visits.status} != 'cancelled'`,
      ),
    )
    .orderBy(asc(samples.collectedAt))
    .limit(limit);
  return buildOrders(analyzer, rows.map((r) => r.s));
}

/** The analyzer accepted these tubes' orders. */
export async function markSent(analyzer: Analyzer, sampleIds: string[]) {
  if (sampleIds.length === 0) return;
  await db
    .update(resultEntries)
    .set({ analyzerId: analyzer.id, sentToAnalyzerAt: new Date() })
    .where(and(inArray(resultEntries.sampleId, sampleIds), inArray(resultEntries.status, [...OPEN])));
}

export async function markSentByCodes(analyzer: Analyzer, codes: string[]) {
  if (codes.length === 0) return 0;
  const rows = await db.select({ id: samples.id }).from(samples).where(and(eq(samples.labId, analyzer.labId), inArray(samples.code, codes.map((c) => c.toUpperCase()))));
  await markSent(analyzer, rows.map((r) => r.id));
  return rows.length;
}

// ── Results (analyzer → LIS) ──────────────────────────────────────────────

export type IncomingResult = {
  sampleCode: string;
  analyzerCode: string;
  value: string;
  unit?: string | null;
  flags?: string | null;
  /** ASTM result status: F final, C correction, P preliminary, X cannot be done */
  status?: string | null;
  measuredAt?: string | null;
};

function convert(raw: string, factor: number, decimals: number | null) {
  const v = raw.trim();
  const n = Number(v);
  if (v === "" || Number.isNaN(n)) return v; // text results (Positive, >500…) pass through
  const x = n * (factor || 1);
  return decimals == null ? String(factor === 1 ? n : Math.round(x * 1e6) / 1e6) : x.toFixed(decimals);
}

function qcMaterialFor(mats: (typeof qcMaterials.$inferSelect)[], testId: string, sampleCode: string) {
  const cands = mats.filter((m) => m.testId === testId);
  if (cands.length <= 1) return cands[0] ?? null;
  const code = sampleCode.toUpperCase();
  const byLot = cands.find((m) => code.includes(m.lotNo.toUpperCase()));
  if (byLot) return byLot;
  const lvl = Number(/(\d)\D*$/.exec(code)?.[1]);
  return cands.find((m) => m.level === lvl) ?? null;
}

/**
 * Take results from the bridge: map analyzer channel codes to LIS tests,
 * convert units, route control samples to QC, and write patient results.
 */
export async function ingestResults(bridge: Bridge | null, analyzer: Analyzer, results: IncomingResult[], raw?: string | null) {
  const maps = await db.select().from(analyzerTestMaps).where(and(eq(analyzerTestMaps.analyzerId, analyzer.id), eq(analyzerTestMaps.isActive, true)));
  const mapByCode = new Map<string, typeof maps>();
  for (const m of maps) mapByCode.set(m.analyzerCode.toUpperCase(), [...(mapByCode.get(m.analyzerCode.toUpperCase()) ?? []), m]);
  const mats = await db.select().from(qcMaterials).where(and(eq(qcMaterials.labId, analyzer.labId), eq(qcMaterials.analyzerId, analyzer.id), eq(qcMaterials.isActive, true)));
  const qcPrefix = (analyzer.qcPrefix ?? "").trim().toUpperCase();
  const actor = interfaceActor(analyzer);

  // Which tests each tube carries, so a shared channel (GLU for fasting, PP
  // and random glucose) lands only on the test actually ordered.
  const codes = [...new Set(results.map((r) => (r.sampleCode ?? "").trim().toUpperCase()).filter(Boolean))];
  const tubeRows = codes.length
    ? await db
        .select({ code: samples.code, testId: resultEntries.testId })
        .from(samples)
        .innerJoin(resultEntries, eq(resultEntries.sampleId, samples.id))
        .where(and(eq(samples.labId, analyzer.labId), inArray(samples.code, codes)))
    : [];
  const orderedOn = new Map<string, Set<string>>();
  for (const t of tubeRows) orderedOn.set(t.code.toUpperCase(), (orderedOn.get(t.code.toUpperCase()) ?? new Set()).add(t.testId));

  const unmapped = new Set<string>();
  const notOrdered: string[] = [];
  const patientItems: Parameters<typeof applyResults>[2] = [];
  const qc: { label: string; status: string; violations: string[] }[] = [];
  let ignored = 0;

  for (const r of results) {
    const code = (r.sampleCode ?? "").trim().toUpperCase();
    const ac = (r.analyzerCode ?? "").trim().toUpperCase();
    if (!code || !ac) { ignored++; continue; }
    if (r.status && ["X", "I", "P"].includes(r.status.toUpperCase())) { ignored++; continue; } // not a final value
    const targets = mapByCode.get(ac);
    if (!targets?.length) { unmapped.add(ac); continue; }
    const isQc = (qcPrefix && code.startsWith(qcPrefix)) || mats.some((m) => code.includes(m.lotNo.toUpperCase()));
    const onTube = isQc ? targets : targets.filter((t) => orderedOn.get(code)?.has(t.testId));
    if (!isQc && onTube.length === 0) {
      if (!orderedOn.has(code)) notOrdered.push(`${code}: unknown sample`);
      else notOrdered.push(`${code} ${ac}: not ordered on this tube`);
      continue;
    }
    let qcHit = false;
    for (const t of onTube) {
      const value = convert(r.value ?? "", t.factor, t.decimals);
      if (isQc) {
        const mat = qcMaterialFor(mats, t.testId, code);
        const n = Number(value);
        if (!mat || Number.isNaN(n)) continue; // shared channel: only the test with a control material counts
        const run = await recordQcRun(analyzer.labId, mat.id, n, { id: actor.id, name: actor.name }, r.measuredAt ? new Date(r.measuredAt) : new Date());
        if (run) { qcHit = true; qc.push({ label: run.label, status: run.status, violations: run.violations }); }
      } else {
        patientItems.push({ sampleCode: code, testId: t.testId, parameterId: t.parameterId, value, instrumentFlag: r.flags ?? null });
      }
    }
    if (isQc && !qcHit) ignored++;
  }

  const applied = patientItems.length ? await applyResults(actor, analyzer, patientItems, { autoVerify: analyzer.autoVerify }) : null;
  if (notOrdered.length) {
    if (applied) applied.skipped.unshift(...notOrdered);
  }
  const skippedAll = applied?.skipped ?? notOrdered;
  const qcRejected = qc.filter((q) => q.status === "rejected");
  if (qcRejected.length) {
    await activity(actor, "qc_rejected", `QC rejected on ${analyzer.name}: ${qcRejected.map((q) => `${q.label} (${q.violations.join(", ")})`).join("; ")} — patient results held`);
  }
  const sampleCodes = [...new Set(results.map((r) => (r.sampleCode ?? "").toUpperCase()).filter(Boolean))];
  const parts = [
    applied ? `${applied.tests} test${applied.tests === 1 ? "" : "s"} · ${applied.values} values${applied.autoVerified ? ` · ${applied.autoVerified} auto-verified` : ""}` : null,
    qc.length ? `QC ${qc.map((q) => `${q.label} ${q.status}`).join(", ")}` : null,
    unmapped.size ? `unmapped codes: ${[...unmapped].join(", ")}` : null,
    skippedAll.length ? `skipped: ${[...new Set(skippedAll)].slice(0, 4).join("; ")}` : null,
  ].filter(Boolean);
  const status = (applied?.tests ?? 0) + qc.length === 0 ? (unmapped.size || skippedAll.length ? "error" : "ignored") : unmapped.size || skippedAll.length ? "partial" : "ok";
  await logInterface({
    labId: analyzer.labId,
    bridgeId: bridge?.id ?? null,
    analyzerId: analyzer.id,
    direction: "in",
    kind: qc.length && !applied ? "qc" : "result",
    sampleCode: sampleCodes.join(", ").slice(0, 120),
    status,
    summary: parts.join(" · ") || "No usable values",
    raw: raw ?? JSON.stringify(results).slice(0, 16000),
  });
  return {
    tests: applied?.tests ?? 0,
    values: applied?.values ?? 0,
    autoVerified: applied?.autoVerified ?? 0,
    qc,
    unmapped: [...unmapped],
    skipped: skippedAll,
    ignored,
  };
}
