import "server-only";
import { sql, and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { cashBook, paymentModes, payments, purchases, supplierPayments, type MoneyAccount, type CashBookType } from "@/db/schema";
import { newId } from "@/db/schema/_shared";
import { nextCode } from "@/lib/numbering";
import { round2 } from "@/lib/billing-engine";

/**
 * Accounting rules, in one place.
 *
 * Money sits in two accounts: Cash (the drawer) and Bank (Fonepay / QR and
 * transfers land there). A payment mode of category "cash" feeds Cash; every
 * other category feeds Bank. Each movement is one `cash_book` row with a signed
 * amount, so an account's balance is the sum of its active rows.
 */

export const ACCOUNT_LABEL: Record<MoneyAccount, string> = { cash: "Cash", bank: "Bank" };

export function accountOfCategory(category: string | null | undefined): MoneyAccount {
  return category === "cash" ? "cash" : "bank";
}

/** Which account a payment lands in. A payment with no mode row (old or client payments) goes by its mode name. */
export async function accountOfMode(modeId: string | null | undefined, modeName?: string | null): Promise<MoneyAccount> {
  if (modeId) {
    const m = (await db.select({ category: paymentModes.category }).from(paymentModes).where(eq(paymentModes.id, modeId))).at(0);
    if (m) return accountOfCategory(m.category);
  }
  return /cash/i.test(modeName ?? "Cash") ? "cash" : "bank";
}

type Actor = { id: string; name: string; labId: string };

export type CashRow = {
  account: MoneyAccount;
  type: CashBookType;
  /** Signed: positive in, negative out. */
  amount: number;
  at?: Date;
  category?: string | null;
  party?: string | null;
  note?: string | null;
  refType?: string | null;
  refId?: string | null;
  refCode?: string | null;
  transferId?: string | null;
};

export function cashRowValues(user: Actor, r: CashRow) {
  return {
    labId: user.labId,
    account: r.account,
    type: r.type,
    amount: round2(r.amount),
    at: r.at ?? new Date(),
    category: r.category ?? null,
    party: r.party ?? null,
    note: r.note ?? null,
    refType: r.refType ?? null,
    refId: r.refId ?? null,
    refCode: r.refCode ?? null,
    transferId: r.transferId ?? null,
    actorName: user.name,
    createdBy: user.id,
  };
}

/** Write movements to the cash book. Zero amounts are skipped. */
export async function postCash(user: Actor, rows: CashRow[]) {
  const vals = rows.filter((r) => round2(r.amount) !== 0).map((r) => cashRowValues(user, r));
  if (vals.length > 0) await db.insert(cashBook).values(vals);
}

/** Record a patient payment (or due collection) in Cash or Bank. */
export async function postPatientPayment(
  user: Actor,
  p: { id: string; code: string; amount: number; modeId: string | null; mode: string; patientName: string; billCode: string; at?: Date },
) {
  const account = await accountOfMode(p.modeId, p.mode);
  await postCash(user, [{ account, type: "patient_payment", amount: p.amount, at: p.at, party: p.patientName, note: `Bill ${p.billCode} · ${p.mode}`, refType: "payment", refId: p.id, refCode: p.code }]);
}

/**
 * Money returned when a self-pay bill is cancelled: whatever was received on it,
 * taken back out of the account each payment went into, dated now.
 */
export async function postBillRefund(user: Actor, bill: { id: string; code: string }, patientName: string) {
  const rows = await db
    .select({ amount: payments.amount, kind: payments.kind, modeId: payments.modeId, mode: payments.mode, category: paymentModes.category })
    .from(payments)
    .leftJoin(paymentModes, eq(payments.modeId, paymentModes.id))
    .where(eq(payments.billId, bill.id));
  const net: Record<MoneyAccount, number> = { cash: 0, bank: 0 };
  for (const r of rows) {
    const acc = r.category ? accountOfCategory(r.category) : /cash/i.test(r.mode) ? "cash" : "bank";
    net[acc] += r.kind === "refund" ? -r.amount : r.amount;
  }
  await postCash(
    user,
    (Object.keys(net) as MoneyAccount[])
      .filter((a) => round2(net[a]) > 0)
      .map((a) => ({ account: a, type: "refund" as const, amount: -net[a], party: patientName, note: `Bill ${bill.code} cancelled, money returned`, refType: "bill", refId: bill.id, refCode: bill.code })),
  );
}

/** Void the cash book rows behind a record (a cancelled payout or supplier payment). */
export async function voidCashFor(user: Actor, refIds: string[], reason: string) {
  if (refIds.length === 0) return;
  await db
    .update(cashBook)
    .set({ status: "void", voidReason: reason, voidedAt: new Date(), voidedByName: user.name, updatedBy: user.id })
    .where(and(eq(cashBook.labId, user.labId), inArray(cashBook.refId, refIds), eq(cashBook.status, "active")));
}

/** Current balance of each account. */
export async function getBalances(labId: string): Promise<Record<MoneyAccount, number>> {
  const rows = await db
    .select({ account: cashBook.account, total: sql<number>`coalesce(sum(${cashBook.amount}), 0)` })
    .from(cashBook)
    .where(and(eq(cashBook.labId, labId), eq(cashBook.status, "active")))
    .groupBy(cashBook.account);
  const out: Record<MoneyAccount, number> = { cash: 0, bank: 0 };
  for (const r of rows) out[r.account] = round2(Number(r.total));
  return out;
}

/** A bill's commission, worked out from what it charges now: (subtotal − discount) × % ÷ 100. */
export const commissionOf = (b: { subtotal: number; discountAmount: number; commissionPercent: number }) =>
  round2(((b.subtotal - b.discountAmount) * b.commissionPercent) / 100);

/** Same rule in SQL, for a bills row aliased as `b` or the bills table itself. */
export const commissionSql = (alias = "bills") =>
  sql.raw(`round((${alias}.subtotal - ${alias}.discount_amount) * ${alias}.commission_percent / 100.0, 2)`);

/**
 * Write one supplier payment: a row per purchase bill it settles (sharing one
 * SP- code), the bills' paid amounts, and the money out of Cash or Bank.
 * The caller has checked the amounts against what is owed.
 */
export async function writeSupplierPayment(
  user: Actor,
  supplier: { id: string; name: string },
  parts: { id: string; billNo: string; amount: number }[],
  o: { account: MoneyAccount; reference?: string | null; note?: string | null; at?: Date },
) {
  const code = await nextCode(user.labId, "supplier_payment");
  const at = o.at ?? new Date();
  const total = round2(parts.reduce((s, x) => s + x.amount, 0));
  await db.batch([
    db.insert(supplierPayments).values(parts.map((x) => ({ id: newId(), labId: user.labId, code, supplierId: supplier.id, purchaseId: x.id, amount: x.amount, account: o.account, reference: o.reference || null, note: o.note || null, paidAt: at, paidByName: user.name, createdBy: user.id }))),
    ...parts.map((x) => db.update(purchases).set({ paidAmount: sql`round(${purchases.paidAmount} + ${x.amount}, 2)` }).where(eq(purchases.id, x.id))),
    db.insert(cashBook).values(cashRowValues(user, { account: o.account, type: "supplier_payment", amount: -total, at, party: supplier.name, note: `Bill ${parts.map((x) => x.billNo).join(", ")}${o.reference ? ` · Ref ${o.reference}` : ""}`, refType: "supplier_payment", refId: code, refCode: code })),
  ]);
  return code;
}
