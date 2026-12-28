import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { labLists } from "@/db/schema";

export type LabListKind = (typeof labLists.$inferSelect)["kind"];
/** The lists that are only names; panels also hold antibiotics. */
export type NameListKind = Exclude<LabListKind, "panel">;

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A unit, method or dropdown result typed while saving a test is offered from then on. */
export async function addTestNames(labId: string, units: (string | null | undefined)[], methods: (string | null | undefined)[], results: string[]) {
  const wanted = [
    ...units.map((name) => ({ kind: "unit" as const, name: name?.trim() ?? "" })),
    ...methods.map((name) => ({ kind: "method" as const, name: name?.trim() ?? "" })),
    ...results.map((name) => ({ kind: "result" as const, name: name.trim() })),
  ].filter((w, i, all) => w.name && all.findIndex((x) => x.kind === w.kind && x.name === w.name) === i);
  if (wanted.length === 0) return;
  const rows = await db.select({ kind: labLists.kind, name: labLists.name }).from(labLists).where(and(eq(labLists.labId, labId), inArray(labLists.kind, ["unit", "method", "result"])));
  const fresh = wanted.filter((w) => !rows.some((r) => r.kind === w.kind && r.name === w.name));
  if (fresh.length) await db.insert(labLists).values(fresh.map((f) => ({ labId, ...f })));
}
