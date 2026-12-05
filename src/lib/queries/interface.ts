import "server-only";
import { and, asc, count, desc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { dayBounds } from "@/lib/datetime";
import { analyzers, analyzerTestMaps, departments, interfaceBridges, interfaceMessages, resultEntries, tests, testParameters } from "@/db/schema";

/** A bridge counts as online if it called in within the last 90 seconds. */
export const BRIDGE_ONLINE_MS = 90_000;
export const bridgeOnline = (lastSeenAt: Date | null) => !!lastSeenAt && Date.now() - lastSeenAt.getTime() < BRIDGE_ONLINE_MS;

export async function listBridges(labId: string) {
  const rows = await db.select().from(interfaceBridges).where(eq(interfaceBridges.labId, labId)).orderBy(asc(interfaceBridges.createdAt));
  const counts = await db
    .select({ bridgeId: analyzers.bridgeId, n: count() })
    .from(analyzers)
    .where(and(eq(analyzers.labId, labId), eq(analyzers.isActive, true)))
    .groupBy(analyzers.bridgeId);
  return rows.map((b) => ({
    id: b.id,
    name: b.name,
    keyHint: b.keyHint,
    isActive: b.isActive,
    lastSeenAt: b.lastSeenAt,
    online: b.isActive && bridgeOnline(b.lastSeenAt),
    version: b.version,
    hostname: b.hostname,
    analyzers: counts.find((c) => c.bridgeId === b.id)?.n ?? 0,
  }));
}

export async function listInterfaceAnalyzers(labId: string) {
  const rows = await db
    .select({ a: analyzers, dept: departments.name })
    .from(analyzers)
    .leftJoin(departments, eq(analyzers.departmentId, departments.id))
    .where(eq(analyzers.labId, labId))
    .orderBy(desc(analyzers.isActive), asc(analyzers.name));
  const ids = rows.map((r) => r.a.id);
  const maps = ids.length
    ? await db.select({ analyzerId: analyzerTestMaps.analyzerId, n: count() }).from(analyzerTestMaps).where(inArray(analyzerTestMaps.analyzerId, ids)).groupBy(analyzerTestMaps.analyzerId)
    : [];
  const { start: since } = dayBounds();
  const today = ids.length
    ? await db
        .select({ analyzerId: resultEntries.analyzerId, n: count() })
        .from(resultEntries)
        .where(and(inArray(resultEntries.analyzerId, ids), eq(resultEntries.resultSource, "analyzer"), gte(resultEntries.updatedAt, since)))
        .groupBy(resultEntries.analyzerId)
    : [];
  return rows.map(({ a, dept }) => ({
    ...a,
    departmentName: dept,
    channels: maps.find((m) => m.analyzerId === a.id)?.n ?? 0,
    resultsToday: today.find((t) => t.analyzerId === a.id)?.n ?? 0,
  }));
}

export type InterfaceAnalyzerRow = Awaited<ReturnType<typeof listInterfaceAnalyzers>>[number];

export async function recentMessages(labId: string, opts: { analyzerId?: string | null; status?: string | null; limit?: number } = {}) {
  const conds = [eq(interfaceMessages.labId, labId)];
  if (opts.analyzerId) conds.push(eq(interfaceMessages.analyzerId, opts.analyzerId));
  if (opts.status && ["ok", "partial", "error", "ignored"].includes(opts.status)) conds.push(eq(interfaceMessages.status, opts.status as "ok"));
  const rows = await db
    .select({ m: interfaceMessages, analyzer: analyzers.name })
    .from(interfaceMessages)
    .leftJoin(analyzers, eq(interfaceMessages.analyzerId, analyzers.id))
    .where(and(...conds))
    .orderBy(desc(interfaceMessages.at))
    .limit(opts.limit ?? 50);
  return rows.map((r) => ({ ...r.m, analyzerName: r.analyzer }));
}

export type InterfaceMessageRow = Awaited<ReturnType<typeof recentMessages>>[number];

/** Everything the analyzer detail page needs: settings, channel map, bench tests. */
export async function analyzerDetail(labId: string, id: string) {
  const a = (await db.select().from(analyzers).where(and(eq(analyzers.id, id), eq(analyzers.labId, labId)))).at(0);
  if (!a) return null;
  const maps = await db
    .select({ m: analyzerTestMaps, testName: tests.name, testCode: tests.shortCode, paramName: testParameters.name, unit: testParameters.unit, testUnit: tests.unit })
    .from(analyzerTestMaps)
    .innerJoin(tests, eq(analyzerTestMaps.testId, tests.id))
    .leftJoin(testParameters, eq(analyzerTestMaps.parameterId, testParameters.id))
    .where(eq(analyzerTestMaps.analyzerId, a.id))
    .orderBy(asc(tests.name), asc(testParameters.displayOrder));
  // Tests that can be mapped: the analyzer's bench first, then every other
  // numeric/text test (some analyzers serve two benches).
  const allTests = await db
    .select({ id: tests.id, name: tests.name, shortCode: tests.shortCode, departmentId: tests.departmentId, resultType: tests.resultType, unit: tests.unit })
    .from(tests)
    .where(and(eq(tests.labId, labId), eq(tests.isActive, true)))
    .orderBy(asc(tests.name));
  const mappable = allTests.filter((t) => !["culture", "histopathology"].includes(t.resultType));
  const params = mappable.length
    ? await db
        .select({ id: testParameters.id, testId: testParameters.testId, name: testParameters.name, unit: testParameters.unit })
        .from(testParameters)
        .where(and(inArray(testParameters.testId, mappable.map((t) => t.id)), eq(testParameters.isActive, true)))
        .orderBy(asc(testParameters.displayOrder))
    : [];
  return {
    analyzer: a,
    maps: maps.map((r) => ({ ...r.m, testName: r.testName, testCode: r.testCode, paramName: r.paramName, unit: r.unit ?? r.testUnit })),
    tests: mappable
      .map((t) => ({ ...t, onBench: t.departmentId === a.departmentId, params: params.filter((p) => p.testId === t.id) }))
      .sort((x, y) => Number(y.onBench) - Number(x.onBench) || x.name.localeCompare(y.name)),
  };
}

export async function benchOptions(labId: string) {
  return db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.labId, labId)).orderBy(asc(departments.name));
}
