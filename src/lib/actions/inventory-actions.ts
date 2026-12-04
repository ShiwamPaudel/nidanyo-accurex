"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { inventoryItems, inventoryLots, inventoryTxns } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { drawStock } from "@/lib/inventory";

const refresh = () => revalidatePath("/inventory");

const itemSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the item name").max(120),
  category: z.enum(["reagent", "kit", "consumable", "media", "control", "other"]),
  unit: z.string().trim().min(1).max(20),
  reorderLevel: z.coerce.number().min(0),
  unitCost: z.coerce.number().min(0),
  supplier: z.string().trim().max(120).optional().nullable(),
  testId: z.string().optional().nullable(),
  testsPerUnit: z.coerce.number().min(0).optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function saveInventoryItem(input: z.input<typeof itemSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = itemSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
    const d = p.data;
    const values = { name: d.name, category: d.category, unit: d.unit, reorderLevel: d.reorderLevel, unitCost: d.unitCost, supplier: d.supplier || null, testId: d.testId || null, testsPerUnit: d.testId && d.testsPerUnit ? d.testsPerUnit : null, isActive: d.isActive };
    if (d.id) await db.update(inventoryItems).set(values).where(and(eq(inventoryItems.id, d.id), eq(inventoryItems.labId, user.labId)));
    else await db.insert(inventoryItems).values({ ...values, labId: user.labId });
    refresh();
    return ok(undefined, d.id ? "Item updated" : "Item added");
  });
}

export async function receiveStock(input: { itemId: string; lotNo: string; expiry?: string | null; qty: number; unitCost?: number | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const it = (await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.labId, user.labId)))).at(0);
    if (!it) return fail("Item not found.");
    if (!input.lotNo?.trim()) return fail("Enter the lot number.");
    if (!(input.qty > 0)) return fail("Quantity must be above zero.");
    const cost = input.unitCost ?? it.unitCost;
    const [lot] = await db
      .insert(inventoryLots)
      .values({ labId: user.labId, itemId: it.id, lotNo: input.lotNo.trim(), expiryDate: input.expiry ? new Date(input.expiry) : null, qtyReceived: input.qty, qtyRemaining: input.qty, unitCost: cost })
      .returning({ id: inventoryLots.id });
    await db.insert(inventoryTxns).values({ labId: user.labId, itemId: it.id, lotId: lot.id, type: "receive", qty: input.qty, note: `Lot ${input.lotNo.trim()}`, actorId: user.id, actorName: user.name });
    if (input.unitCost != null && input.unitCost !== it.unitCost) await db.update(inventoryItems).set({ unitCost: input.unitCost }).where(eq(inventoryItems.id, it.id));
    await audit(user, "inventory.receive", { summary: `Received ${input.qty} ${it.unit} of ${it.name} (lot ${input.lotNo.trim()})` });
    refresh();
    return ok(undefined, `${input.qty} ${it.unit} of ${it.name} received`);
  });
}

export async function issueStock(input: { itemId: string; qty: number; note?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const it = (await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.labId, user.labId)))).at(0);
    if (!it) return fail("Item not found.");
    if (!(input.qty > 0)) return fail("Quantity must be above zero.");
    await drawStock({ id: user.id, name: user.name, labId: user.labId }, it.id, input.qty, "issue", input.note?.trim() || "Issued to bench");
    refresh();
    return ok(undefined, `${input.qty} ${it.unit} of ${it.name} issued (oldest expiry first)`);
  });
}

/** Physical count or write-off for one lot: set what is really on the shelf. */
export async function adjustLot(input: { lotId: string; qty: number; reason: "count" | "expired" | "damaged" }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const lot = (await db.select().from(inventoryLots).where(and(eq(inventoryLots.id, input.lotId), eq(inventoryLots.labId, user.labId)))).at(0);
    if (!lot) return fail("Lot not found.");
    if (!(input.qty >= 0)) return fail("Quantity cannot be negative.");
    const diff = input.qty - lot.qtyRemaining;
    if (Math.abs(diff) < 1e-9) return fail("No change.");
    await db.update(inventoryLots).set({ qtyRemaining: input.qty }).where(eq(inventoryLots.id, lot.id));
    await db.insert(inventoryTxns).values({
      labId: user.labId,
      itemId: lot.itemId,
      lotId: lot.id,
      type: input.reason === "expired" ? "expire" : "adjust",
      qty: diff,
      note: input.reason === "count" ? "Stock count" : input.reason === "expired" ? "Expired — discarded" : "Damaged — discarded",
      actorId: user.id,
      actorName: user.name,
    });
    await audit(user, "inventory.adjust", { summary: `Lot ${lot.lotNo}: ${lot.qtyRemaining} → ${input.qty} (${input.reason})` });
    refresh();
    return ok(undefined, "Stock adjusted");
  });
}
