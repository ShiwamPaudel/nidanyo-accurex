import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { tests, testGroups, testGroupItems, departments } from "@/db/schema";
import { round2 } from "@/lib/billing-engine";
import { netRate, type RateCard } from "@/lib/pricing";

type TestRow = typeof tests.$inferSelect;
type GroupRow = typeof testGroups.$inferSelect;

export interface CatalogCtx {
  testById: Map<string, TestRow>;
  groupById: Map<string, GroupRow>;
  /** Loose tests of a profile or package, in print order. */
  itemsByGroup: Map<string, string[]>;
  billingOnlyDeptIds: Set<string>;
}

/** Everything needed to price and expand orders for one lab. */
export async function loadCatalogCtx(labId: string): Promise<CatalogCtx> {
  const [allTests, allGroups, allDepartments] = await Promise.all([
    db.select().from(tests).where(and(eq(tests.labId, labId), eq(tests.isActive, true))),
    db.select().from(testGroups).where(eq(testGroups.labId, labId)),
    db.select({ id: departments.id, billingOnly: departments.billingOnly }).from(departments).where(eq(departments.labId, labId)),
  ]);
  const groupIds = allGroups.map((g) => g.id);
  const items = groupIds.length ? await db.select().from(testGroupItems).where(inArray(testGroupItems.groupId, groupIds)) : [];
  const itemsByGroup = new Map<string, string[]>();
  for (const it of [...items].sort((a, b) => a.displayOrder - b.displayOrder)) {
    itemsByGroup.set(it.groupId, [...(itemsByGroup.get(it.groupId) ?? []), it.testId]);
  }
  return {
    testById: new Map(allTests.map((t) => [t.id, t])),
    groupById: new Map(allGroups.map((g) => [g.id, g])),
    itemsByGroup,
    billingOnlyDeptIds: new Set(allDepartments.filter((d) => d.billingOnly).map((d) => d.id)),
  };
}

export const isReportable = (ctx: CatalogCtx, t: { departmentId: string | null }) => !t.departmentId || !ctx.billingOnlyDeptIds.has(t.departmentId);

export type Member = { testId: string; groupId: string | null; groupName: string | null };

/**
 * The tests a profile or package orders. A profile's tests print under the
 * profile; a package's profiles keep their own headings and its loose tests
 * print as individual tests.
 */
export function groupMembers(ctx: CatalogCtx, g: GroupRow): Member[] {
  const out: Member[] = [];
  const seen = new Set<string>();
  const push = (testId: string, groupId: string | null, groupName: string | null) => {
    if (seen.has(testId) || !ctx.testById.has(testId)) return;
    seen.add(testId);
    out.push({ testId, groupId, groupName });
  };
  if (g.kind === "package") {
    for (const childId of g.childGroupIds ?? []) {
      const child = ctx.groupById.get(childId);
      if (!child || child.kind === "package") continue;
      for (const id of ctx.itemsByGroup.get(child.id) ?? []) push(id, child.id, child.name);
    }
    for (const id of ctx.itemsByGroup.get(g.id) ?? []) push(id, null, null);
  } else {
    for (const id of ctx.itemsByGroup.get(g.id) ?? []) push(id, g.id, g.name);
  }
  return out;
}

/** Catalogue (walk-in) price of a profile or package. */
export function catalogGroupPrice(ctx: CatalogCtx, g: GroupRow): number {
  if (g.pricingMode === "fixed") return round2(g.groupPrice);
  if (g.kind === "package") {
    const children = (g.childGroupIds ?? []).map((id) => ctx.groupById.get(id)).filter((c): c is GroupRow => !!c && c.kind !== "package");
    const loose = (ctx.itemsByGroup.get(g.id) ?? []).reduce((s, id) => s + (ctx.testById.get(id)?.price ?? 0), 0);
    return round2(children.reduce((s, c) => s + catalogGroupPrice(ctx, c), 0) + loose);
  }
  return round2((ctx.itemsByGroup.get(g.id) ?? []).reduce((s, id) => s + (ctx.testById.get(id)?.price ?? 0), 0));
}

export type OrderItem = { kind: "test" | "group"; refId: string; priceOverride?: number | null };
export type Line = { label: string; kind: "test" | "group"; refId: string; catalogPrice: number; lineTotal: number; members: Member[] };

/**
 * Turn ordered items into bill lines and the flat list of tests to run.
 * Each line is priced at: the biller's override for this bill, else the
 * client's rate card (agreed rate, or catalogue less the flat discount), else
 * the catalogue rate. Tests already on the visit (`skipTestIds`) are not
 * ordered twice.
 */
export function expandOrder(ctx: CatalogCtx, items: OrderItem[], card: RateCard | null, skipTestIds: Set<string> = new Set()) {
  const lines: Line[] = [];
  const members: Member[] = [];
  const seen = new Set<string>(skipTestIds);
  for (const item of items) {
    if (item.kind === "test") {
      const t = ctx.testById.get(item.refId);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      const catalogPrice = round2(t.price);
      const price = item.priceOverride != null ? round2(item.priceOverride) : card ? netRate(card, "test", t.id, catalogPrice) : catalogPrice;
      const m = { testId: t.id, groupId: null, groupName: null };
      members.push(m);
      lines.push({ label: t.name, kind: "test", refId: t.id, catalogPrice, lineTotal: price, members: [m] });
    } else {
      const g = ctx.groupById.get(item.refId);
      if (!g) continue;
      const fresh = groupMembers(ctx, g).filter((m) => !seen.has(m.testId));
      if (fresh.length === 0) continue;
      for (const m of fresh) seen.add(m.testId);
      const catalogPrice = catalogGroupPrice(ctx, g);
      const price = item.priceOverride != null ? round2(item.priceOverride) : card ? netRate(card, "group", g.id, catalogPrice) : catalogPrice;
      members.push(...fresh);
      lines.push({ label: g.name, kind: "group", refId: g.id, catalogPrice, lineTotal: price, members: fresh });
    }
  }
  return { lines, members };
}
