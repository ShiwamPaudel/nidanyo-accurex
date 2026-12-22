import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";
import { idCol, timestamps, actorColumns } from "./_shared";
import { labs } from "./lab";

/** The two places money sits: the cash drawer and the bank account (Fonepay / QR lands there). */
export const MONEY_ACCOUNTS = ["cash", "bank"] as const;
export type MoneyAccount = (typeof MONEY_ACCOUNTS)[number];

export const CASH_BOOK_TYPES = [
  "patient_payment", // money in against a patient bill
  "client_payment", // lump sum from a client account
  "refund", // money returned on a cancelled bill
  "doctor_payout", // referral commission paid
  "supplier_payment", // purchase bill paid
  "expense", // rent, salary, electricity, tea…
  "income", // other money in
  "transfer", // cash deposited to bank, or withdrawn (two rows, same transferId)
  "opening", // starting balance
  "adjustment", // difference found when counting the drawer or checking the bank
] as const;
export type CashBookType = (typeof CASH_BOOK_TYPES)[number];

/**
 * cash_book — every movement of money in or out of Cash or Bank, one row each.
 * `amount` is signed: positive in, negative out. The balance of an account is
 * the sum of its active rows. Rows are never deleted; a mistake is voided with
 * a reason, which takes it out of the balance and leaves it on the record.
 */
export const cashBook = sqliteTable(
  "cash_book",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    account: text("account", { enum: MONEY_ACCOUNTS }).notNull(),
    type: text("type", { enum: CASH_BOOK_TYPES }).notNull(),
    amount: real("amount").notNull(),
    at: integer("at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    /** Expense or income heading (Rent, Salary…). */
    category: text("category"),
    /** Who the money went to or came from, as shown (patient, doctor, supplier, client). */
    party: text("party"),
    note: text("note"),
    /** The record behind it: payment, client_payment, bill, doctor_payout, supplier_payment. */
    refType: text("ref_type"),
    refId: text("ref_id"),
    /** Its code as people see it (R-000012, DP-00003…). */
    refCode: text("ref_code"),
    /** Both rows of a transfer share this. */
    transferId: text("transfer_id"),
    status: text("status", { enum: ["active", "void"] }).notNull().default("active"),
    voidReason: text("void_reason"),
    voidedAt: integer("voided_at", { mode: "timestamp" }),
    voidedByName: text("voided_by_name"),
    actorName: text("actor_name"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({
    accountAtIdx: index("cash_book_account_at_idx").on(t.account, t.at),
    atIdx: index("cash_book_at_idx").on(t.at),
    refIdx: index("cash_book_ref_idx").on(t.refId),
  }),
);

/** doctor_payouts — one settlement of a referring doctor's commission, for a date range. */
export const doctorPayouts = sqliteTable(
  "doctor_payouts",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // DP-00001
    doctorId: text("doctor_id").notNull(),
    doctorName: text("doctor_name").notNull(),
    /** The referral dates this payout covers (bill dates, lab days). */
    periodFrom: integer("period_from", { mode: "timestamp" }).notNull(),
    periodTo: integer("period_to", { mode: "timestamp" }).notNull(),
    billCount: integer("bill_count").notNull().default(0),
    /** Net billed on those bills (after discount). */
    netBilled: real("net_billed").notNull().default(0),
    amount: real("amount").notNull(),
    account: text("account", { enum: MONEY_ACCOUNTS }).notNull(),
    reference: text("reference"),
    note: text("note"),
    paidAt: integer("paid_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    paidByName: text("paid_by_name"),
    status: text("status", { enum: ["active", "cancelled"] }).notNull().default("active"),
    cancelReason: text("cancel_reason"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ doctorPaidIdx: index("doctor_payouts_doctor_paid_idx").on(t.doctorId, t.paidAt) }),
);

/** doctor_payout_items — the bills a payout settled, with the commission as paid. */
export const doctorPayoutItems = sqliteTable(
  "doctor_payout_items",
  {
    id: idCol(),
    payoutId: text("payout_id").notNull().references(() => doctorPayouts.id),
    billId: text("bill_id").notNull(),
    billCode: text("bill_code").notNull(),
    visitCode: text("visit_code"),
    patientName: text("patient_name"),
    billDate: integer("bill_date", { mode: "timestamp" }).notNull(),
    netAmount: real("net_amount").notNull(),
    percent: real("percent").notNull(),
    commission: real("commission").notNull(),
  },
  (t) => ({ payoutIdx: index("doctor_payout_items_payout_idx").on(t.payoutId), billIdx: index("doctor_payout_items_bill_idx").on(t.billId) }),
);

/**
 * supplier_payments — money paid to a supplier against one purchase bill. A
 * lump sum is split over the oldest unpaid bills; every part shares `code`.
 */
export const supplierPayments = sqliteTable(
  "supplier_payments",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    code: text("code").notNull(), // SP-00001
    supplierId: text("supplier_id").notNull(),
    purchaseId: text("purchase_id").notNull(),
    amount: real("amount").notNull(),
    account: text("account", { enum: MONEY_ACCOUNTS }).notNull(),
    reference: text("reference"),
    note: text("note"),
    paidAt: integer("paid_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
    paidByName: text("paid_by_name"),
    status: text("status", { enum: ["active", "cancelled"] }).notNull().default("active"),
    cancelReason: text("cancel_reason"),
    ...timestamps,
    ...actorColumns,
  },
  (t) => ({ supplierIdx: index("supplier_payments_supplier_idx").on(t.supplierId, t.paidAt), purchaseIdx: index("supplier_payments_purchase_idx").on(t.purchaseId), codeIdx: index("supplier_payments_code_idx").on(t.code) }),
);

/**
 * cash_closings — a cashier's day-end handover. Expected cash is what the cash
 * book says this person took in and paid out of the drawer since their last
 * closing; counted is what they handed over. A record only: the drawer
 * balance itself is checked with Count / check balance.
 */
export const cashClosings = sqliteTable(
  "cash_closings",
  {
    id: idCol(),
    labId: text("lab_id").notNull().references(() => labs.id),
    userId: text("user_id").notNull(),
    userName: text("user_name").notNull(),
    fromAt: integer("from_at", { mode: "timestamp" }).notNull(),
    toAt: integer("to_at", { mode: "timestamp" }).notNull(),
    cashIn: real("cash_in").notNull().default(0),
    cashOut: real("cash_out").notNull().default(0),
    expected: real("expected").notNull().default(0),
    counted: real("counted").notNull().default(0),
    difference: real("difference").notNull().default(0),
    bankIn: real("bank_in").notNull().default(0),
    handedTo: text("handed_to"),
    note: text("note"),
    ...timestamps,
  },
  (t) => ({ userIdx: index("cash_closings_user_idx").on(t.labId, t.userId, t.toAt), atIdx: index("cash_closings_at_idx").on(t.labId, t.toAt) }),
);
