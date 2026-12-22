import "server-only";
import { db } from "@/db/client";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import {
  bills,
  cashBook,
  doctorPayoutItems,
  doctorPayouts,
  patients,
  purchases,
  referringDoctors,
  supplierPayments,
  suppliers,
  visits,
  type MoneyAccount,
} from "@/db/schema";
import { labDayBounds, labYmd, parseLabYmd } from "@/lib/datetime";
import { commissionOf } from "@/lib/accounts";
import { round2 } from "@/lib/billing-engine";

/** "YYYY-MM-DD" at the lab for an instant. */
export function ymdOf(d: Date) {
  const { y, m, d: day } = labYmd(d);
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The instants a from/to day range starts and ends at the lab (defaults: today). */
export function labRange(from?: string, to?: string) {
  const today = labYmd(new Date());
  const f = (from && parseLabYmd(from)) || today;
  const t = (to && parseLabYmd(to)) || (from && parseLabYmd(from)) || today;
  const { start } = labDayBounds(f.y, f.m, f.d);
  const { end } = labDayBounds(t.y, t.m, t.d);
  return start <= end ? { start, end } : { start: labDayBounds(t.y, t.m, t.d).start, end: labDayBounds(f.y, f.m, f.d).end };
}

// ── Cash & Bank ────────────────────────────────────────────────────────────

/** Movements in a range with the balance each account had before and after it. */
export async function getCashBook(labId: string, opts: { from?: string; to?: string; account?: string; type?: string } = {}) {
  const { start, end } = labRange(opts.from, opts.to);
  const account = opts.account === "cash" || opts.account === "bank" ? (opts.account as MoneyAccount) : null;

  const sumUntil = (cond: ReturnType<typeof lt>) =>
    db
      .select({ account: cashBook.account, total: sql<number>`coalesce(sum(${cashBook.amount}), 0)` })
      .from(cashBook)
      .where(and(eq(cashBook.labId, labId), eq(cashBook.status, "active"), cond))
      .groupBy(cashBook.account);

  const conds = [eq(cashBook.labId, labId), gte(cashBook.at, start), lte(cashBook.at, end)];
  if (account) conds.push(eq(cashBook.account, account));
  if (opts.type && opts.type !== "all") conds.push(eq(cashBook.type, opts.type as typeof cashBook.$inferSelect.type));

  const [before, until, rows] = await Promise.all([
    sumUntil(lt(cashBook.at, start)),
    sumUntil(lte(cashBook.at, end)),
    db.select().from(cashBook).where(and(...conds)).orderBy(desc(cashBook.at), desc(cashBook.createdAt)).limit(2000),
  ]);
  const pick = (list: { account: MoneyAccount; total: number }[]) => {
    const o: Record<MoneyAccount, number> = { cash: 0, bank: 0 };
    for (const r of list) o[r.account] = round2(Number(r.total));
    return o;
  };
  const active = rows.filter((r) => r.status === "active");
  const sum = (acc: MoneyAccount, sign: 1 | -1) => round2(active.filter((r) => r.account === acc && Math.sign(r.amount) === sign).reduce((s, r) => s + r.amount, 0));
  return {
    range: { start, end },
    opening: pick(before),
    closing: pick(until),
    moneyIn: { cash: sum("cash", 1), bank: sum("bank", 1) },
    moneyOut: { cash: Math.abs(sum("cash", -1)), bank: Math.abs(sum("bank", -1)) },
    rows,
  };
}

/** Expense headings already used, for the suggestions list. */
export async function getExpenseCategories(labId: string) {
  const rows = await db
    .selectDistinct({ category: cashBook.category })
    .from(cashBook)
    .where(and(eq(cashBook.labId, labId), inArray(cashBook.type, ["expense", "income"])))
    .limit(100);
  return rows.map((r) => r.category).filter((c): c is string => !!c);
}

/** Expenses by heading for a range (Financial Reports). */
export async function getExpensesByCategory(labId: string, from?: string, to?: string) {
  const { start, end } = labRange(from, to);
  const rows = await db
    .select({ category: cashBook.category, total: sql<number>`coalesce(sum(-${cashBook.amount}), 0)` })
    .from(cashBook)
    .where(and(eq(cashBook.labId, labId), eq(cashBook.type, "expense"), eq(cashBook.status, "active"), gte(cashBook.at, start), lte(cashBook.at, end)))
    .groupBy(cashBook.category)
    .orderBy(desc(sql`sum(-${cashBook.amount})`));
  return rows.map((r) => ({ category: r.category ?? "Other", total: round2(Number(r.total)) }));
}

/** Money paid out in a range by kind (Financial Reports). */
export async function getPayoutTotals(labId: string, from?: string, to?: string) {
  const { start, end } = labRange(from, to);
  const rows = await db
    .select({ type: cashBook.type, total: sql<number>`coalesce(sum(${cashBook.amount}), 0)` })
    .from(cashBook)
    .where(and(eq(cashBook.labId, labId), eq(cashBook.status, "active"), gte(cashBook.at, start), lte(cashBook.at, end)))
    .groupBy(cashBook.type);
  const get = (t: string) => round2(Number(rows.find((r) => r.type === t)?.total ?? 0));
  const out = (t: string) => 0 - get(t); // 0 - 0 is 0, where -0 would print "-0.00"
  return { doctors: out("doctor_payout"), suppliers: out("supplier_payment"), expenses: out("expense"), refunds: out("refund"), income: get("income") };
}

// ── Doctor commissions ─────────────────────────────────────────────────────

const commissionExpr = sql<number>`round((${bills.subtotal} - ${bills.discountAmount}) * ${bills.commissionPercent} / 100.0, 2)`;

/** Every doctor with what is owed now, what is waiting on patients, and the last payout. */
export async function getDoctorSummaries(labId: string) {
  const [doctors, owed, lastPaid] = await Promise.all([
    db.select().from(referringDoctors).where(eq(referringDoctors.labId, labId)).orderBy(asc(referringDoctors.name)),
    db
      .select({
        doctorId: bills.doctorId,
        payable: sql<number>`coalesce(sum(case when ${bills.dueAmount} <= 0 then ${commissionExpr} else 0 end), 0)`,
        payableCount: sql<number>`sum(case when ${bills.dueAmount} <= 0 then 1 else 0 end)`,
        waiting: sql<number>`coalesce(sum(case when ${bills.dueAmount} > 0 then ${commissionExpr} else 0 end), 0)`,
        waitingCount: sql<number>`sum(case when ${bills.dueAmount} > 0 then 1 else 0 end)`,
        oldest: sql<number>`min(${bills.createdAt})`,
      })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), isNull(bills.commissionPayoutId), sql`${bills.doctorId} is not null`, sql`${bills.commissionPercent} > 0`))
      .groupBy(bills.doctorId),
    db
      .select({ doctorId: doctorPayouts.doctorId, paidAt: doctorPayouts.paidAt, periodFrom: doctorPayouts.periodFrom, periodTo: doctorPayouts.periodTo, amount: doctorPayouts.amount, code: doctorPayouts.code })
      .from(doctorPayouts)
      .where(and(eq(doctorPayouts.labId, labId), eq(doctorPayouts.status, "active")))
      .orderBy(desc(doctorPayouts.paidAt))
      .limit(1000),
  ]);
  const owedBy = new Map(owed.map((o) => [o.doctorId, o]));
  const lastBy = new Map<string, (typeof lastPaid)[number]>();
  for (const p of lastPaid) if (!lastBy.has(p.doctorId)) lastBy.set(p.doctorId, p);
  return doctors.map((d) => {
    const o = owedBy.get(d.id);
    return {
      ...d,
      payable: round2(Number(o?.payable ?? 0)),
      payableCount: Number(o?.payableCount ?? 0),
      waiting: round2(Number(o?.waiting ?? 0)),
      waitingCount: Number(o?.waitingCount ?? 0),
      oldestUnpaid: o?.oldest ? new Date(Number(o.oldest) * 1000) : null,
      last: lastBy.get(d.id) ?? null,
    };
  });
}

/** The default range for the next payout: the day after the last one, for one cycle, never past today. */
export function nextPayoutRange(cycle: "daily" | "weekly" | "monthly", lastTo: Date | null, oldestUnpaid: Date | null) {
  const today = ymdOf(new Date());
  const startDay = lastTo ? new Date(lastTo.getTime() + 24 * 3600 * 1000) : oldestUnpaid ?? new Date();
  let from = ymdOf(startDay);
  if (from > today) from = today;
  const p = parseLabYmd(from)!;
  let to: string;
  if (cycle === "daily") to = from;
  else if (cycle === "weekly") to = ymdOf(new Date(labDayBounds(p.y, p.m, p.d).start.getTime() + 6 * 24 * 3600 * 1000 + 3600 * 1000));
  else {
    const last = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
    to = `${p.y}-${String(p.m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  }
  if (to > today) to = today;
  return { from, to };
}

/**
 * One doctor's statement for a range: the bills whose commission can be paid
 * now (patient has paid in full, not in any payout), those still waiting on the
 * patient, earlier payouts, and paid-out bills that have since changed.
 */
export async function getDoctorAccount(labId: string, doctorId: string, from: string, to: string) {
  const doctor = (await db.select().from(referringDoctors).where(and(eq(referringDoctors.id, doctorId), eq(referringDoctors.labId, labId)))).at(0);
  if (!doctor) return null;
  const { start, end } = labRange(from, to);

  const billCols = {
    id: bills.id,
    code: bills.code,
    createdAt: bills.createdAt,
    subtotal: bills.subtotal,
    discountAmount: bills.discountAmount,
    commissionPercent: bills.commissionPercent,
    grandTotal: bills.grandTotal,
    dueAmount: bills.dueAmount,
    visitId: bills.visitId,
    visitCode: visits.code,
    patientName: patients.fullName,
  };
  const [open, payouts, changed] = await Promise.all([
    // Unpaid commission up to the end of the range, earlier days included: a
    // bill cleared after its week was settled is still owed in the next payout.
    db
      .select(billCols)
      .from(bills)
      .innerJoin(visits, eq(bills.visitId, visits.id))
      .innerJoin(patients, eq(bills.patientId, patients.id))
      .where(and(eq(bills.doctorId, doctorId), isNull(bills.commissionPayoutId), eq(bills.status, "active"), sql`${bills.commissionPercent} > 0`, lte(bills.createdAt, end)))
      .orderBy(asc(bills.createdAt))
      .limit(3000),
    db.select().from(doctorPayouts).where(and(eq(doctorPayouts.labId, labId), eq(doctorPayouts.doctorId, doctorId))).orderBy(desc(doctorPayouts.paidAt)).limit(200),
    // Paid-out bills that were cancelled or changed afterwards.
    db
      .select({
        billId: doctorPayoutItems.billId,
        billCode: doctorPayoutItems.billCode,
        patientName: doctorPayoutItems.patientName,
        paid: doctorPayoutItems.commission,
        payoutCode: doctorPayouts.code,
        paidAt: doctorPayouts.paidAt,
        billStatus: bills.status,
        now: commissionExpr,
      })
      .from(doctorPayoutItems)
      .innerJoin(doctorPayouts, eq(doctorPayoutItems.payoutId, doctorPayouts.id))
      .innerJoin(bills, eq(doctorPayoutItems.billId, bills.id))
      .where(and(eq(doctorPayouts.doctorId, doctorId), eq(doctorPayouts.status, "active"), sql`(${bills.status} = 'cancelled' or abs(${commissionExpr} - ${doctorPayoutItems.commission}) > 0.009)`))
      .limit(500),
  ]);

  const shaped = open.map((b) => ({ ...b, net: round2(b.subtotal - b.discountAmount), commission: commissionOf(b), earlier: b.createdAt < start }));
  const payable = shaped.filter((b) => b.dueAmount <= 0);
  const waiting = shaped.filter((b) => b.dueAmount > 0);
  return {
    doctor,
    range: { start, end },
    payable,
    waiting,
    payouts,
    flagged: changed.map((c) => {
      const now = c.billStatus === "cancelled" ? 0 : round2(Number(c.now));
      return { ...c, now, diff: round2(c.paid - now) };
    }),
  };
}

export async function getDoctorPayout(labId: string, id: string) {
  const payout = (await db.select().from(doctorPayouts).where(and(eq(doctorPayouts.id, id), eq(doctorPayouts.labId, labId)))).at(0);
  if (!payout) return null;
  const items = await db.select().from(doctorPayoutItems).where(eq(doctorPayoutItems.payoutId, id)).orderBy(asc(doctorPayoutItems.billDate));
  return { payout, items };
}

// ── Suppliers ──────────────────────────────────────────────────────────────

/**
 * Credit notes accepted against each purchase (GNR closed by credit). The
 * table is named in full: in a select with no joins Drizzle drops it, and
 * `g.purchase_id = id` would compare the notice with itself.
 */
const creditedSql = sql<number>`coalesce((select sum(g.amount) from goods_notices g where g.purchase_id = purchases.id and g.status = 'credited'), 0)`;

/** Every supplier with what was billed, credited, paid and is still owed. */
export async function getSupplierSummaries(labId: string) {
  const [list, totals, lastPaid] = await Promise.all([
    db.select().from(suppliers).where(eq(suppliers.labId, labId)).orderBy(asc(suppliers.name)),
    db
      .select({
        supplierId: purchases.supplierId,
        billed: sql<number>`coalesce(sum(${purchases.total}), 0)`,
        credited: sql<number>`coalesce(sum(${creditedSql}), 0)`,
        paid: sql<number>`coalesce(sum(${purchases.paidAmount}), 0)`,
        bills: sql<number>`count(*)`,
      })
      .from(purchases)
      .where(and(eq(purchases.labId, labId), ne(purchases.status, "cancelled")))
      .groupBy(purchases.supplierId),
    db
      .select({ supplierId: supplierPayments.supplierId, paidAt: sql<number>`max(${supplierPayments.paidAt})` })
      .from(supplierPayments)
      .where(and(eq(supplierPayments.labId, labId), eq(supplierPayments.status, "active")))
      .groupBy(supplierPayments.supplierId),
  ]);
  const t = new Map(totals.map((r) => [r.supplierId, r]));
  const last = new Map(lastPaid.map((r) => [r.supplierId, r.paidAt ? new Date(Number(r.paidAt) * 1000) : null]));
  return list.map((s) => {
    const r = t.get(s.id);
    const billed = round2(Number(r?.billed ?? 0));
    const credited = round2(Number(r?.credited ?? 0));
    const paid = round2(Number(r?.paid ?? 0));
    return { ...s, billed, credited, paid, owed: round2(Math.max(0, billed - credited - paid)), bills: Number(r?.bills ?? 0), lastPaidAt: last.get(s.id) ?? null };
  });
}

/** Purchases of one supplier with what is still owed on each (oldest first), and the payments made. */
export async function getSupplierAccount(labId: string, supplierId: string) {
  const supplier = (await db.select().from(suppliers).where(and(eq(suppliers.id, supplierId), eq(suppliers.labId, labId)))).at(0);
  if (!supplier) return null;
  const [bills_, pays] = await Promise.all([
    db
      .select({ id: purchases.id, code: purchases.code, billNo: purchases.billNo, billDate: purchases.billDate, total: purchases.total, paidAmount: purchases.paidAmount, status: purchases.status, credited: creditedSql })
      .from(purchases)
      .where(and(eq(purchases.labId, labId), eq(purchases.supplierId, supplierId)))
      .orderBy(asc(purchases.billDate), asc(purchases.createdAt))
      .limit(1000),
    db
      .select({ p: supplierPayments, billNo: purchases.billNo, purchaseCode: purchases.code })
      .from(supplierPayments)
      .innerJoin(purchases, eq(supplierPayments.purchaseId, purchases.id))
      .where(and(eq(supplierPayments.labId, labId), eq(supplierPayments.supplierId, supplierId)))
      .orderBy(desc(supplierPayments.paidAt))
      .limit(500),
  ]);
  const purchasesOut = bills_.map((b) => {
    const credited = round2(Number(b.credited));
    return { ...b, credited, owed: b.status === "cancelled" ? 0 : round2(Math.max(0, b.total - credited - b.paidAmount)) };
  });
  // One row per payment, its parts listed under it.
  const byCode = new Map<string, { code: string; paidAt: Date; account: MoneyAccount; reference: string | null; note: string | null; paidByName: string | null; status: string; cancelReason: string | null; amount: number; parts: { billNo: string; purchaseCode: string; amount: number }[] }>();
  for (const r of pays) {
    const g = byCode.get(r.p.code) ?? { code: r.p.code, paidAt: r.p.paidAt, account: r.p.account, reference: r.p.reference, note: r.p.note, paidByName: r.p.paidByName, status: r.p.status, cancelReason: r.p.cancelReason, amount: 0, parts: [] };
    g.amount = round2(g.amount + r.p.amount);
    g.parts.push({ billNo: r.billNo, purchaseCode: r.purchaseCode, amount: r.p.amount });
    byCode.set(r.p.code, g);
  }
  return {
    supplier,
    purchases: purchasesOut,
    owed: round2(purchasesOut.reduce((s, b) => s + b.owed, 0)),
    payments: [...byCode.values()],
  };
}

/** What is still owed on one purchase. */
export async function purchaseOwed(purchaseId: string) {
  const p = (await db.select({ total: purchases.total, paid: purchases.paidAmount, status: purchases.status, credited: creditedSql }).from(purchases).where(eq(purchases.id, purchaseId))).at(0);
  if (!p || p.status === "cancelled") return 0;
  return round2(Math.max(0, p.total - Number(p.credited) - p.paid));
}

