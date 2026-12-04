import "server-only";
import { db } from "@/db/client";
import { qcMaterials, qcRuns, analyzers, tests } from "@/db/schema";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { labDaysAgo, dayBounds } from "@/lib/datetime";

export async function listMaterials(labId: string) {
  return db
    .select({ m: qcMaterials, analyzerName: analyzers.name, testName: tests.name })
    .from(qcMaterials)
    .leftJoin(analyzers, eq(qcMaterials.analyzerId, analyzers.id))
    .leftJoin(tests, eq(qcMaterials.testId, tests.id))
    .where(eq(qcMaterials.labId, labId))
    .orderBy(asc(qcMaterials.analyte), asc(qcMaterials.level));
}
export type MaterialRow = Awaited<ReturnType<typeof listMaterials>>[number];

/** QC overview: today's grid per analyte, the selected chart, and recent rejections. */
export async function getQcOverview(labId: string, materialId?: string) {
  const mats = await listMaterials(labId);
  const active = mats.filter((x) => x.m.isActive);
  const since = labDaysAgo(30);
  const runs = active.length
    ? await db.select().from(qcRuns).where(and(inArray(qcRuns.materialId, active.map((a) => a.m.id)), gte(qcRuns.runAt, since))).orderBy(asc(qcRuns.runAt))
    : [];
  const runsBy = new Map<string, typeof runs>();
  for (const r of runs) runsBy.set(r.materialId, [...(runsBy.get(r.materialId) ?? []), r]);

  const today = dayBounds();
  const latest = (id: string) => runsBy.get(id)?.at(-1) ?? null;
  const todayRun = (id: string) => {
    const l = latest(id);
    return l && new Date(l.runAt) >= today.start ? l : null;
  };

  // Group levels of the same analyte on the same analyzer into one row.
  const grid = new Map<string, { analyte: string; analyzer: string | null; testName: string | null; levels: { material: (typeof active)[number]["m"]; run: (typeof runs)[number] | null; latest: (typeof runs)[number] | null }[] }>();
  for (const a of active) {
    const key = `${a.m.analyte}|${a.m.analyzerId ?? ""}`;
    const g = grid.get(key) ?? { analyte: a.m.analyte, analyzer: a.analyzerName, testName: a.testName, levels: [] };
    g.levels.push({ material: a.m, run: todayRun(a.m.id), latest: latest(a.m.id) });
    grid.set(key, g);
  }

  const selected = active.find((a) => a.m.id === materialId) ?? active.find((a) => (runsBy.get(a.m.id) ?? []).some((r) => r.status !== "accepted")) ?? active[0] ?? null;
  const chartRuns = selected ? runsBy.get(selected.m.id) ?? [] : [];

  const rejections = await db
    .select({ r: qcRuns, analyte: qcMaterials.analyte, level: qcMaterials.level, mean: qcMaterials.mean, sd: qcMaterials.sd })
    .from(qcRuns)
    .innerJoin(qcMaterials, eq(qcRuns.materialId, qcMaterials.id))
    .where(and(eq(qcRuns.labId, labId), eq(qcRuns.status, "rejected"), gte(qcRuns.runAt, since)))
    .orderBy(desc(qcRuns.runAt))
    .limit(5);

  const doneToday = active.filter((a) => todayRun(a.m.id)).length;
  const heldAnalytes = [...grid.values()].filter((g) => g.levels.some((l) => l.latest?.status === "rejected")).map((g) => g.analyte);

  return { materials: mats, grid: [...grid.values()], selected, chartRuns, rejections, stats: { total: active.length, doneToday, heldAnalytes } };
}

/** Monthly statistics per material: n, observed mean, SD, CV and rule failures. */
export async function qcMonthStats(labId: string, start: Date, end: Date) {
  const mats = await listMaterials(labId);
  const runs = await db.select().from(qcRuns).where(and(eq(qcRuns.labId, labId), gte(qcRuns.runAt, start), lte(qcRuns.runAt, end))).orderBy(asc(qcRuns.runAt));
  return mats
    .map(({ m, analyzerName }) => {
      const rs = runs.filter((r) => r.materialId === m.id);
      const n = rs.length;
      const mean = n ? rs.reduce((s, r) => s + r.value, 0) / n : 0;
      const sd = n > 1 ? Math.sqrt(rs.reduce((s, r) => s + (r.value - mean) ** 2, 0) / (n - 1)) : 0;
      return {
        material: m,
        analyzerName,
        n,
        mean,
        sd,
        cv: mean ? (sd / mean) * 100 : 0,
        warnings: rs.filter((r) => r.status === "warning").length,
        rejections: rs.filter((r) => r.status === "rejected").length,
        actions: rs.filter((r) => r.correctiveAction).map((r) => ({ at: r.runAt, text: r.correctiveAction! })),
      };
    })
    .filter((x) => x.n > 0);
}
