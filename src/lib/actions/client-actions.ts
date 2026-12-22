"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, gt, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { clients, clientInvoices, clientPayments, bills, payments } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { nextCode } from "@/lib/numbering";
import { recomputeBill, round2 } from "@/lib/billing-engine";
import { postCash } from "@/lib/accounts";
import { labDayBounds, labYmd } from "@/lib/datetime";

const clientSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the client's name").max(160),
  type: z.enum(["hospital", "clinic", "collection_centre", "corporate", "insurance"]),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(250).optional().nullable(),
  priceListName: z.string().trim().max(80).optional().nullable(),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
  portalStatus: z.enum(["none", "invited", "active"]).default("none"),
  isActive: z.boolean().default(true),
});
export type ClientInput = z.input<typeof clientSchema>;

/** Create or update a client account. */
export async function saveClient(input: ClientInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CLIENT_MANAGE);
    const parsed = clientSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    const values = {
      name: d.name,
      type: d.type,
      contactPerson: d.contactPerson || null,
      phone: d.phone || null,
      email: d.email || null,
      address: d.address || null,
      priceListName: d.priceListName || (d.discountPercent > 0 ? `${d.discountPercent}% off` : "Standard"),
      discountPercent: d.discountPercent,
      creditLimit: d.creditLimit,
      paymentTermsDays: d.paymentTermsDays,
      portalStatus: d.portalStatus,
      isActive: d.isActive,
    };
    let id = d.id ?? null;
    if (id) {
      const existing = (await db.select().from(clients).where(and(eq(clients.id, id), eq(clients.labId, user.labId)))).at(0);
      if (!existing) return fail("Client not found.");
      await db.update(clients).set({ ...values, updatedBy: user.id }).where(eq(clients.id, id));
      await audit(user, "client.update", { entity: "client", entityId: id, summary: `Updated client ${d.name}` });
    } else {
      const code = await nextCode(user.labId, "client");
      const [row] = await db.insert(clients).values({ ...values, labId: user.labId, code, createdBy: user.id }).returning({ id: clients.id });
      id = row.id;
      await audit(user, "client.create", { entity: "client", entityId: id, summary: `Created client ${d.name} (${code})` });
    }
    revalidatePath("/clients");
    revalidatePath(`/clients/${id}`);
    return ok({ id: id! }, d.id ? "Client updated" : "Client created");
  });
}

/**
 * Generate statements for a month: one invoice per client covering every
 * active credit bill dated in that month that is not already on an invoice.
 */
export async function generateInvoices(input: { year: number; month: number; clientId?: string | null }): Promise<ActionResult<{ created: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CLIENT_MANAGE);
    const { year, month } = input;
    if (!year || month < 1 || month > 12) return fail("Please pick a valid month.");
    const start = labDayBounds(year, month, 1).start;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const end = labDayBounds(year, month, lastDay).end;

    const targetClients = await db
      .select()
      .from(clients)
      .where(and(eq(clients.labId, user.labId), input.clientId ? eq(clients.id, input.clientId) : sql`1=1`));

    // Bills already invoiced, so a re-run never double-bills.
    const existing = await db.select({ billIds: clientInvoices.billIds }).from(clientInvoices).where(eq(clientInvoices.labId, user.labId));
    const invoiced = new Set(existing.flatMap((e) => e.billIds));

    let created = 0;
    for (const c of targetClients) {
      const rows = await db
        .select({ id: bills.id, total: bills.grandTotal })
        .from(bills)
        .where(and(eq(bills.labId, user.labId), eq(bills.clientId, c.id), eq(bills.status, "active"), gte(bills.createdAt, start), lte(bills.createdAt, end)));
      const fresh = rows.filter((r) => !invoiced.has(r.id));
      if (fresh.length === 0) continue;
      const code = await nextCode(user.labId, "invoice");
      const amount = round2(fresh.reduce((s, r) => s + r.total, 0));
      const dueDate = new Date(end.getTime() + c.paymentTermsDays * 86400_000);
      await db.insert(clientInvoices).values({
        labId: user.labId,
        code,
        clientId: c.id,
        periodStart: start,
        periodEnd: end,
        billIds: fresh.map((r) => r.id),
        billCount: fresh.length,
        amount,
        dueDate,
        createdBy: user.id,
      });
      created++;
    }
    if (created === 0) return fail("No uninvoiced client bills in that month.");
    await audit(user, "client.invoices", { summary: `Generated ${created} client invoice${created === 1 ? "" : "s"} for ${year}-${String(month).padStart(2, "0")}` });
    await activity(user, "client_invoices", `Generated ${created} client invoice${created === 1 ? "" : "s"}`);
    revalidatePath("/clients");
    if (input.clientId) revalidatePath(`/clients/${input.clientId}`);
    return ok({ created }, `${created} invoice${created === 1 ? "" : "s"} generated`);
  });
}

/** The current lab month, for the "Generate monthly invoices" default. */
export async function currentLabMonth() {
  const { y, m } = labYmd(new Date());
  return { year: y, month: m };
}

const clientPaymentSchema = z.object({
  clientId: z.string().min(1),
  amount: z.coerce.number().positive("Enter the amount received"),
  mode: z.enum(["Cash", "Bank"]).default("Bank"),
  reference: z.string().trim().max(120).optional().nullable(),
  invoiceId: z.string().optional().nullable(),
});

/**
 * Receive a lump-sum payment from a client. It is allocated to the client's
 * outstanding bills oldest-first (bills on the chosen invoice first), each
 * allocation recorded as a due collection so finance reports stay exact.
 */
export async function receiveClientPayment(input: z.input<typeof clientPaymentSchema>): Promise<ActionResult<{ allocated: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CLIENT_MANAGE);
    const parsed = clientPaymentSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    const client = (await db.select().from(clients).where(and(eq(clients.id, d.clientId), eq(clients.labId, user.labId)))).at(0);
    if (!client) return fail("Client not found.");

    let open = await db
      .select()
      .from(bills)
      .where(and(eq(bills.labId, user.labId), eq(bills.clientId, client.id), eq(bills.status, "active"), gt(bills.dueAmount, 0)))
      .orderBy(asc(bills.createdAt));
    if (open.length === 0) return fail("This client has no outstanding bills.");
    if (d.invoiceId) {
      const inv = (await db.select().from(clientInvoices).where(eq(clientInvoices.id, d.invoiceId))).at(0);
      if (inv) {
        const onInv = new Set(inv.billIds);
        open = [...open.filter((b) => onInv.has(b.id)), ...open.filter((b) => !onInv.has(b.id))];
      }
    }

    let remaining = round2(d.amount);
    let allocated = 0;
    for (const b of open) {
      if (remaining <= 0) break;
      const take = round2(Math.min(remaining, b.dueAmount));
      const code = await nextCode(user.labId, "payment");
      await db.insert(payments).values({
        labId: user.labId,
        code,
        billId: b.id,
        patientId: b.patientId,
        amount: take,
        mode: d.mode,
        kind: "due_collection",
        reference: d.reference ?? null,
        remarks: `Client payment · ${client.name}`,
        receivedBy: user.id,
        receivedByName: user.name,
      });
      await recomputeBill(b.id);
      remaining = round2(remaining - take);
      allocated = round2(allocated + take);
    }

    const [cp] = await db.insert(clientPayments).values({
      labId: user.labId,
      clientId: client.id,
      invoiceId: d.invoiceId ?? null,
      amount: round2(d.amount),
      allocated,
      mode: d.mode,
      reference: d.reference ?? null,
      receivedBy: user.id,
      receivedByName: user.name,
    }).returning({ id: clientPayments.id });
    // The whole amount lands in Cash or Bank once; the per-bill rows above only spread it over bills.
    await postCash(user, [{ account: d.mode === "Cash" ? "cash" : "bank", type: "client_payment", amount: d.amount, party: client.name, note: d.reference ? `Ref ${d.reference}` : null, refType: "client_payment", refId: cp.id }]);
    await audit(user, "client.payment", { entity: "client", entityId: client.id, summary: `Received ${d.amount} from ${client.name}`, meta: { allocated } });
    await activity(user, "client_payment", `Received payment of ${d.amount} from ${client.name}`, { entity: "client", entityId: client.id });
    revalidatePath("/clients");
    revalidatePath(`/clients/${client.id}`);
    revalidatePath("/transactions");
    const extra = round2(d.amount - allocated);
    return ok({ allocated }, extra > 0 ? `Allocated ${allocated} to bills · ${extra} more than the outstanding balance` : `Payment allocated to ${client.name}'s bills`);
  });
}
