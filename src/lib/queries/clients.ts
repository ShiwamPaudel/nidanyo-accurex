import "server-only";
import { db } from "@/db/client";
import { clients, clientInvoices, clientPayments, bills, visits, patients, samples } from "@/db/schema";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { labYmd, labDayBounds } from "@/lib/datetime";

export const CLIENT_TYPE_LABEL: Record<string, string> = {
  hospital: "Hospital",
  clinic: "Clinic",
  collection_centre: "Collection centre",
  corporate: "Corporate",
  insurance: "Insurance",
};

/** Start of the current month in lab time. */
export function monthStart(d = new Date()) {
  const { y, m } = labYmd(d);
  return labDayBounds(y, m, 1).start;
}

export type ClientRow = Awaited<ReturnType<typeof listClients>>["rows"][number];

/** Every client with this month's billing, outstanding credit and sample count. */
export async function listClients(labId: string) {
  const since = monthStart();
  const [rows, monthAgg, dueAgg, sampleAgg] = await Promise.all([
    db.select().from(clients).where(eq(clients.labId, labId)).orderBy(desc(clients.isActive), asc(clients.name)),
    db
      .select({ clientId: bills.clientId, total: sql<number>`coalesce(sum(${bills.grandTotal}),0)`, n: sql<number>`count(*)` })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), gte(bills.createdAt, since), sql`${bills.clientId} is not null`))
      .groupBy(bills.clientId),
    db
      .select({ clientId: bills.clientId, due: sql<number>`coalesce(sum(${bills.dueAmount}),0)` })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), sql`${bills.clientId} is not null`))
      .groupBy(bills.clientId),
    db
      .select({ clientId: visits.clientId, n: sql<number>`count(*)` })
      .from(samples)
      .innerJoin(visits, eq(samples.visitId, visits.id))
      .where(and(eq(samples.labId, labId), gte(samples.createdAt, since), sql`${visits.clientId} is not null`))
      .groupBy(visits.clientId),
  ]);
  const month = new Map(monthAgg.map((r) => [r.clientId, r]));
  const due = new Map(dueAgg.map((r) => [r.clientId, Number(r.due)]));
  const smp = new Map(sampleAgg.map((r) => [r.clientId, Number(r.n)]));

  const out = rows.map((c) => {
    const outstanding = due.get(c.id) ?? 0;
    return {
      ...c,
      monthBilled: Number(month.get(c.id)?.total ?? 0),
      monthVisits: Number(month.get(c.id)?.n ?? 0),
      monthSamples: smp.get(c.id) ?? 0,
      outstanding,
      overLimit: c.creditLimit > 0 && outstanding > c.creditLimit,
    };
  });

  const active = out.filter((c) => c.isActive);
  const byType = active.reduce<Record<string, number>>((acc, c) => ((acc[c.type] = (acc[c.type] ?? 0) + 1), acc), {});

  // Invoices falling due within the next 7 days that still carry a balance.
  const soon = new Date(Date.now() + 7 * 86400_000);
  const invoices = await db
    .select()
    .from(clientInvoices)
    .where(and(eq(clientInvoices.labId, labId), sql`${clientInvoices.dueDate} <= ${Math.floor(soon.getTime() / 1000)}`));
  const invBal = await invoiceBalances(invoices.map((i) => ({ id: i.id, billIds: i.billIds })));
  const dueSoon = invoices.filter((i) => (invBal.get(i.id) ?? 0) > 0);

  return {
    rows: out,
    stats: {
      active: active.length,
      byType,
      monthSamples: out.reduce((s, c) => s + c.monthSamples, 0),
      outstanding: out.reduce((s, c) => s + c.outstanding, 0),
      invoicesDueSoon: dueSoon.length,
      invoicesDueSoonAmount: dueSoon.reduce((s, i) => s + (invBal.get(i.id) ?? 0), 0),
    },
  };
}

/** Remaining balance of each invoice = current dues on the bills it covers. */
export async function invoiceBalances(invs: { id: string; billIds: string[] }[]) {
  const allIds = [...new Set(invs.flatMap((i) => i.billIds))];
  const dueById = new Map<string, number>();
  for (let i = 0; i < allIds.length; i += 400) {
    const chunk = allIds.slice(i, i + 400);
    const rows = await db.select({ id: bills.id, due: bills.dueAmount, status: bills.status }).from(bills).where(inArray(bills.id, chunk));
    for (const r of rows) dueById.set(r.id, r.status === "active" ? r.due : 0);
  }
  return new Map(invs.map((i) => [i.id, i.billIds.reduce((s, b) => s + (dueById.get(b) ?? 0), 0)]));
}

/** One client with its recent bills, invoices and payments. */
export async function getClient(labId: string, id: string) {
  const client = (await db.select().from(clients).where(and(eq(clients.id, id), eq(clients.labId, labId)))).at(0);
  if (!client) return null;
  const since = monthStart();
  const [recentBills, invoices, payments, agg] = await Promise.all([
    db
      .select({
        billId: bills.id,
        billCode: bills.code,
        visitId: visits.id,
        visitCode: visits.code,
        patientName: patients.fullName,
        patientCode: patients.code,
        grandTotal: bills.grandTotal,
        paidAmount: bills.paidAmount,
        dueAmount: bills.dueAmount,
        paymentStatus: bills.paymentStatus,
        status: bills.status,
        createdAt: bills.createdAt,
      })
      .from(bills)
      .innerJoin(visits, eq(bills.visitId, visits.id))
      .innerJoin(patients, eq(bills.patientId, patients.id))
      .where(and(eq(bills.labId, labId), eq(bills.clientId, id)))
      .orderBy(desc(bills.createdAt))
      .limit(60),
    db.select().from(clientInvoices).where(eq(clientInvoices.clientId, id)).orderBy(desc(clientInvoices.periodStart)),
    db.select().from(clientPayments).where(eq(clientPayments.clientId, id)).orderBy(desc(clientPayments.paidAt)).limit(30),
    db
      .select({
        outstanding: sql<number>`coalesce(sum(case when ${bills.status} = 'active' then ${bills.dueAmount} else 0 end),0)`,
        month: sql<number>`coalesce(sum(case when ${bills.status} = 'active' and ${bills.createdAt} >= ${Math.floor(since.getTime() / 1000)} then ${bills.grandTotal} else 0 end),0)`,
        monthVisits: sql<number>`coalesce(sum(case when ${bills.status} = 'active' and ${bills.createdAt} >= ${Math.floor(since.getTime() / 1000)} then 1 else 0 end),0)`,
        lifetime: sql<number>`coalesce(sum(case when ${bills.status} = 'active' then ${bills.grandTotal} else 0 end),0)`,
      })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.clientId, id))),
  ]);
  const bal = await invoiceBalances(invoices.map((i) => ({ id: i.id, billIds: i.billIds })));
  return {
    client,
    bills: recentBills,
    invoices: invoices.map((i) => ({ ...i, balance: bal.get(i.id) ?? 0 })),
    payments,
    stats: {
      outstanding: Number(agg[0]?.outstanding ?? 0),
      month: Number(agg[0]?.month ?? 0),
      monthVisits: Number(agg[0]?.monthVisits ?? 0),
      lifetime: Number(agg[0]?.lifetime ?? 0),
    },
  };
}

/** Active clients for pickers (visit form, manifests). */
export async function clientOptions(labId: string) {
  return db
    .select({ id: clients.id, name: clients.name, type: clients.type, discountPercent: clients.discountPercent, priceListName: clients.priceListName })
    .from(clients)
    .where(and(eq(clients.labId, labId), eq(clients.isActive, true)))
    .orderBy(asc(clients.name));
}

/** Invoice with its bill lines, for printing. */
export async function getInvoice(labId: string, id: string) {
  const inv = (await db.select().from(clientInvoices).where(and(eq(clientInvoices.id, id), eq(clientInvoices.labId, labId)))).at(0);
  if (!inv) return null;
  const client = (await db.select().from(clients).where(eq(clients.id, inv.clientId))).at(0);
  const lines = inv.billIds.length
    ? await db
        .select({
          billCode: bills.code,
          visitCode: visits.code,
          patientName: patients.fullName,
          createdAt: bills.createdAt,
          subtotal: bills.subtotal,
          discount: bills.discountAmount,
          grandTotal: bills.grandTotal,
          dueAmount: bills.dueAmount,
        })
        .from(bills)
        .innerJoin(visits, eq(bills.visitId, visits.id))
        .innerJoin(patients, eq(bills.patientId, patients.id))
        .where(inArray(bills.id, inv.billIds))
        .orderBy(asc(bills.createdAt))
    : [];
  const balance = lines.reduce((s, l) => s + l.dueAmount, 0);
  return { invoice: inv, client, lines, balance };
}
