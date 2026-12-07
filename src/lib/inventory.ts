import "server-only";
import { db } from "@/db/client";
import { inventoryItems, inventoryLots, inventoryTxns } from "@/db/schema";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { notifyLowStock } from "@/lib/notify";

type Actor = { id: string; name: string; labId: string };

/**
 * Take `qty` units of an item out of stock, first-expiry-first-out across its
 * lots. Whatever cannot be covered by a lot is still recorded (against no lot)
 * so the usage history stays true even when the shelf count is off.
 */
export async function drawStock(actor: Actor, itemId: string, qty: number, type: "issue" | "usage", note: string | null) {
  let left = qty;
  const lots = await db
    .select()
    .from(inventoryLots)
    .where(and(eq(inventoryLots.itemId, itemId), gt(inventoryLots.qtyRemaining, 0)))
    .orderBy(sql`${inventoryLots.expiryDate} is null`, asc(inventoryLots.expiryDate), asc(inventoryLots.receivedAt));
  for (const lot of lots) {
    if (left <= 1e-9) break;
    const take = Math.min(left, lot.qtyRemaining);
    await db.update(inventoryLots).set({ qtyRemaining: Math.round((lot.qtyRemaining - take) * 10000) / 10000 }).where(eq(inventoryLots.id, lot.id));
    await db.insert(inventoryTxns).values({ labId: actor.labId, itemId, lotId: lot.id, type, qty: -take, note, actorId: actor.id, actorName: actor.name });
    left -= take;
  }
  if (left > 1e-9) await db.insert(inventoryTxns).values({ labId: actor.labId, itemId, lotId: null, type, qty: -left, note: `${note ?? ""} (no stock on record)`.trim(), actorId: actor.id, actorName: actor.name });

  // Alert once, when this draw takes the item down to its reorder level.
  const before = lots.reduce((s, l) => s + l.qtyRemaining, 0);
  const item = (await db.select({ name: inventoryItems.name, reorderLevel: inventoryItems.reorderLevel }).from(inventoryItems).where(eq(inventoryItems.id, itemId))).at(0);
  if (item && before > item.reorderLevel && before - qty <= item.reorderLevel) notifyLowStock(actor.labId, itemId, item.name);
}

/**
 * Reagent use from approved tests: each test linked to an item uses
 * 1/testsPerUnit of a unit. Never throws — stock keeping must not block approval.
 */
export async function consumeForTests(actor: Actor, testIds: string[], ref: string) {
  try {
    if (testIds.length === 0) return;
    const items = await db
      .select()
      .from(inventoryItems)
      .where(and(eq(inventoryItems.labId, actor.labId), eq(inventoryItems.isActive, true), inArray(inventoryItems.testId, [...new Set(testIds)])));
    for (const it of items) {
      const n = testIds.filter((t) => t === it.testId).length;
      if (!it.testsPerUnit || it.testsPerUnit <= 0 || n === 0) continue;
      await drawStock(actor, it.id, n / it.testsPerUnit, "usage", `${n} test${n === 1 ? "" : "s"} · ${ref}`);
    }
  } catch (e) {
    console.error("inventory usage failed", e);
  }
}
