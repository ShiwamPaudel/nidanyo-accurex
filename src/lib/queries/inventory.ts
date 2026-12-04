import "server-only";
import { db } from "@/db/client";
import { inventoryItems, inventoryLots, inventoryTxns, tests } from "@/db/schema";
import { and, asc, desc, eq, gte, gt, sql } from "drizzle-orm";
import { labDaysAgo } from "@/lib/datetime";

export const CATEGORY_LABEL = { reagent: "Reagent", kit: "Kit", consumable: "Consumable", media: "Culture media", control: "Control", other: "Other" } as const;

export type InventoryStatus = "reorder" | "expired" | "expiring" | "ok";

export async function listInventory(labId: string) {
  const [items, lots, usage] = await Promise.all([
    db
      .select({ i: inventoryItems, testName: tests.name })
      .from(inventoryItems)
      .leftJoin(tests, eq(inventoryItems.testId, tests.id))
      .where(eq(inventoryItems.labId, labId))
      .orderBy(asc(inventoryItems.name)),
    db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.labId, labId), gt(inventoryLots.qtyRemaining, 0)))
      .orderBy(sql`${inventoryLots.expiryDate} is null`, asc(inventoryLots.expiryDate)),
    db
      .select({ itemId: inventoryTxns.itemId, used: sql<number>`-sum(${inventoryTxns.qty})` })
      .from(inventoryTxns)
      .where(and(eq(inventoryTxns.labId, labId), sql`${inventoryTxns.type} in ('usage','issue')`, gte(inventoryTxns.at, labDaysAgo(30))))
      .groupBy(inventoryTxns.itemId),
  ]);
  const usedBy = new Map(usage.map((u) => [u.itemId, Number(u.used) || 0]));
  const now = Date.now();
  const soon = now + 30 * 86400000;
  return items.map(({ i, testName }) => {
    const myLots = lots.filter((l) => l.itemId === i.id);
    const stock = myLots.reduce((s, l) => s + l.qtyRemaining, 0);
    const usable = myLots.filter((l) => !l.expiryDate || new Date(l.expiryDate).getTime() > now);
    const usableStock = usable.reduce((s, l) => s + l.qtyRemaining, 0);
    const perDay = (usedBy.get(i.id) ?? 0) / 30;
    const current = usable[0] ?? myLots[0] ?? null;
    const expiredLot = myLots.find((l) => l.expiryDate && new Date(l.expiryDate).getTime() <= now);
    const expiringLot = usable.find((l) => l.expiryDate && new Date(l.expiryDate).getTime() <= soon);
    const status: InventoryStatus = usableStock <= i.reorderLevel ? "reorder" : expiredLot ? "expired" : expiringLot ? "expiring" : "ok";
    return {
      item: i,
      testName,
      lots: myLots,
      current,
      stock,
      usableStock,
      value: myLots.reduce((s, l) => s + l.qtyRemaining * (l.unitCost || i.unitCost), 0),
      perDay,
      daysLeft: perDay > 0 ? usableStock / perDay : null,
      expiringLot: expiringLot ?? expiredLot ?? null,
      status,
    };
  });
}
export type InventoryRow = Awaited<ReturnType<typeof listInventory>>[number];

export async function recentMovements(labId: string, limit = 15) {
  return db
    .select({ t: inventoryTxns, itemName: inventoryItems.name, unit: inventoryItems.unit, lotNo: inventoryLots.lotNo })
    .from(inventoryTxns)
    .innerJoin(inventoryItems, eq(inventoryTxns.itemId, inventoryItems.id))
    .leftJoin(inventoryLots, eq(inventoryTxns.lotId, inventoryLots.id))
    .where(eq(inventoryTxns.labId, labId))
    .orderBy(desc(inventoryTxns.at))
    .limit(limit);
}

/** Suggested order: bring each low item up to twice its reorder level (or 30 days of use). */
export function suggestOrderQty(r: InventoryRow) {
  const target = Math.max(r.item.reorderLevel * 2, r.perDay * 30);
  return Math.max(1, Math.ceil(target - r.usableStock));
}
