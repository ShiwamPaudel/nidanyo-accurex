"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, gt, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { analyzers, departments, goodsNotices, inventoryItems, inventoryLots, inventoryTxns, purchaseItems, purchases, suppliers, ITEM_CATEGORIES, SHORT_REASONS, type NoticeLine } from "@/db/schema";
import { newId } from "@/db/schema/_shared";
import { authorize, hasPermission } from "@/lib/auth/guard";
import { ACCOUNT_LABEL, getBalances, writeSupplierPayment } from "@/lib/accounts";
import type { SessionUser } from "@/lib/auth/session";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { labDayBounds, parseLabYmd } from "@/lib/datetime";
import { nextCode } from "@/lib/numbering";
import { notifyLowStock } from "@/lib/notify";
import { fmtQty, missingQty, roundMoney, roundQty } from "@/lib/inventory";

const refresh = () => {
  revalidatePath("/inventory", "layout");
  revalidatePath("/machines");
};
const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Please check the form.";

/** A picked day as an instant. Lots last until the end of their expiry day. */
function labDay(ymd: string | null | undefined, at: "start" | "end"): Date | null {
  const p = ymd ? parseLabYmd(ymd) : null;
  return p ? labDayBounds(p.y, p.m, p.d)[at] : null;
}

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
const day = (message: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, message);
const amount = (message: string) => z.coerce.number({ message }).min(0, message);

// ── Machines, suppliers, items ─────────────────────────────────────────────

const machineSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the machine name").max(80),
  departmentId: z.string().optional().nullable(),
  serialNo: optionalText(60),
  serviceContact: optionalText(120),
  notes: optionalText(200),
  isActive: z.boolean().default(true),
});

/** The lab's own details of a machine. Its interfacing is set up by the provider. */
export async function saveMachine(input: z.input<typeof machineSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = machineSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    if (d.departmentId) {
      const dept = (await db.select({ id: departments.id }).from(departments).where(and(eq(departments.id, d.departmentId), eq(departments.labId, user.labId)))).at(0);
      if (!dept) return fail("Department not found.");
    }
    const values = { name: d.name, departmentId: d.departmentId || null, serialNo: d.serialNo || null, serviceContact: d.serviceContact || null, notes: d.notes || null, isActive: d.isActive };
    if (d.id) await db.update(analyzers).set(values).where(and(eq(analyzers.id, d.id), eq(analyzers.labId, user.labId)));
    else await db.insert(analyzers).values({ ...values, labId: user.labId });
    await audit(user, "machine.save", { entity: "analyzer", entityId: d.id ?? undefined, summary: `${d.id ? "Updated" : "Added"} machine ${d.name}` });
    refresh();
    revalidatePath("/worklists");
    return ok(undefined, d.id ? "Machine updated" : "Machine added");
  });
}

const supplierSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the supplier name").max(120),
  contactPerson: optionalText(80),
  phone: optionalText(40),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")).nullable(),
  address: optionalText(200),
  panNo: optionalText(30),
  isActive: z.boolean().default(true),
});

export async function saveSupplier(input: z.input<typeof supplierSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = supplierSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const same = (await db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.labId, user.labId), sql`lower(${suppliers.name}) = ${d.name.toLowerCase()}`))).at(0);
    if (same && same.id !== d.id) return fail("This supplier is already in the list.");
    const values = { name: d.name, contactPerson: d.contactPerson || null, phone: d.phone || null, email: d.email || null, address: d.address || null, panNo: d.panNo || null, isActive: d.isActive };
    const id = d.id || newId();
    if (d.id) await db.update(suppliers).set({ ...values, updatedBy: user.id }).where(and(eq(suppliers.id, d.id), eq(suppliers.labId, user.labId)));
    else await db.insert(suppliers).values({ ...values, id, labId: user.labId, createdBy: user.id });
    refresh();
    return ok({ id }, d.id ? "Supplier updated" : "Supplier added");
  });
}

const itemSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the item name").max(120),
  category: z.enum(ITEM_CATEGORIES),
  machineId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  unit: z.string().trim().min(1, "Enter the unit, such as kit or box").max(20),
  packSize: optionalText(60),
  reorderLevel: amount("Enter the reorder level as a number"),
  isActive: z.boolean().default(true),
});

export async function saveInventoryItem(input: z.input<typeof itemSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = itemSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    if (d.machineId) {
      const m = (await db.select({ id: analyzers.id }).from(analyzers).where(and(eq(analyzers.id, d.machineId), eq(analyzers.labId, user.labId)))).at(0);
      if (!m) return fail("Machine not found.");
    }
    if (d.supplierId) {
      const s = (await db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, d.supplierId), eq(suppliers.labId, user.labId)))).at(0);
      if (!s) return fail("Supplier not found.");
    }
    const values = { name: d.name, category: d.category, machineId: d.machineId || null, supplierId: d.supplierId || null, unit: d.unit, packSize: d.packSize || null, reorderLevel: d.reorderLevel, isActive: d.isActive };
    const id = d.id || newId();
    if (d.id) await db.update(inventoryItems).set(values).where(and(eq(inventoryItems.id, d.id), eq(inventoryItems.labId, user.labId)));
    else await db.insert(inventoryItems).values({ ...values, id, labId: user.labId });
    refresh();
    return ok({ id }, d.id ? "Item updated" : "Item added");
  });
}

// ── Stock in ───────────────────────────────────────────────────────────────

/** A new lot and its "received" movement, for a db.batch. */
function lotInserts(user: SessionUser, lot: Omit<typeof inventoryLots.$inferInsert, "id" | "labId" | "qtyRemaining">, note: string, machineId: string | null) {
  const id = newId();
  return [
    db.insert(inventoryLots).values({ ...lot, id, labId: user.labId, qtyRemaining: lot.qtyReceived }),
    db.insert(inventoryTxns).values({ labId: user.labId, itemId: lot.itemId, lotId: id, machineId, type: "receive", qty: lot.qtyReceived, note, actorId: user.id, actorName: user.name }),
  ] as const;
}

const openingSchema = z.object({
  itemId: z.string().min(1, "Choose an item"),
  lotNo: z.string().trim().min(1, "Enter the lot number").max(60),
  expiry: day("Enter the expiry date").nullable(),
  qty: z.coerce.number({ message: "Enter the quantity" }).positive("Enter the quantity"),
  rate: amount("Enter the rate as a number").default(0),
});

/** Stock already on the shelf when the lab starts using the software (no bill). */
export async function addOpeningStock(input: z.input<typeof openingSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = openingSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const it = (await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, d.itemId), eq(inventoryItems.labId, user.labId)))).at(0);
    if (!it) return fail("Item not found.");
    await db.batch(lotInserts(user, { itemId: it.id, lotNo: d.lotNo, expiryDate: labDay(d.expiry, "end"), qtyReceived: roundQty(d.qty), unitCost: d.rate || it.unitCost }, "Opening stock", it.machineId));
    await audit(user, "inventory.opening", { entity: "inventory_item", entityId: it.id, summary: `Opening stock: ${fmtQty(d.qty)} ${it.unit} of ${it.name}, lot ${d.lotNo}` });
    refresh();
    return ok(undefined, "Opening stock added");
  });
}

const purchaseLineSchema = z.object({
  itemId: z.string().min(1, "Choose an item on every line"),
  billedQty: amount("Enter the billed quantity"),
  receivedQty: amount("Enter the received quantity"),
  lotNo: optionalText(60),
  expiry: day("Check the expiry date").optional().nullable(),
  noExpiry: z.boolean().default(false),
  rate: amount("Enter the rate as a number"),
  reason: z.enum(SHORT_REASONS).optional().nullable(),
  remark: optionalText(200),
});

const purchaseSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  billNo: z.string().trim().min(1, "Enter the bill number").max(60),
  billDate: day("Enter the bill date"),
  receivedDate: day("Enter the received date"),
  discount: amount("Enter the discount as a number").default(0),
  vat: amount("Enter the VAT as a number").default(0),
  notes: optionalText(300),
  lines: z.array(purchaseLineSchema).min(1, "Add at least one item").max(100, "A purchase can have at most 100 lines"),
  issueNotice: z.boolean().default(false),
  /** Paid to the supplier on the spot, from Cash or Bank. */
  payNow: z
    .object({
      account: z.enum(["cash", "bank"]),
      amount: z.coerce.number({ message: "Enter the amount paid" }).positive("Enter the amount paid"),
      reference: optionalText(120),
    })
    .optional()
    .nullable(),
});
export type PurchaseInput = z.input<typeof purchaseSchema>;

/**
 * Record a supplier bill with the goods that arrived. What was received goes
 * into stock by lot; billed goods that did not arrive leave the purchase
 * "short", and a GNR can be issued in the same step.
 */
export async function recordPurchase(input: PurchaseInput): Promise<ActionResult<{ id: string; noticeId: string | null }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const p = purchaseSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const supplier = (await db.select().from(suppliers).where(and(eq(suppliers.id, d.supplierId), eq(suppliers.labId, user.labId)))).at(0);
    if (!supplier) return fail("Supplier not found.");
    const itemRows = await db
      .select({ i: inventoryItems, machineName: analyzers.name })
      .from(inventoryItems)
      .leftJoin(analyzers, eq(inventoryItems.machineId, analyzers.id))
      .where(and(eq(inventoryItems.labId, user.labId), inArray(inventoryItems.id, [...new Set(d.lines.map((l) => l.itemId))])));
    const items = new Map(itemRows.map((r) => [r.i.id, r]));

    for (const l of d.lines) {
      const name = items.get(l.itemId)?.i.name;
      if (!name) return fail("Item not found.");
      if (l.billedQty <= 0 && l.receivedQty <= 0) return fail(`Enter the quantity of ${name}.`);
      if (l.receivedQty > 0 && !l.lotNo) return fail(`Enter the lot number of ${name}.`);
      if (l.receivedQty > 0 && !l.expiry && !l.noExpiry) return fail(`Enter the expiry date of ${name}, or tick “No expiry”.`);
    }
    const receivedAt = labDay(d.receivedDate, "start")!;
    const billDate = labDay(d.billDate, "start")!;
    if (receivedAt.getTime() > Date.now()) return fail("The received date can't be in the future.");
    if (billDate.getTime() > Date.now()) return fail("The bill date can't be in the future.");
    const dup = (
      await db
        .select({ code: purchases.code })
        .from(purchases)
        .where(and(eq(purchases.supplierId, supplier.id), sql`lower(${purchases.billNo}) = ${d.billNo.toLowerCase()}`, ne(purchases.status, "cancelled")))
    ).at(0);
    if (dup) return fail(`Bill ${d.billNo} from ${supplier.name} is already recorded as ${dup.code}.`);
    const subtotal = roundMoney(d.lines.reduce((s, l) => s + l.billedQty * l.rate, 0));
    if (d.discount > subtotal) return fail("The discount is more than the bill amount.");
    const total = roundMoney(subtotal - d.discount + d.vat);
    if (d.payNow) {
      if (d.payNow.amount > total) return fail(`The bill is ${total.toLocaleString("en-IN")}; you can't pay more than that.`);
      if (!hasPermission(user, PERMISSIONS.ACCOUNTS_MANAGE)) return fail("You can save the purchase, but paying suppliers needs the Accounts permission.");
      const bal = (await getBalances(user.labId))[d.payNow.account];
      if (roundMoney(bal - d.payNow.amount) < 0) return fail(`${ACCOUNT_LABEL[d.payNow.account]} has only ${bal.toLocaleString("en-IN")}.`);
    }

    const id = newId();
    const code = await nextCode(user.labId, "purchase");
    const lines = d.lines.map((l, n) => ({
      id: newId(),
      labId: user.labId,
      purchaseId: id,
      itemId: l.itemId,
      machineId: items.get(l.itemId)!.i.machineId,
      lotNo: l.receivedQty > 0 ? l.lotNo! : null,
      expiryDate: l.receivedQty > 0 && !l.noExpiry ? labDay(l.expiry, "end") : null,
      billedQty: roundQty(l.billedQty),
      receivedQty: roundQty(l.receivedQty),
      laterQty: 0,
      rate: l.rate,
      shortReason: l.billedQty > l.receivedQty ? l.reason ?? ("not_received" as const) : null,
      remark: l.remark || null,
      displayOrder: n,
    }));
    const isShort = lines.some((l) => missingQty(l) > 0);
    const notice =
      isShort && d.issueNotice
        ? await buildNotice(
            user,
            { id, supplierId: supplier.id },
            lines.map((l) => ({ ...l, itemName: items.get(l.itemId)!.i.name, unit: items.get(l.itemId)!.i.unit, machineName: items.get(l.itemId)!.machineName })),
          )
        : null;

    await db.batch([
      db.insert(purchases).values({
        id,
        labId: user.labId,
        code,
        supplierId: supplier.id,
        billNo: d.billNo,
        billDate,
        receivedAt,
        subtotal,
        discount: d.discount,
        vat: d.vat,
        total,
        status: isShort ? "short" : "complete",
        notes: d.notes || null,
        receivedByName: user.name,
        createdBy: user.id,
      }),
      db.insert(purchaseItems).values(lines),
      ...lines
        .filter((l) => l.receivedQty > 0)
        .flatMap((l) => lotInserts(user, { itemId: l.itemId, purchaseId: id, lotNo: l.lotNo!, expiryDate: l.expiryDate, qtyReceived: l.receivedQty, unitCost: l.rate, receivedAt }, `${code}, bill ${d.billNo}`, l.machineId)),
      ...lines.map((l) => db.update(inventoryItems).set({ ...(l.rate > 0 ? { unitCost: l.rate } : {}), supplierId: sql`coalesce(${inventoryItems.supplierId}, ${supplier.id})` }).where(eq(inventoryItems.id, l.itemId))),
      ...(notice ? [db.insert(goodsNotices).values(notice)] : []),
    ]);
    await audit(user, "purchase.create", { entity: "purchase", entityId: id, summary: `Recorded ${code}: bill ${d.billNo} from ${supplier.name}` });
    if (d.payNow) {
      const payCode = await writeSupplierPayment(user, supplier, [{ id, billNo: d.billNo, amount: roundMoney(d.payNow.amount) }], { account: d.payNow.account, reference: d.payNow.reference });
      await audit(user, "supplier.payment", { entity: "supplier", entityId: supplier.id, summary: `Paid ${supplier.name} ${d.payNow.amount} (${payCode}) from ${ACCOUNT_LABEL[d.payNow.account]} with ${code}` });
      revalidatePath("/accounts", "layout");
    }
    if (notice) await audit(user, "gnr.issue", { entity: "goods_notice", entityId: notice.id, summary: `Issued ${notice.code} to ${supplier.name} for bill ${d.billNo}` });
    refresh();
    return ok({ id, noticeId: notice?.id ?? null }, notice ? `${code} saved and ${notice.code} issued` : `${code} saved`);
  });
}

/** Undo a wrongly entered bill, while all of its stock is still on the shelf. */
export async function cancelPurchase(input: { id: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) return fail("Enter the reason.");
    const pur = (await db.select().from(purchases).where(and(eq(purchases.id, input.id), eq(purchases.labId, user.labId)))).at(0);
    if (!pur) return fail("Purchase not found.");
    if (pur.status === "cancelled") return fail("This purchase is already cancelled.");
    if (pur.paidAmount > 0) return fail("This bill has payments to the supplier. Cancel those in Accounts → Suppliers first.");
    const lots = await db.select().from(inventoryLots).where(eq(inventoryLots.purchaseId, pur.id));
    if (lots.some((l) => l.qtyRemaining !== l.qtyReceived)) return fail("Some of these goods have been used, so this purchase can't be cancelled.");
    await db.batch([
      db.update(purchases).set({ status: "cancelled", cancelReason: reason.slice(0, 200), updatedBy: user.id }).where(eq(purchases.id, pur.id)),
      db
        .update(goodsNotices)
        .set({ status: "cancelled", closingNote: "Purchase cancelled", closedAt: new Date(), closedByName: user.name })
        .where(and(eq(goodsNotices.purchaseId, pur.id), eq(goodsNotices.status, "open"))),
      // Runs after the status change above: the last rate comes from a bill that still stands.
      db.run(sql`update inventory_items set unit_cost = coalesce((select pi.rate from purchase_items pi join purchases p on p.id = pi.purchase_id where pi.item_id = inventory_items.id and p.status != 'cancelled' and pi.rate > 0 order by p.received_at desc, p.created_at desc limit 1), unit_cost) where id in (select item_id from purchase_items where purchase_id = ${pur.id})`),
      ...lots.flatMap((l) => [
        db.update(inventoryLots).set({ qtyRemaining: 0 }).where(eq(inventoryLots.id, l.id)),
        db.insert(inventoryTxns).values({ labId: user.labId, itemId: l.itemId, lotId: l.id, type: "adjust", qty: -l.qtyRemaining, note: `${pur.code} cancelled`, actorId: user.id, actorName: user.name }),
      ]),
    ]);
    await audit(user, "purchase.cancel", { entity: "purchase", entityId: pur.id, summary: `Cancelled ${pur.code}: ${reason}` });
    refresh();
    return ok(undefined, `${pur.code} cancelled`);
  });
}

// ── GNR (Goods Not Received notice) ────────────────────────────────────────

type ShortLine = { id: string; itemName: string; unit: string; machineName: string | null; billedQty: number; receivedQty: number; laterQty: number; rate: number; shortReason: NoticeLine["reason"] | null; remark: string | null };

async function buildNotice(user: SessionUser, purchase: { id: string; supplierId: string }, lines: ShortLine[], note?: string | null) {
  const missing: NoticeLine[] = lines
    .filter((l) => missingQty(l) > 0)
    .map((l) => ({
      purchaseItemId: l.id,
      itemName: l.itemName,
      unit: l.unit,
      machine: l.machineName,
      billedQty: l.billedQty,
      receivedQty: roundQty(l.receivedQty + l.laterQty),
      shortQty: missingQty(l),
      rate: l.rate,
      reason: l.shortReason ?? "not_received",
      remark: l.remark,
    }));
  return {
    id: newId(),
    labId: user.labId,
    code: await nextCode(user.labId, "gnr"),
    purchaseId: purchase.id,
    supplierId: purchase.supplierId,
    lines: missing,
    amount: roundMoney(missing.reduce((s, l) => s + l.shortQty * l.rate, 0)),
    note: note?.trim().slice(0, 500) || null,
    issuedByName: user.name,
    createdBy: user.id,
  } satisfies typeof goodsNotices.$inferInsert;
}

async function shortLines(purchaseId: string) {
  const rows = await db
    .select({ l: purchaseItems, itemName: inventoryItems.name, unit: inventoryItems.unit, machineName: analyzers.name })
    .from(purchaseItems)
    .innerJoin(inventoryItems, eq(purchaseItems.itemId, inventoryItems.id))
    .leftJoin(analyzers, eq(purchaseItems.machineId, analyzers.id))
    .where(eq(purchaseItems.purchaseId, purchaseId))
    .orderBy(asc(purchaseItems.displayOrder));
  return rows.map(({ l, ...rest }) => ({ ...l, ...rest })).filter((l) => missingQty(l) > 0);
}

export async function issueNotice(input: { purchaseId: string; note?: string | null }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const pur = (await db.select().from(purchases).where(and(eq(purchases.id, input.purchaseId), eq(purchases.labId, user.labId)))).at(0);
    if (!pur) return fail("Purchase not found.");
    if (pur.status !== "short") return fail("Nothing is missing on this purchase.");
    const open = (await db.select({ code: goodsNotices.code }).from(goodsNotices).where(and(eq(goodsNotices.purchaseId, pur.id), eq(goodsNotices.status, "open")))).at(0);
    if (open) return fail(`${open.code} is already issued for this purchase.`);
    const notice = await buildNotice(user, pur, await shortLines(pur.id), input.note);
    await db.insert(goodsNotices).values(notice);
    await audit(user, "gnr.issue", { entity: "goods_notice", entityId: notice.id, summary: `Issued ${notice.code} for ${pur.code}, bill ${pur.billNo}` });
    refresh();
    return ok({ id: notice.id }, `${notice.code} issued`);
  });
}

async function openNotice(user: SessionUser, id: string) {
  const row = (
    await db
      .select({ n: goodsNotices, p: purchases })
      .from(goodsNotices)
      .innerJoin(purchases, eq(goodsNotices.purchaseId, purchases.id))
      .where(and(eq(goodsNotices.id, id), eq(goodsNotices.labId, user.labId)))
  ).at(0);
  if (!row) throw new Error("Notice not found.");
  if (row.n.status !== "open") throw new Error("This notice is already closed.");
  return row;
}

const deliverySchema = z.object({
  noticeId: z.string(),
  lines: z.array(
    z.object({
      purchaseItemId: z.string(),
      qty: amount("Enter the quantity as a number"),
      lotNo: optionalText(60),
      expiry: day("Check the expiry date").optional().nullable(),
      noExpiry: z.boolean().default(false),
    }),
  ),
});

/** The supplier sent the missing goods, all or some: they go into stock. */
export async function receiveMissingGoods(input: z.input<typeof deliverySchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const parsed = deliverySchema.safeParse(input);
    if (!parsed.success) return fail(firstError(parsed.error));
    const { n, p: pur } = await openNotice(user, parsed.data.noticeId);
    const short = await shortLines(pur.id);
    const got = parsed.data.lines.filter((l) => l.qty > 0);
    if (got.length === 0) return fail("Enter the quantity delivered.");
    for (const g of got) {
      const l = short.find((s) => s.id === g.purchaseItemId);
      if (!l) return fail("Item not found.");
      if (g.qty > missingQty(l)) return fail(`Only ${fmtQty(missingQty(l))} ${l.unit} of ${l.itemName} is pending.`);
      if (!g.lotNo) return fail(`Enter the lot number of ${l.itemName}.`);
      if (!g.expiry && !g.noExpiry) return fail(`Enter the expiry date of ${l.itemName}, or tick “No expiry”.`);
    }
    const done = short.every((l) => missingQty({ ...l, laterQty: l.laterQty + (got.find((g) => g.purchaseItemId === l.id)?.qty ?? 0) }) === 0);
    await db.batch([
      db
        .update(goodsNotices)
        .set(done ? { status: "delivered", closedAt: new Date(), closedByName: user.name } : { updatedBy: user.id })
        .where(eq(goodsNotices.id, n.id)),
      db.update(purchases).set({ status: done ? "complete" : "short", updatedBy: user.id }).where(eq(purchases.id, pur.id)),
      ...got.flatMap((g) => {
        const l = short.find((s) => s.id === g.purchaseItemId)!;
        return [
          db.update(purchaseItems).set({ laterQty: roundQty(l.laterQty + g.qty) }).where(eq(purchaseItems.id, l.id)),
          ...lotInserts(user, { itemId: l.itemId, purchaseId: pur.id, lotNo: g.lotNo!, expiryDate: g.noExpiry ? null : labDay(g.expiry, "end"), qtyReceived: roundQty(g.qty), unitCost: l.rate }, `${n.code}, bill ${pur.billNo}`, l.machineId),
        ];
      }),
    ]);
    await audit(user, "gnr.delivered", { entity: "goods_notice", entityId: n.id, summary: `${n.code}: ${done ? "all" : "some"} missing goods delivered` });
    refresh();
    return ok(undefined, done ? `Stock updated and ${n.code} closed` : "Stock updated. Some goods are still pending");
  });
}

/** Settle with a credit note, or withdraw a notice issued by mistake. */
export async function closeNotice(input: { noticeId: string; how: "credited" | "cancelled"; note: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const note = (input.note ?? "").trim();
    if (input.how !== "credited" && input.how !== "cancelled") return fail("Please check the form.");
    if (!note) return fail(input.how === "credited" ? "Enter the credit note number." : "Enter the reason.");
    const { n, p: pur } = await openNotice(user, input.noticeId);
    const close = db.update(goodsNotices).set({ status: input.how, closingNote: note.slice(0, 200), closedAt: new Date(), closedByName: user.name }).where(eq(goodsNotices.id, n.id));
    if (input.how === "credited") await db.batch([close, db.update(purchases).set({ status: "complete", updatedBy: user.id }).where(eq(purchases.id, pur.id))]);
    else await close;
    await audit(user, `gnr.${input.how}`, { entity: "goods_notice", entityId: n.id, summary: `${n.code} ${input.how === "credited" ? "settled by credit note" : "cancelled"}: ${note}` });
    refresh();
    return ok(undefined, `${n.code} ${input.how === "credited" ? "settled" : "cancelled"}`);
  });
}

// ── Stock out ──────────────────────────────────────────────────────────────

/** Issue stock to a machine, earliest expiry first. Expired lots are never issued. */
export async function issueStock(input: { itemId: string; qty: number; machineId?: string | null; lotId?: string | null; note?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const it = (await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.labId, user.labId)))).at(0);
    if (!it) return fail("Item not found.");
    const qty = roundQty(Number(input.qty));
    if (!(qty > 0)) return fail("Enter the quantity.");
    const machine = input.machineId ? (await db.select({ id: analyzers.id, name: analyzers.name }).from(analyzers).where(and(eq(analyzers.id, input.machineId), eq(analyzers.labId, user.labId)))).at(0) : null;
    if (input.machineId && !machine) return fail("Machine not found.");
    const usable = await db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.itemId, it.id), gt(inventoryLots.qtyRemaining, 0), or(isNull(inventoryLots.expiryDate), gt(inventoryLots.expiryDate, new Date()))))
      .orderBy(sql`${inventoryLots.expiryDate} is null`, asc(inventoryLots.expiryDate), asc(inventoryLots.receivedAt));
    const before = roundQty(usable.reduce((s, l) => s + l.qtyRemaining, 0));
    const lots = input.lotId ? usable.filter((l) => l.id === input.lotId) : usable;
    const available = roundQty(lots.reduce((s, l) => s + l.qtyRemaining, 0));
    if (available < qty) return fail(`Only ${fmtQty(available)} ${it.unit} available.`);

    let left = qty;
    for (const lot of lots) {
      if (left <= 0) break;
      const take = roundQty(Math.min(left, lot.qtyRemaining));
      // Guarded, so two people issuing at once can't take the same stock twice.
      const taken = await db
        .update(inventoryLots)
        .set({ qtyRemaining: sql`round(${inventoryLots.qtyRemaining} - ${take}, 4)` })
        .where(and(eq(inventoryLots.id, lot.id), gte(inventoryLots.qtyRemaining, take)))
        .returning({ id: inventoryLots.id });
      if (taken.length === 0) {
        refresh();
        return fail("The stock has just changed. Please check it and try again.");
      }
      await db.insert(inventoryTxns).values({ labId: user.labId, itemId: it.id, lotId: lot.id, machineId: machine?.id ?? null, type: "issue", qty: -take, note: input.note?.trim().slice(0, 200) || null, actorId: user.id, actorName: user.name });
      left = roundQty(left - take);
    }
    // Alert once, when this issue takes the item down to its reorder level.
    if (before > it.reorderLevel && before - qty <= it.reorderLevel) notifyLowStock(user.labId, it.id, it.name);
    refresh();
    return ok(undefined, `${fmtQty(qty)} ${it.unit} issued${machine ? ` to ${machine.name}` : ""}`);
  });
}

/** Physical count or write-off for one lot: set what is really on the shelf. */
export async function adjustLot(input: { lotId: string; qty: number; reason: "count" | "expired" | "damaged" }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.INVENTORY_MANAGE);
    const lot = (await db.select().from(inventoryLots).where(and(eq(inventoryLots.id, input.lotId), eq(inventoryLots.labId, user.labId)))).at(0);
    if (!lot) return fail("Lot not found.");
    const qty = roundQty(Number(input.qty));
    if (!(qty >= 0)) return fail("Enter the quantity.");
    const diff = roundQty(qty - lot.qtyRemaining);
    if (diff === 0) return fail("The quantity is the same as before.");
    await db.batch([
      db.update(inventoryLots).set({ qtyRemaining: qty }).where(eq(inventoryLots.id, lot.id)),
      db.insert(inventoryTxns).values({
        labId: user.labId,
        itemId: lot.itemId,
        lotId: lot.id,
        type: input.reason === "count" ? "adjust" : "expire",
        qty: diff,
        note: input.reason === "count" ? "Stock count" : input.reason === "expired" ? "Expired" : "Damaged",
        actorId: user.id,
        actorName: user.name,
      }),
    ]);
    await audit(user, "inventory.adjust", { summary: `Lot ${lot.lotNo}: ${fmtQty(lot.qtyRemaining)} to ${fmtQty(qty)} (${input.reason})` });
    refresh();
    return ok(undefined, "Stock updated");
  });
}
