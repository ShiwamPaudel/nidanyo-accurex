import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { labLists, testParameters, tests } from "@/db/schema";
import type { LabListKind } from "@/lib/lab-lists";
import { COMMON_LISTS, type CultureLists } from "@/lib/special-results";

/** The lab's own lists of these kinds, by name. */
export async function getLabLists(labId: string, kinds: LabListKind[]) {
  const rows = await db.select().from(labLists).where(and(eq(labLists.labId, labId), inArray(labLists.kind, kinds)));
  return rows
    .map((r) => ({ id: r.id, kind: r.kind, name: r.name, itemIds: r.itemIds ?? [] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Choices for the unit and method boxes on the test form. */
export async function getUnitsAndMethods(labId: string) {
  const rows = await getLabLists(labId, ["unit", "method"]);
  const names = (kind: LabListKind) => rows.filter((r) => r.kind === kind).map((r) => r.name);
  return { units: names("unit"), methods: names("method") };
}

/** How many tests use each unit and method, by name. */
export async function getUnitAndMethodUse(labId: string) {
  const n = sql<number>`count(*)`;
  const [units, paramUnits, methods] = await Promise.all([
    db.select({ name: tests.unit, n }).from(tests).where(eq(tests.labId, labId)).groupBy(tests.unit),
    db.select({ name: testParameters.unit, n }).from(testParameters).groupBy(testParameters.unit),
    db.select({ name: tests.method, n }).from(tests).where(eq(tests.labId, labId)).groupBy(tests.method),
  ]);
  const sum = (rows: { name: string | null; n: number }[]) => {
    const out: Record<string, number> = {};
    for (const r of rows) if (r.name) out[r.name] = (out[r.name] ?? 0) + Number(r.n);
    return out;
  };
  return { unit: sum([...units, ...paramUnits]), method: sum(methods) };
}

/** What the culture screen offers: the lab's own lists, or the common ones until it has some. */
export async function getCultureLists(labId: string): Promise<CultureLists> {
  const rows = await getLabLists(labId, ["antibiotic", "organism", "panel"]);
  const of = (kind: LabListKind) => rows.filter((r) => r.kind === kind);
  const antibiotics = of("antibiotic");
  const organisms = of("organism");
  const nameById = new Map(antibiotics.map((a) => [a.id, a.name]));
  return {
    antibiotics: antibiotics.length ? antibiotics.map((a) => a.name) : COMMON_LISTS.antibiotics,
    organisms: organisms.length ? organisms.map((o) => o.name) : COMMON_LISTS.organisms,
    // Panels are made of the lab's antibiotics, so the two change over together.
    panels: antibiotics.length
      ? of("panel").map((p) => ({ name: p.name, items: p.itemIds.flatMap((id) => nameById.get(id) ?? []) }))
      : COMMON_LISTS.panels,
  };
}
