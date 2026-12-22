import "server-only";
import { db } from "@/db/client";
import { analyzers, departments, goodsNotices, inventoryItems, inventoryLots, inventoryTxns, purchaseItems, purchases, suppliers } from "@/db/schema";
import { and, asc, desc, eq, gt, gte, inArray, lte, ne, or, sql } from "drizzle-orm";
import { labDayBounds, labDaysAgo, parseLabYmd } from "@/lib/datetime";
import { missingQty, roundMoney } from "@/lib/inventory";

export type InventoryStatus = "reorder" | "expired" | "expiring" | "ok";

const DAY = 86400000;
export const EXPIRING_DAYS = 30;

/** "from"/"to" filter values as instants; open-ended ranges start `days` back. */
export function periodBounds(from: string | undefined, to: string | undefined, days: number) {
  const f = from ? parseLabYmd(from) : null;
  const t = to ? parseLabYmd(to) : null;
  return { start: f ? labDayBounds(f.y, f.m, f.d).start : labDaysAgo(days), end: t ? labDayBounds(t.y, t.m, t.d).end : new Date() };
}

/** Machines for pickers and filters. */
export async function machineOptions(labId: string) {
  return db
    .select({ id: analyzers.id, name: analyzers.name, isActive: analyzers.isActive })
    .from(analyzers)
    .where(eq(analyzers.labId, labId))
    .orderBy(asc(analyzers.name));
}

export async function listSuppliers(labId: string) {
  return db.select().from(suppliers).where(eq(suppliers.labId, labId)).orderBy(desc(suppliers.isActive), asc(suppliers.name));
}

export async function listInventory(labId: string) {
  const [items, lots, usage] = await db.batch([
    db
      .select({ i: inventoryItems, machineName: analyzers.name, supplierName: suppliers.name })
      .from(inventoryItems)
      .leftJoin(analyzers, eq(inventoryItems.machineId, analyzers.id))
      .leftJoin(suppliers, eq(inventoryItems.supplierId, suppliers.id))
      .where(eq(inventoryItems.labId, labId))
      .orderBy(sql`${analyzers.name} is null`, asc(analyzers.name), asc(inventoryItems.name)),
    db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.labId, labId), gt(inventoryLots.qtyRemaining, 0)))
      .orderBy(sql`${inventoryLots.expiryDate} is null`, asc(inventoryLots.expiryDate), asc(inventoryLots.receivedAt)),
    db
      .select({ itemId: inventoryTxns.itemId, used: sql<number>`-sum(${inventoryTxns.qty})` })
      .from(inventoryTxns)
      .where(and(gte(inventoryTxns.at, labDaysAgo(30)), sql`${inventoryTxns.type} in ('usage','issue')`))
      .groupBy(inventoryTxns.itemId),
  ]);
  const usedBy = new Map(usage.map((u) => [u.itemId, Number(u.used) || 0]));
  const now = Date.now();
  const soon = now + EXPIRING_DAYS * DAY;
  return items.map(({ i, machineName, supplierName }) => {
    const mine = lots
      .filter((l) => l.itemId === i.id)
      .map((l) => ({ ...l, state: !l.expiryDate || l.expiryDate.getTime() > soon ? ("ok" as const) : l.expiryDate.getTime() > now ? ("expiring" as const) : ("expired" as const) }));
    // Expired lots may still be on the shelf but can't be issued.
    const usableStock = mine.filter((l) => l.state !== "expired").reduce((s, l) => s + l.qtyRemaining, 0);
    const expired = mine.some((l) => l.state === "expired");
    const expiring = mine.some((l) => l.state === "expiring");
    const status: InventoryStatus = usableStock <= i.reorderLevel ? "reorder" : expired ? "expired" : expiring ? "expiring" : "ok";
    return {
      item: i,
      machineName,
      supplierName,
      lots: mine,
      usableStock,
      value: mine.reduce((s, l) => s + l.qtyRemaining * l.unitCost, 0),
      used30: usedBy.get(i.id) ?? 0,
      hasExpiry: expired || expiring,
      status,
    };
  });
}
export type InventoryRow = Awaited<ReturnType<typeof listInventory>>[number];

/** Suggested order: bring each low item up to twice its reorder level (or 30 days of use). */
export function suggestOrderQty(r: InventoryRow) {
  return Math.max(1, Math.ceil(Math.max(r.item.reorderLevel * 2, r.used30) - r.usableStock));
}

// ── Purchases ──────────────────────────────────────────────────────────────

export type PurchaseFilter = { q?: string; from?: string; to?: string; machine?: string; status?: string };

export async function listPurchases(labId: string, f: PurchaseFilter) {
  const term = f.q?.trim() ? `%${f.q.trim()}%` : null;
  const conds = [eq(purchases.labId, labId)];
  // A search looks through every bill; otherwise the list is bounded by date.
  if (!term || f.from || f.to) {
    const { start, end } = periodBounds(f.from, f.to, 90);
    conds.push(gte(purchases.receivedAt, start), lte(purchases.receivedAt, end));
  }
  if (term) conds.push(or(sql`${purchases.billNo} like ${term}`, sql`${purchases.code} like ${term}`, sql`${suppliers.name} like ${term}`)!);
  if (f.status === "short" || f.status === "complete" || f.status === "cancelled") conds.push(eq(purchases.status, f.status));
  if (f.machine === "general") conds.push(sql`exists (select 1 from purchase_items pi where pi.purchase_id = purchases.id and pi.machine_id is null)`);
  else if (f.machine) conds.push(sql`exists (select 1 from purchase_items pi where pi.purchase_id = purchases.id and pi.machine_id = ${f.machine})`);
  const rows = await db
    .select({ p: purchases, supplierName: suppliers.name })
    .from(purchases)
    .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
    .where(and(...conds))
    .orderBy(desc(purchases.receivedAt), desc(purchases.createdAt))
    .limit(200);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.p.id);
  const [lines, notices] = await db.batch([
    db
      .select({ purchaseId: purchaseItems.purchaseId, machineName: analyzers.name })
      .from(purchaseItems)
      .leftJoin(analyzers, eq(purchaseItems.machineId, analyzers.id))
      .where(inArray(purchaseItems.purchaseId, ids)),
    db
      .select({ purchaseId: goodsNotices.purchaseId, code: goodsNotices.code, status: goodsNotices.status, amount: goodsNotices.amount })
      .from(goodsNotices)
      .where(and(inArray(goodsNotices.purchaseId, ids), ne(goodsNotices.status, "cancelled")))
      .orderBy(desc(goodsNotices.issuedAt)),
  ]);
  return rows.map(({ p, supplierName }) => {
    const mine = lines.filter((l) => l.purchaseId === p.id);
    const credited = notices.filter((n) => n.purchaseId === p.id && n.status === "credited").reduce((s, n) => s + n.amount, 0);
    const owed = p.status === "cancelled" ? 0 : Math.max(0, roundMoney(p.total - credited - p.paidAmount));
    return { ...p, supplierName, itemCount: mine.length, machines: [...new Set(mine.map((l) => l.machineName))], notice: notices.find((n) => n.purchaseId === p.id) ?? null, owed };
  });
}

export async function getPurchase(labId: string, id: string) {
  const head = (
    await db
      .select({ p: purchases, supplier: suppliers })
      .from(purchases)
      .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .where(and(eq(purchases.id, id), eq(purchases.labId, labId)))
  ).at(0);
  if (!head) return null;
  const [lines, notices, lots] = await db.batch([
    db
      .select({ l: purchaseItems, itemName: inventoryItems.name, unit: inventoryItems.unit, packSize: inventoryItems.packSize, machineName: analyzers.name })
      .from(purchaseItems)
      .innerJoin(inventoryItems, eq(purchaseItems.itemId, inventoryItems.id))
      .leftJoin(analyzers, eq(purchaseItems.machineId, analyzers.id))
      .where(eq(purchaseItems.purchaseId, id))
      .orderBy(asc(purchaseItems.displayOrder)),
    db.select().from(goodsNotices).where(eq(goodsNotices.purchaseId, id)).orderBy(desc(goodsNotices.issuedAt)),
    db.select().from(inventoryLots).where(eq(inventoryLots.purchaseId, id)),
  ]);
  return {
    purchase: head.p,
    supplier: head.supplier,
    lines: lines.map(({ l, ...rest }) => ({ ...l, ...rest, missing: missingQty(l) })),
    notices,
    /** A bill can be cancelled only while everything it brought in is still on the shelf. */
    untouched: lots.every((l) => l.qtyRemaining === l.qtyReceived),
  };
}

// ── GNR (Goods Not Received notices) ───────────────────────────────────────

export async function listNotices(labId: string, f: { status?: string; q?: string }) {
  const term = f.q?.trim() ? `%${f.q.trim()}%` : null;
  const conds = [eq(goodsNotices.labId, labId)];
  if (f.status === "open" || f.status === "cancelled") conds.push(eq(goodsNotices.status, f.status));
  if (f.status === "closed") conds.push(inArray(goodsNotices.status, ["delivered", "credited"]));
  if (term) conds.push(or(sql`${goodsNotices.code} like ${term}`, sql`${purchases.billNo} like ${term}`, sql`${suppliers.name} like ${term}`)!);
  return db
    .select({ n: goodsNotices, supplierName: suppliers.name, billNo: purchases.billNo })
    .from(goodsNotices)
    .innerJoin(purchases, eq(goodsNotices.purchaseId, purchases.id))
    .innerJoin(suppliers, eq(goodsNotices.supplierId, suppliers.id))
    .where(and(...conds))
    .orderBy(desc(goodsNotices.issuedAt))
    .limit(200);
}

export async function getNotice(labId: string, id: string) {
  return (
    await db
      .select({ n: goodsNotices, supplier: suppliers, purchase: purchases })
      .from(goodsNotices)
      .innerJoin(purchases, eq(goodsNotices.purchaseId, purchases.id))
      .innerJoin(suppliers, eq(goodsNotices.supplierId, suppliers.id))
      .where(and(eq(goodsNotices.id, id), eq(goodsNotices.labId, labId)))
  ).at(0);
}

// ── Movements ──────────────────────────────────────────────────────────────

/** The machine a movement counts for: where it was issued, else the item's own. */
const machineOf = sql<string | null>`coalesce(${inventoryTxns.machineId}, ${inventoryItems.machineId})`;

export async function listMovements(labId: string, f: { from?: string; to?: string; machine?: string; type?: string }) {
  const { start, end } = periodBounds(f.from, f.to, 30);
  const period = and(gte(inventoryTxns.at, start), lte(inventoryTxns.at, end), eq(inventoryItems.labId, labId));
  const conds = [period];
  if (f.machine === "general") conds.push(sql`${machineOf} is null`);
  else if (f.machine) conds.push(sql`${machineOf} = ${f.machine}`);
  if (f.type === "receive" || f.type === "issue") conds.push(eq(inventoryTxns.type, f.type));
  if (f.type === "adjust") conds.push(inArray(inventoryTxns.type, ["adjust", "expire"]));
  const [rows, byMachine] = await db.batch([
    db
      .select({ t: inventoryTxns, itemName: inventoryItems.name, unit: inventoryItems.unit, lotNo: inventoryLots.lotNo, expiryDate: inventoryLots.expiryDate, machineName: analyzers.name })
      .from(inventoryTxns)
      .innerJoin(inventoryItems, eq(inventoryTxns.itemId, inventoryItems.id))
      .leftJoin(inventoryLots, eq(inventoryTxns.lotId, inventoryLots.id))
      .leftJoin(analyzers, eq(analyzers.id, machineOf))
      .where(and(...conds))
      .orderBy(desc(inventoryTxns.at))
      .limit(300),
    db
      .select({ machineName: analyzers.name, issues: sql<number>`count(*)`, value: sql<number>`-sum(${inventoryTxns.qty} * coalesce(${inventoryLots.unitCost}, 0))` })
      .from(inventoryTxns)
      .innerJoin(inventoryItems, eq(inventoryTxns.itemId, inventoryItems.id))
      .leftJoin(inventoryLots, eq(inventoryTxns.lotId, inventoryLots.id))
      .leftJoin(analyzers, eq(analyzers.id, machineOf))
      .where(and(period, eq(inventoryTxns.type, "issue")))
      .groupBy(machineOf),
  ]);
  return { rows, byMachine: byMachine.map((m) => ({ ...m, issues: Number(m.issues), value: Number(m.value) || 0 })).sort((a, b) => b.value - a.value) };
}

// ── Machines ───────────────────────────────────────────────────────────────

export async function listMachines(labId: string) {
  const [rows, items] = await db.batch([
    db
      .select({ a: analyzers, departmentName: departments.name })
      .from(analyzers)
      .leftJoin(departments, eq(analyzers.departmentId, departments.id))
      .where(eq(analyzers.labId, labId))
      .orderBy(desc(analyzers.isActive), asc(analyzers.name)),
    db
      .select({ machineId: inventoryItems.machineId, n: sql<number>`count(*)` })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.labId, labId), eq(inventoryItems.isActive, true)))
      .groupBy(inventoryItems.machineId),
  ]);
  return rows.map(({ a, departmentName }) => ({
    id: a.id,
    name: a.name,
    departmentId: a.departmentId,
    departmentName,
    serialNo: a.serialNo,
    serviceContact: a.serviceContact,
    notes: a.notes,
    isActive: a.isActive,
    /** Null when the machine is not interfaced with the software. */
    connection: a.bridgeId ? a.connection : null,
    itemCount: Number(items.find((i) => i.machineId === a.id)?.n ?? 0),
  }));
}
