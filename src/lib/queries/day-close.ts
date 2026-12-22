import "server-only";
import { and, desc, eq, gt, gte, lte, notInArray } from "drizzle-orm";
import { db } from "@/db/client";
import { cashBook, cashClosings } from "@/db/schema";
import { round2 } from "@/lib/billing-engine";
import { labDayBounds, labYmd } from "@/lib/datetime";
import { labRange } from "@/lib/queries/accounts";

/** Rows that are not money a person took in or paid out over the counter. */
const NOT_HANDLED = ["opening", "adjustment"] as const;

/**
 * What one person has taken in and paid out since they last closed their day
 * (or since the start of today, the first time): the cash that should be in
 * their hands, and what went to the bank (Fonepay / QR).
 */
export async function getOpenShift(labId: string, userId: string, now = new Date()) {
  const last = (
    await db
      .select({ toAt: cashClosings.toAt })
      .from(cashClosings)
      .where(and(eq(cashClosings.labId, labId), eq(cashClosings.userId, userId)))
      .orderBy(desc(cashClosings.toAt))
      .limit(1)
  ).at(0);
  const t = labYmd(now);
  const fromAt = last?.toAt ?? labDayBounds(t.y, t.m, t.d).start;
  const rows = await db
    .select({
      id: cashBook.id,
      account: cashBook.account,
      type: cashBook.type,
      amount: cashBook.amount,
      at: cashBook.at,
      createdAt: cashBook.createdAt,
      party: cashBook.party,
      category: cashBook.category,
      note: cashBook.note,
      refCode: cashBook.refCode,
    })
    .from(cashBook)
    .where(
      and(
        eq(cashBook.labId, labId),
        eq(cashBook.createdBy, userId),
        eq(cashBook.status, "active"),
        last ? gt(cashBook.createdAt, fromAt) : gte(cashBook.createdAt, fromAt),
        lte(cashBook.createdAt, now),
        notInArray(cashBook.type, [...NOT_HANDLED] as never),
      ),
    )
    .orderBy(cashBook.createdAt);
  // Cash: everything in and out of the drawer, transfers to the bank included.
  // Bank: only money received there (Fonepay / QR, bank deposits by patients).
  let cashIn = 0, cashOut = 0, bankIn = 0;
  for (const r of rows) {
    if (r.account === "cash") {
      if (r.amount > 0) cashIn += r.amount;
      else cashOut -= r.amount;
    } else if (r.amount > 0 && r.type !== "transfer") bankIn += r.amount;
  }
  cashIn = round2(cashIn);
  cashOut = round2(cashOut);
  return { fromAt, toAt: now, closedBefore: !!last, rows, cashIn, cashOut, expected: round2(cashIn - cashOut), bankIn: round2(bankIn) };
}

export type OpenShift = Awaited<ReturnType<typeof getOpenShift>>;

/** Closings, newest first: one person's, or everyone's in a date range. */
export async function listClosings(labId: string, opts: { userId?: string; from?: string; to?: string; limit?: number } = {}) {
  const conds = [eq(cashClosings.labId, labId)];
  if (opts.userId) conds.push(eq(cashClosings.userId, opts.userId));
  const range = opts.userId && !opts.from ? null : labRange(opts.from, opts.to);
  if (range) conds.push(gte(cashClosings.toAt, range.start), lte(cashClosings.toAt, range.end));
  const rows = await db
    .select()
    .from(cashClosings)
    .where(and(...conds))
    .orderBy(desc(cashClosings.toAt))
    .limit(opts.limit ?? 500);
  return { rows, range };
}
