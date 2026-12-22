import "server-only";
import { db } from "@/db/client";
import { payments, bills, visits, patients, visitTests, paymentModes, referringDoctors } from "@/db/schema";
import { and, desc, eq, gte, lte, sql, ne, like, or, isNull, inArray, type SQL } from "drizzle-orm";
import { round2 } from "@/lib/billing-engine";
import { labYmd, labDayBounds, parseLabYmd } from "@/lib/datetime";

/**
 * Resolve "from"/"to" (YYYY-MM-DD) into the exact instants that day begins and
 * ends AT THE LAB.
 *
 * Previously this did `new Date(from)` + `setHours(0,0,0,0)`, which resolved
 * against the *server's* clock (UTC), so an End-of-Day for the 17th actually
 * covered 05:45 on the 17th → 05:44 on the 18th, Nepal time. Cash counted at
 * the counter would not match the report.
 */
function dayRange(from?: string, to?: string) {
  const today = labYmd(new Date());
  const f = (from && parseLabYmd(from)) || today;
  const t = (to && parseLabYmd(to)) || f;
  const { start } = labDayBounds(f.y, f.m, f.d);
  const { end } = labDayBounds(t.y, t.m, t.d);
  return { s: Math.floor(start.getTime() / 1000), e: Math.floor(end.getTime() / 1000), start, end };
}

/**
 * The "Referred by" filter: a doctor's id, "walkin" for visits with no doctor
 * from the list (self / walk-in, or a typed name), or nothing for all.
 */
export function referrerCond(doctor?: string): SQL | undefined {
  if (!doctor || doctor === "all") return undefined;
  if (doctor === "walkin") return isNull(visits.referringDoctorId);
  return eq(visits.referringDoctorId, doctor);
}

/** Transactions (payments) within a date range, with optional filters. */
export async function listTransactions(labId: string, opts: { from?: string; to?: string; mode?: string; q?: string; doctor?: string } = {}) {
  const { s, e } = dayRange(opts.from, opts.to);
  const term = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  // Cancelled bills (and cancelled visits, whose bill is marked cancelled too)
  // must never be counted as sales/collection on the report.
  const conds = [eq(payments.labId, labId), ne(bills.status, "cancelled"), sql`${payments.paidAt} >= ${s}`, sql`${payments.paidAt} <= ${e}`];
  if (opts.mode && opts.mode !== "all") conds.push(eq(payments.mode, opts.mode));
  if (term) conds.push(or(like(payments.code, term), like(bills.code, term), like(visits.code, term), like(patients.fullName, term))!);
  const ref = referrerCond(opts.doctor);
  if (ref) conds.push(ref);

  const rows = await db
    .select({
      id: payments.id,
      code: payments.code,
      paidAt: payments.paidAt,
      amount: payments.amount,
      mode: payments.mode,
      kind: payments.kind,
      reference: payments.reference,
      receivedByName: payments.receivedByName,
      billCode: bills.code,
      billCreatedAt: bills.createdAt,
      visitId: bills.visitId,
      visitCode: visits.code,
      patientName: patients.fullName,
      // Who referred the patient for this visit — the visit's referral wins,
      // falling back to the patient's default referrer. Used to track walk-ins
      // vs. doctor-referred patients on finance reports.
      visitReferredBy: visits.referredBy,
      patientReferredBy: patients.referredBy,
    })
    .from(payments)
    .innerJoin(bills, eq(payments.billId, bills.id))
    .innerJoin(patients, eq(payments.patientId, patients.id))
    .innerJoin(visits, eq(bills.visitId, visits.id))
    .where(and(...conds))
    .orderBy(desc(payments.paidAt))
    .limit(1000);

  const shaped = rows.map(({ visitReferredBy, patientReferredBy, ...r }) => ({
    ...r,
    referredBy: visitReferredBy ?? patientReferredBy ?? null,
  }));
  const total = shaped.reduce((sum, r) => sum + (r.kind === "refund" ? -r.amount : r.amount), 0);

  // Split collections into (a) money against bills raised within this same
  // range — the day's own sales & due settlements — and (b) dues settled today
  // against bills raised on an EARLIER day. A payment belongs to the "previous
  // days" bucket when its bill was created before the range starts.
  const sumNet = (list: typeof shaped) => list.reduce((acc, r) => acc + (r.kind === "refund" ? -r.amount : r.amount), 0);
  const isSameDayBill = (r: (typeof shaped)[number]) => {
    const created = Math.floor((r.billCreatedAt?.getTime() ?? 0) / 1000);
    return created >= s;
  };
  const dayRows = shaped.filter(isSameDayBill);
  const dueRows = shaped.filter((r) => !isSameDayBill(r));

  return {
    rows: shaped,
    total,
    dayRows,
    dayTotal: sumNet(dayRows),
    dueRows,
    dueTotal: sumNet(dueRows),
  };
}

/**
 * Sales raised within a date range — one row per bill, keyed on the BILL date,
 * independent of whether/when it was collected.
 *
 * This is the accrual view: a visit billed today is a sale today, even if the
 * money arrives tomorrow (or never). A bill billed today but paid tomorrow would
 * be invisible on a payment-driven list — which is why the day's sales must come
 * from here. Cancelled bills are excluded.
 *
 * `collected` is what was received against the bill WITHIN this period — the
 * day's own takings, so cash reconciliation for that day never moves.
 * `settledLater` is what came in against the same bill AFTER the period (a due
 * cleared on a later day), and `due` is what is STILL outstanding today
 * (`bills.dueAmount`, kept current by `recomputeBill`). So re-exporting the day
 * a bill was raised shows no due once the patient has settled it, while the
 * money itself still belongs to the day it was actually collected — it appears
 * in that later day's "previous days' dues" table, never double-counted here.
 *
 * Barring refunds, Collected + Settled later + Due = Net sales for every row.
 */
export async function getSalesInRange(labId: string, from?: string, to?: string, doctor?: string) {
  const { s, e, start, end } = dayRange(from, to);
  // Money received against a bill (refunds subtracted). Looked up per bill: as a
  // grouped join it read the whole payments table. `collected` is what came in
  // during this period and `settledLater` what came in after it closed. A bill
  // raised in the range has no payments before it, so together they are
  // everything ever collected on it.
  const paid = (when: ReturnType<typeof sql>) =>
    sql<number>`coalesce((select sum(case when p.kind = 'refund' then -p.amount else p.amount end) from payments p where p.bill_id = ${bills.id} and ${when}), 0)`;

  const rows = await db
    .select({
      billCode: bills.code,
      visitCode: visits.code,
      createdAt: bills.createdAt,
      patientName: patients.fullName,
      visitReferredBy: visits.referredBy,
      patientReferredBy: patients.referredBy,
      subtotal: bills.subtotal,
      discount: bills.discountAmount,
      tax: bills.taxAmount,
      grandTotal: bills.grandTotal,
      collected: paid(sql`p.paid_at >= ${s} and p.paid_at <= ${e}`),
      settledLater: paid(sql`p.paid_at > ${e}`),
      // Live outstanding — not "grand total minus what this period collected",
      // so a due cleared on a later day reads as settled here too.
      dueNow: bills.dueAmount,
    })
    .from(bills)
    .innerJoin(visits, eq(bills.visitId, visits.id))
    .innerJoin(patients, eq(bills.patientId, patients.id))
    .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, start), lte(bills.createdAt, end), referrerCond(doctor)))
    .orderBy(desc(bills.createdAt))
    .limit(2000);

  const shaped = rows.map(({ visitReferredBy, patientReferredBy, collected, settledLater, dueNow, ...r }) => ({
    ...r,
    referredBy: visitReferredBy ?? patientReferredBy ?? null,
    collected: Number(collected),
    settledLater: Number(settledLater),
    due: Math.max(0, Number(dueNow ?? 0)),
  }));
  const totals = shaped.reduce(
    (t, r) => ({
      gross: t.gross + r.subtotal,
      discount: t.discount + r.discount,
      tax: t.tax + r.tax,
      net: t.net + r.grandTotal,
      collected: t.collected + r.collected,
      settledLater: t.settledLater + r.settledLater,
      due: t.due + r.due,
    }),
    { gross: 0, discount: 0, tax: 0, net: 0, collected: 0, settledLater: 0, due: 0 },
  );
  return { rows: shaped, totals };
}

/** End-of-day / range financial summary. */
export async function getEodSummary(labId: string, from?: string, to?: string) {
  const { s, e, start, end } = dayRange(from, to);

  const [collectAgg, byMode, byUser, billAgg, discountAgg] = await Promise.all([
    // Payments on cancelled bills are never counted as collection — a cancelled
    // visit is off the books, same as it's excluded from the transactions table.
    db
      .select({
        collected: sql<number>`coalesce(sum(case when ${payments.kind} != 'refund' then ${payments.amount} else 0 end),0)`,
        refunded: sql<number>`coalesce(sum(case when ${payments.kind} = 'refund' then ${payments.amount} else 0 end),0)`,
        dueCollected: sql<number>`coalesce(sum(case when ${payments.kind} = 'due_collection' then ${payments.amount} else 0 end),0)`,
      })
      .from(payments)
      .innerJoin(bills, eq(payments.billId, bills.id))
      .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), sql`${payments.paidAt} >= ${s}`, sql`${payments.paidAt} <= ${e}`)),
    db
      .select({ mode: payments.mode, total: sql<number>`coalesce(sum(${payments.amount}),0)` })
      .from(payments)
      .innerJoin(bills, eq(payments.billId, bills.id))
      .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), ne(payments.kind, "refund"), sql`${payments.paidAt} >= ${s}`, sql`${payments.paidAt} <= ${e}`))
      .groupBy(payments.mode)
      .orderBy(desc(sql`sum(${payments.amount})`)),
    db
      .select({ user: payments.receivedByName, total: sql<number>`coalesce(sum(${payments.amount}),0)`, count: sql<number>`count(*)` })
      .from(payments)
      .innerJoin(bills, eq(payments.billId, bills.id))
      .where(and(eq(payments.labId, labId), ne(bills.status, "cancelled"), ne(payments.kind, "refund"), sql`${payments.paidAt} >= ${s}`, sql`${payments.paidAt} <= ${e}`))
      .groupBy(payments.receivedByName)
      .orderBy(desc(sql`sum(${payments.amount})`)),
    db
      .select({
        billed: sql<number>`coalesce(sum(${bills.grandTotal}),0)`,
        dueGenerated: sql<number>`coalesce(sum(${bills.dueAmount}),0)`,
        count: sql<number>`count(*)`,
      })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, start), lte(bills.createdAt, end))),
    db
      .select({ discount: sql<number>`coalesce(sum(${bills.discountAmount}),0)`, cancelled: sql<number>`count(*)` })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, start), lte(bills.createdAt, end))),
  ]);

  const cancelledAgg = await db
    .select({ count: sql<number>`count(*)`, amount: sql<number>`coalesce(sum(${bills.grandTotal}),0)` })
    .from(bills)
    .where(and(eq(bills.labId, labId), eq(bills.status, "cancelled"), gte(bills.createdAt, start), lte(bills.createdAt, end)));

  // Cash went to the drawer; every other mode (Fonepay / QR, transfers) to the bank.
  const modeCats = await db.select({ name: paymentModes.name, category: paymentModes.category }).from(paymentModes).where(eq(paymentModes.labId, labId));
  const isCash = (mode: string) => {
    const m = modeCats.find((c) => c.name === mode);
    return m ? m.category === "cash" : /cash/i.test(mode);
  };
  const cash = byMode.filter((m) => isCash(m.mode)).reduce((s2, m) => s2 + Number(m.total), 0);
  const bank = byMode.filter((m) => !isCash(m.mode)).reduce((s2, m) => s2 + Number(m.total), 0);

  return {
    range: { start, end },
    billed: Number(billAgg[0]?.billed ?? 0),
    billCount: Number(billAgg[0]?.count ?? 0),
    collected: Number(collectAgg[0]?.collected ?? 0),
    refunded: Number(collectAgg[0]?.refunded ?? 0),
    dueCollected: Number(collectAgg[0]?.dueCollected ?? 0),
    dueGenerated: Number(billAgg[0]?.dueGenerated ?? 0),
    discount: Number(discountAgg[0]?.discount ?? 0),
    cancelledCount: Number(cancelledAgg[0]?.count ?? 0),
    cancelledAmount: Number(cancelledAgg[0]?.amount ?? 0),
    cash: Number(cash),
    bank: Number(bank),
    net: Number(collectAgg[0]?.collected ?? 0) - Number(collectAgg[0]?.refunded ?? 0),
    byMode: byMode.map((m) => ({ mode: m.mode, total: Number(m.total) })),
    byUser: byUser.map((u) => ({ user: u.user ?? "—", total: Number(u.total), count: Number(u.count) })),
  };
}

/**
 * Test-wise revenue & frequency for a range.
 *
 * Tests ordered as part of a profile/panel (CBC, Lipid Profile…) are rolled up
 * under the group so the report shows the profile's overall performance instead
 * of every member analyte on its own row. Standalone tests stay as individual
 * rows. "Times" counts distinct visits the item was performed in.
 */
export async function getTestRevenue(labId: string, from?: string, to?: string) {
  const { start, end } = dayRange(from, to);
  // Group by the profile when present, otherwise by the test itself.
  const keyExpr = sql`coalesce(${visitTests.groupId}, ${visitTests.testId})`;
  const rows = await db
    .select({
      kind: sql<string>`case when ${visitTests.groupId} is not null then 'group' else 'test' end`,
      name: sql<string>`coalesce(${visitTests.groupName}, ${visitTests.testName})`,
      count: sql<number>`count(distinct ${visitTests.visitId})`,
      revenue: sql<number>`coalesce(sum(${visitTests.price}),0)`,
    })
    .from(visitTests)
    .innerJoin(visits, eq(visitTests.visitId, visits.id))
    .where(and(eq(visits.labId, labId), ne(visitTests.status, "cancelled"), gte(visits.visitDate, start), lte(visits.visitDate, end)))
    .groupBy(keyExpr)
    .orderBy(desc(sql`sum(${visitTests.price})`))
    .limit(100);
  return rows.map((r) => ({
    name: r.name,
    kind: r.kind === "group" ? ("group" as const) : ("test" as const),
    count: Number(r.count),
    revenue: Number(r.revenue),
  }));
}

export async function getOutstandingDuesTotal(labId: string) {
  const r = await db
    .select({ total: sql<number>`coalesce(sum(${bills.dueAmount}),0)`, count: sql<number>`count(*)` })
    .from(bills)
    .where(and(eq(bills.labId, labId), eq(bills.status, "active"), sql`${bills.dueAmount} > 0`));
  return { total: Number(r[0]?.total ?? 0), count: Number(r[0]?.count ?? 0) };
}

/**
 * Visits performed in a range, with their tests and bill: what the lab did,
 * for whom, and who referred them. Cancelled visits are left out.
 */
export async function getVisitsPerformed(labId: string, opts: { from?: string; to?: string; doctor?: string; q?: string } = {}) {
  const { start, end } = dayRange(opts.from, opts.to);
  const term = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const conds = [eq(visits.labId, labId), ne(visits.status, "cancelled"), gte(visits.visitDate, start), lte(visits.visitDate, end)];
  const ref = referrerCond(opts.doctor);
  if (ref) conds.push(ref);
  if (term) conds.push(or(like(visits.code, term), like(patients.fullName, term), like(bills.code, term))!);
  const rows = await db
    .select({
      visitId: visits.id,
      visitCode: visits.code,
      visitDate: visits.visitDate,
      patientName: patients.fullName,
      referredBy: visits.referredBy,
      doctorName: referringDoctors.name,
      billCode: bills.code,
      subtotal: bills.subtotal,
      discount: bills.discountAmount,
      grandTotal: bills.grandTotal,
      due: bills.dueAmount,
      commissionPercent: bills.commissionPercent,
      commissionPaid: sql<number>`${bills.commissionPayoutId} is not null`,
    })
    .from(visits)
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .leftJoin(bills, eq(bills.visitId, visits.id))
    .leftJoin(referringDoctors, eq(visits.referringDoctorId, referringDoctors.id))
    .where(and(...conds))
    .orderBy(desc(visits.visitDate))
    .limit(1000);
  const ids = rows.map((r) => r.visitId);
  const tests = ids.length
    ? await db
        .select({ visitId: visitTests.visitId, name: sql<string>`coalesce(${visitTests.groupName}, ${visitTests.testName})` })
        .from(visitTests)
        .where(and(inArray(visitTests.visitId, ids), ne(visitTests.status, "cancelled")))
    : [];
  const byVisit = new Map<string, string[]>();
  for (const t of tests) {
    const list = byVisit.get(t.visitId) ?? [];
    if (!list.includes(t.name)) list.push(t.name);
    byVisit.set(t.visitId, list);
  }
  const shaped = rows.map((r) => {
    const net = round2((r.subtotal ?? 0) - (r.discount ?? 0));
    return {
      ...r,
      referrer: r.doctorName ?? (r.referredBy?.trim() || "Self / walk-in"),
      tests: byVisit.get(r.visitId) ?? [],
      net,
      commission: round2((net * (r.commissionPercent ?? 0)) / 100),
      commissionPaid: Boolean(Number(r.commissionPaid)),
    };
  });
  return {
    rows: shaped,
    totals: {
      visits: shaped.length,
      tests: shaped.reduce((s, r) => s + r.tests.length, 0),
      net: round2(shaped.reduce((s, r) => s + r.net, 0)),
      due: round2(shaped.reduce((s, r) => s + (r.due ?? 0), 0)),
      commission: round2(shaped.reduce((s, r) => s + r.commission, 0)),
    },
  };
}

/** Business by referrer for a range: visits, net billed and commission earned. */
export async function getReferrerSummary(labId: string, from?: string, to?: string) {
  const { start, end } = dayRange(from, to);
  const rows = await db
    .select({
      doctorId: visits.referringDoctorId,
      name: sql<string>`coalesce(${referringDoctors.name}, nullif(trim(${visits.referredBy}), ''), 'Self / walk-in')`,
      visits: sql<number>`count(*)`,
      net: sql<number>`coalesce(sum(${bills.subtotal} - ${bills.discountAmount}), 0)`,
      commission: sql<number>`coalesce(sum(round((${bills.subtotal} - ${bills.discountAmount}) * ${bills.commissionPercent} / 100.0, 2)), 0)`,
    })
    .from(bills)
    .innerJoin(visits, eq(bills.visitId, visits.id))
    .leftJoin(referringDoctors, eq(visits.referringDoctorId, referringDoctors.id))
    .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, start), lte(bills.createdAt, end)))
    .groupBy(sql`coalesce(${referringDoctors.name}, nullif(trim(${visits.referredBy}), ''), 'Self / walk-in')`)
    .orderBy(desc(sql`sum(${bills.subtotal} - ${bills.discountAmount})`))
    .limit(100);
  return rows.map((r) => ({ doctorId: r.doctorId, name: r.name, visits: Number(r.visits), net: round2(Number(r.net)), commission: round2(Number(r.commission)) }));
}

/** The "Referred by" filter as words, for report headers. Null when not filtered. */
export async function referrerFilterLabel(labId: string, doctor?: string | null) {
  if (!doctor || doctor === "all") return null;
  if (doctor === "walkin") return "Self / walk-in";
  const d = (await db.select({ name: referringDoctors.name }).from(referringDoctors).where(and(eq(referringDoctors.id, doctor), eq(referringDoctors.labId, labId)))).at(0);
  return d?.name ?? null;
}
