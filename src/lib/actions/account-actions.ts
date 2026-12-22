"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { newId } from "@/db/schema/_shared";
import { bills, cashBook, doctorPayoutItems, doctorPayouts, patients, purchases, referringDoctors, supplierPayments, suppliers, visits } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { nextCode } from "@/lib/numbering";
import { round2 } from "@/lib/billing-engine";
import { ACCOUNT_LABEL, cashRowValues, commissionOf, getBalances, postCash, voidCashFor, writeSupplierPayment } from "@/lib/accounts";
import { labDayBounds, labYmd, parseLabYmd } from "@/lib/datetime";
import { labRange, purchaseOwed } from "@/lib/queries/accounts";

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Please check the form.";
const account = z.enum(["cash", "bank"], { message: "Choose Cash or Bank" });
const money = (message: string) => z.coerce.number({ message }).positive(message).max(100_000_000, message);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date").optional().nullable();
const text = (max: number) => z.string().trim().max(max).optional().nullable();

const refresh = () => {
  revalidatePath("/accounts", "layout");
  revalidatePath("/financial-reports");
};

/**
 * The moment a movement is dated. Today means now; an earlier day means midday
 * on that day at the lab, so it falls inside that day whatever the time zone.
 */
function entryTime(ymd?: string | null): Date | null {
  if (!ymd) return new Date();
  const p = parseLabYmd(ymd);
  if (!p) return null;
  const today = labYmd(new Date());
  if (p.y === today.y && p.m === today.m && p.d === today.d) return new Date();
  const at = new Date(labDayBounds(p.y, p.m, p.d).start.getTime() + 12 * 3600 * 1000);
  return at.getTime() > Date.now() ? null : at;
}

function startOfDay(ymd?: string | null): Date | null {
  const p = ymd ? parseLabYmd(ymd) : labYmd(new Date());
  if (!p) return null;
  const at = labDayBounds(p.y, p.m, p.d).start;
  return at.getTime() > Date.now() ? null : at;
}

// ── Cash & Bank entries ────────────────────────────────────────────────────

const entrySchema = z.object({
  kind: z.enum(["expense", "income", "opening"]),
  account,
  amount: money("Enter the amount"),
  category: text(60),
  note: text(200),
  date: day,
});

/** An expense paid, other money received, or an account's starting balance. */
export async function recordCashEntry(input: z.input<typeof entrySchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const p = entrySchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    // An opening balance is what the account held when that day began, before
    // anything the system recorded on it, so it is dated at the start of the day.
    const at = d.kind === "opening" ? startOfDay(d.date) : entryTime(d.date);
    if (!at) return fail("The date can't be in the future.");
    if (d.kind === "expense" && !d.category) return fail("Choose what the expense was for.");
    if (d.kind === "opening") {
      const has = (await db.select({ id: cashBook.id }).from(cashBook).where(and(eq(cashBook.labId, user.labId), eq(cashBook.account, d.account), eq(cashBook.type, "opening"), eq(cashBook.status, "active")))).at(0);
      if (has) return fail(`${ACCOUNT_LABEL[d.account]} already has an opening balance. Use “Count / check balance” to correct it.`);
    }
    const signed = d.kind === "expense" ? -d.amount : d.amount;
    if (d.kind === "expense") {
      const bal = (await getBalances(user.labId))[d.account];
      if (round2(bal - d.amount) < 0) return fail(`${ACCOUNT_LABEL[d.account]} has only ${bal.toLocaleString("en-IN")}. Set its opening balance or record the money coming in first, or pay from the other account.`);
    }
    await postCash(user, [{ account: d.account, type: d.kind, amount: signed, at, category: d.kind === "opening" ? null : d.category || (d.kind === "income" ? "Other income" : null), note: d.note }]);
    const label = d.kind === "expense" ? `Expense ${d.category}` : d.kind === "income" ? `Income ${d.category ?? ""}`.trim() : "Opening balance";
    await audit(user, `cashbook.${d.kind}`, { entity: "cash_book", summary: `${label}: ${d.amount} (${ACCOUNT_LABEL[d.account]})` });
    refresh();
    return ok(undefined, d.kind === "expense" ? "Expense recorded" : d.kind === "income" ? "Income recorded" : "Opening balance set");
  });
}

const transferSchema = z.object({ from: account, amount: money("Enter the amount"), note: text(200), date: day });

/** Cash deposited to the bank, or money withdrawn from the bank into the drawer. */
export async function recordTransfer(input: z.input<typeof transferSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const p = transferSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const at = entryTime(d.date);
    if (!at) return fail("The date can't be in the future.");
    const to = d.from === "cash" ? "bank" : "cash";
    const bal = (await getBalances(user.labId))[d.from];
    if (round2(bal - d.amount) < 0) return fail(`${ACCOUNT_LABEL[d.from]} has only ${bal.toLocaleString("en-IN")}.`);
    const transferId = newId();
    const note = d.note || (d.from === "cash" ? "Cash deposited in bank" : "Withdrawn from bank");
    await postCash(user, [
      { account: d.from, type: "transfer", amount: -d.amount, at, note, transferId, refId: transferId },
      { account: to, type: "transfer", amount: d.amount, at, note, transferId, refId: transferId },
    ]);
    await audit(user, "cashbook.transfer", { entity: "cash_book", entityId: transferId, summary: `${note}: ${d.amount}` });
    refresh();
    return ok(undefined, d.from === "cash" ? "Deposit recorded" : "Withdrawal recorded");
  });
}

const countSchema = z.object({ account, counted: z.coerce.number({ message: "Enter the amount counted" }).min(0, "Enter the amount counted"), reason: text(200) });

/**
 * Compare the system with the drawer (or the bank statement). A difference is
 * recorded as an adjustment, with the reason, so the system matches again.
 */
export async function countBalance(input: z.input<typeof countSchema>): Promise<ActionResult<{ diff: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const p = countSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const bal = (await getBalances(user.labId))[d.account];
    const diff = round2(d.counted - bal);
    if (diff === 0) {
      await audit(user, "cashbook.count", { entity: "cash_book", summary: `${ACCOUNT_LABEL[d.account]} counted ${d.counted}: matches` });
      return ok({ diff }, `${ACCOUNT_LABEL[d.account]} matches the system.`);
    }
    if (!d.reason || d.reason.length < 3) return fail("Write why the amount is different.");
    await postCash(user, [{ account: d.account, type: "adjustment", amount: diff, note: `Counted ${d.counted.toLocaleString("en-IN")}, system had ${bal.toLocaleString("en-IN")}. ${d.reason}` }]);
    await audit(user, "cashbook.adjust", { entity: "cash_book", summary: `${ACCOUNT_LABEL[d.account]} adjusted by ${diff}: ${d.reason}` });
    refresh();
    return ok({ diff }, `${ACCOUNT_LABEL[d.account]} adjusted by ${diff > 0 ? "+" : ""}${diff.toLocaleString("en-IN")}`);
  });
}

/** Take back a wrongly entered expense, income, opening balance, adjustment or transfer. */
export async function voidCashEntry(input: { id: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) return fail("Write why this entry is being taken back.");
    const row = (await db.select().from(cashBook).where(and(eq(cashBook.id, input.id), eq(cashBook.labId, user.labId)))).at(0);
    if (!row) return fail("Entry not found.");
    if (row.status === "void") return fail("This entry was already taken back.");
    if (!["expense", "income", "opening", "adjustment", "transfer"].includes(row.type)) {
      return fail("This entry comes from a bill, payout or supplier payment. Cancel it there.");
    }
    const set = { status: "void" as const, voidReason: reason.slice(0, 200), voidedAt: new Date(), voidedByName: user.name, updatedBy: user.id };
    if (row.transferId) await db.update(cashBook).set(set).where(and(eq(cashBook.transferId, row.transferId), eq(cashBook.labId, user.labId)));
    else await db.update(cashBook).set(set).where(eq(cashBook.id, row.id));
    await audit(user, "cashbook.void", { entity: "cash_book", entityId: row.id, summary: `Took back ${row.type} of ${Math.abs(row.amount)}: ${reason}` });
    refresh();
    return ok(undefined, "Entry taken back");
  });
}

// ── Doctor payouts ─────────────────────────────────────────────────────────

const payoutSchema = z.object({
  doctorId: z.string().min(1),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  billIds: z.array(z.string().min(1)).min(1, "Tick at least one bill to pay").max(3000),
  account,
  reference: text(120),
  note: text(200),
});

/**
 * Pay a doctor's commission on the ticked bills. Each bill can be settled by
 * one payout only: the bills are claimed first with a guarded update, and if
 * any was taken meanwhile the claim is undone and nothing is paid.
 */
export async function payDoctor(input: z.input<typeof payoutSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const p = payoutSchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const doctor = (await db.select().from(referringDoctors).where(and(eq(referringDoctors.id, d.doctorId), eq(referringDoctors.labId, user.labId)))).at(0);
    if (!doctor) return fail("Doctor not found.");
    const { start, end } = labRange(d.from, d.to);
    const ids = [...new Set(d.billIds)];

    const rows = await db
      .select({ b: bills, visitCode: visits.code, patientName: patients.fullName })
      .from(bills)
      .innerJoin(visits, eq(bills.visitId, visits.id))
      .innerJoin(patients, eq(bills.patientId, patients.id))
      .where(and(eq(bills.labId, user.labId), inArray(bills.id, ids)));
    if (rows.length !== ids.length) return fail("Some of these bills were not found. Reload the page.");
    for (const r of rows) {
      if (r.b.doctorId !== doctor.id) return fail(`Bill ${r.b.code} was not referred by ${doctor.name}.`);
      if (r.b.status !== "active") return fail(`Bill ${r.b.code} is cancelled.`);
      if (r.b.commissionPayoutId) return fail(`Commission on bill ${r.b.code} is already paid.`);
      if (r.b.dueAmount > 0) return fail(`Bill ${r.b.code} still has a due. Its commission is paid once the patient has paid.`);
      if (r.b.createdAt > end) return fail(`Bill ${r.b.code} is after the chosen dates.`);
    }
    const items = rows.map((r) => ({ ...r, net: round2(r.b.subtotal - r.b.discountAmount), commission: commissionOf(r.b) }));
    const amount = round2(items.reduce((s, i) => s + i.commission, 0));
    if (amount <= 0) return fail("There is no commission to pay on these bills.");
    const bal = (await getBalances(user.labId))[d.account];
    if (round2(bal - amount) < 0) return fail(`${ACCOUNT_LABEL[d.account]} has only ${bal.toLocaleString("en-IN")}; the payout is ${amount.toLocaleString("en-IN")}.`);

    // Claim the bills for this payout. Only bills still unclaimed are taken.
    const id = newId();
    const claimed = await db
      .update(bills)
      .set({ commissionPayoutId: id })
      .where(and(inArray(bills.id, ids), isNull(bills.commissionPayoutId), eq(bills.status, "active")))
      .returning({ id: bills.id });
    if (claimed.length !== ids.length) {
      await db.update(bills).set({ commissionPayoutId: null }).where(eq(bills.commissionPayoutId, id));
      return fail("Some of these bills were just paid by someone else. Reload the page and check.");
    }

    const code = await nextCode(user.labId, "doctor_payout");
    const paidAt = new Date();
    const firstBill = items.reduce((m, i) => (i.b.createdAt < m ? i.b.createdAt : m), start);
    await db.batch([
      db.insert(doctorPayouts).values({
        id,
        labId: user.labId,
        code,
        doctorId: doctor.id,
        doctorName: doctor.name,
        periodFrom: firstBill < start ? firstBill : start,
        periodTo: end,
        billCount: items.length,
        netBilled: round2(items.reduce((s, i) => s + i.net, 0)),
        amount,
        account: d.account,
        reference: d.reference || null,
        note: d.note || null,
        paidAt,
        paidByName: user.name,
        createdBy: user.id,
      }),
      db.insert(doctorPayoutItems).values(
        items.map((i) => ({ payoutId: id, billId: i.b.id, billCode: i.b.code, visitCode: i.visitCode, patientName: i.patientName, billDate: i.b.createdAt, netAmount: i.net, percent: i.b.commissionPercent, commission: i.commission })),
      ),
      db.insert(cashBook).values(cashRowValues(user, { account: d.account, type: "doctor_payout", amount: -amount, at: paidAt, party: doctor.name, note: `Commission, ${items.length} bill${items.length === 1 ? "" : "s"}${d.reference ? ` · Ref ${d.reference}` : ""}`, refType: "doctor_payout", refId: id, refCode: code })),
    ]);
    await audit(user, "doctor.payout", { entity: "doctor_payout", entityId: id, summary: `Paid ${doctor.name} ${amount} commission (${code}, ${items.length} bills) from ${ACCOUNT_LABEL[d.account]}` });
    refresh();
    return ok({ id }, `${code}: ${amount.toLocaleString("en-IN")} paid to ${doctor.name}`);
  });
}

/** Undo a payout entered by mistake: its bills become unpaid again and the money returns to the account. */
export async function cancelDoctorPayout(input: { id: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) return fail("Write why the payout is being cancelled.");
    const payout = (await db.select().from(doctorPayouts).where(and(eq(doctorPayouts.id, input.id), eq(doctorPayouts.labId, user.labId)))).at(0);
    if (!payout) return fail("Payout not found.");
    if (payout.status === "cancelled") return fail("This payout is already cancelled.");
    await db.batch([
      db.update(doctorPayouts).set({ status: "cancelled", cancelReason: reason.slice(0, 200), updatedBy: user.id }).where(eq(doctorPayouts.id, payout.id)),
      db.update(bills).set({ commissionPayoutId: null }).where(eq(bills.commissionPayoutId, payout.id)),
    ]);
    await voidCashFor(user, [payout.id], `Payout ${payout.code} cancelled: ${reason}`);
    await audit(user, "doctor.payout_cancel", { entity: "doctor_payout", entityId: payout.id, summary: `Cancelled ${payout.code} (${payout.doctorName}, ${payout.amount}): ${reason}` });
    refresh();
    return ok(undefined, `${payout.code} cancelled. Its bills can be paid again.`);
  });
}

// ── Supplier payments ──────────────────────────────────────────────────────

const supplierPaySchema = z.object({
  supplierId: z.string().min(1),
  /** One bill, or none to settle the oldest bills first. */
  purchaseId: z.string().optional().nullable(),
  amount: money("Enter the amount paid"),
  account,
  reference: text(120),
  note: text(200),
  date: day,
});

/**
 * Pay a supplier, from Cash or Bank. Against one purchase bill, or a lump sum
 * spread over the oldest unpaid bills. Paying more than is owed is refused.
 */
export async function paySupplier(input: z.input<typeof supplierPaySchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const p = supplierPaySchema.safeParse(input);
    if (!p.success) return fail(firstError(p.error));
    const d = p.data;
    const at = entryTime(d.date);
    if (!at) return fail("The date can't be in the future.");
    const supplier = (await db.select().from(suppliers).where(and(eq(suppliers.id, d.supplierId), eq(suppliers.labId, user.labId)))).at(0);
    if (!supplier) return fail("Supplier not found.");
    const parts = await allocate(user.labId, supplier.id, round2(d.amount), d.purchaseId ?? null);
    if (typeof parts === "string") return fail(parts);
    const bal = (await getBalances(user.labId))[d.account];
    if (round2(bal - d.amount) < 0) return fail(`${ACCOUNT_LABEL[d.account]} has only ${bal.toLocaleString("en-IN")}.`);

    const code = await writeSupplierPayment(user, supplier, parts, { account: d.account, reference: d.reference, note: d.note, at });
    await audit(user, "supplier.payment", { entity: "supplier", entityId: supplier.id, summary: `Paid ${supplier.name} ${d.amount} (${code}) from ${ACCOUNT_LABEL[d.account]}` });
    refresh();
    revalidatePath("/inventory", "layout");
    return ok(undefined, `${code}: ${d.amount.toLocaleString("en-IN")} paid to ${supplier.name}`);
  });
}

/** Split an amount over a supplier's unpaid bills (the chosen one first, else oldest first). */
async function allocate(labId: string, supplierId: string, amount: number, purchaseId: string | null) {
  const open = await db
    .select({ id: purchases.id, billNo: purchases.billNo })
    .from(purchases)
    .where(and(eq(purchases.labId, labId), eq(purchases.supplierId, supplierId), sql`${purchases.status} != 'cancelled'`))
    .orderBy(asc(purchases.billDate), asc(purchases.createdAt));
  const owed = await Promise.all(open.map(async (o) => ({ ...o, owed: await purchaseOwed(o.id) })));
  let list = owed.filter((o) => o.owed > 0);
  if (purchaseId) {
    const one = list.find((o) => o.id === purchaseId);
    if (!one) return "Nothing is owed on that bill.";
    if (amount > one.owed) return `Only ${one.owed.toLocaleString("en-IN")} is owed on bill ${one.billNo}.`;
    list = [one];
  }
  const total = round2(list.reduce((s, o) => s + o.owed, 0));
  if (total <= 0) return "Nothing is owed to this supplier.";
  if (amount > total) return `Only ${total.toLocaleString("en-IN")} is owed to this supplier.`;
  const parts: { id: string; billNo: string; amount: number }[] = [];
  let left = amount;
  for (const o of list) {
    if (left <= 0) break;
    const take = round2(Math.min(left, o.owed));
    parts.push({ id: o.id, billNo: o.billNo, amount: take });
    left = round2(left - take);
  }
  return parts;
}

/** Undo a supplier payment entered by mistake. */
export async function cancelSupplierPayment(input: { code: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ACCOUNTS_MANAGE);
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) return fail("Write why the payment is being cancelled.");
    const rows = await db.select().from(supplierPayments).where(and(eq(supplierPayments.code, input.code), eq(supplierPayments.labId, user.labId), eq(supplierPayments.status, "active")));
    if (rows.length === 0) return fail("Payment not found, or already cancelled.");
    await db.batch([
      db.update(supplierPayments).set({ status: "cancelled", cancelReason: reason.slice(0, 200), updatedBy: user.id }).where(and(eq(supplierPayments.code, input.code), eq(supplierPayments.labId, user.labId))),
      ...rows.map((r) => db.update(purchases).set({ paidAmount: sql`max(0, round(${purchases.paidAmount} - ${r.amount}, 2))` }).where(eq(purchases.id, r.purchaseId))),
    ]);
    await voidCashFor(user, [input.code], `Payment ${input.code} cancelled: ${reason}`);
    await audit(user, "supplier.payment_cancel", { entity: "supplier", entityId: rows[0].supplierId, summary: `Cancelled ${input.code}: ${reason}` });
    refresh();
    revalidatePath("/inventory", "layout");
    return ok(undefined, `${input.code} cancelled`);
  });
}
