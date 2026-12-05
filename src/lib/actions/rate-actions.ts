"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { clients, clientRates } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { loadRateCard } from "@/lib/pricing";

/** The client's rate card for the billing screen (agreed rates + flat discount). */
export async function getRateCardForBilling(clientId: string): Promise<ActionResult<{ discountPercent: number; overrides: Record<string, number> }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.VISIT_CREATE);
    const card = await loadRateCard(user.labId, clientId);
    if (!card) return fail("Client not found.");
    return ok({ discountPercent: card.discountPercent, overrides: Object.fromEntries(card.overrides) });
  });
}

const rateSchema = z.object({
  clientId: z.string().min(1),
  discountPercent: z.coerce.number().min(0).max(100),
  priceListName: z.string().trim().max(80).optional().nullable(),
  rates: z.array(z.object({ kind: z.enum(["test", "group"]), refId: z.string().min(1), rate: z.number().min(0).max(10_000_000).nullable() })).max(5000),
});

/**
 * Save a client's rate card: the flat discount, and agreed rates for chosen
 * items. A `null` rate removes the agreed rate (the item falls back to the
 * flat discount).
 */
export async function saveClientRates(input: z.input<typeof rateSchema>): Promise<ActionResult<{ set: number; cleared: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CLIENT_MANAGE);
    const parsed = rateSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the rates.");
    const d = parsed.data;
    const c = (await db.select().from(clients).where(and(eq(clients.id, d.clientId), eq(clients.labId, user.labId)))).at(0);
    if (!c) return fail("Client not found.");

    await db
      .update(clients)
      .set({ discountPercent: d.discountPercent, priceListName: d.priceListName || c.priceListName, updatedBy: user.id })
      .where(eq(clients.id, c.id));

    const touched = d.rates.map((r) => r.refId);
    let set = 0;
    let cleared = 0;
    if (touched.length) {
      await db.delete(clientRates).where(and(eq(clientRates.clientId, c.id), inArray(clientRates.refId, touched)));
      const rows = d.rates.filter((r) => r.rate != null).map((r) => ({ labId: user.labId, clientId: c.id, kind: r.kind, refId: r.refId, rate: r.rate!, createdBy: user.id }));
      set = rows.length;
      cleared = d.rates.length - rows.length;
      for (let i = 0; i < rows.length; i += 200) await db.insert(clientRates).values(rows.slice(i, i + 200));
    }
    await audit(user, "client.rates", {
      entity: "client",
      entityId: c.id,
      summary: `Rate card for ${c.name}: ${d.discountPercent}% flat${set ? `, ${set} agreed rate${set === 1 ? "" : "s"} set` : ""}${cleared ? `, ${cleared} cleared` : ""}`,
    });
    revalidatePath(`/clients/${c.id}`);
    revalidatePath(`/clients/${c.id}/rates`);
    revalidatePath("/clients");
    return ok({ set, cleared }, "Rate card saved");
  });
}

/** Copy another client's rate card (flat discount + agreed rates) onto this client. */
export async function copyClientRates(input: { fromClientId: string; toClientId: string }): Promise<ActionResult<{ n: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CLIENT_MANAGE);
    if (input.fromClientId === input.toClientId) return fail("Pick a different client to copy from.");
    const [from, to] = await Promise.all([
      db.select().from(clients).where(and(eq(clients.id, input.fromClientId), eq(clients.labId, user.labId))).then((r) => r.at(0)),
      db.select().from(clients).where(and(eq(clients.id, input.toClientId), eq(clients.labId, user.labId))).then((r) => r.at(0)),
    ]);
    if (!from || !to) return fail("Client not found.");
    const src = await db.select().from(clientRates).where(eq(clientRates.clientId, from.id));
    await db.delete(clientRates).where(eq(clientRates.clientId, to.id));
    for (let i = 0; i < src.length; i += 200) {
      await db.insert(clientRates).values(src.slice(i, i + 200).map((r) => ({ labId: user.labId, clientId: to.id, kind: r.kind, refId: r.refId, rate: r.rate, createdBy: user.id })));
    }
    await db.update(clients).set({ discountPercent: from.discountPercent, priceListName: from.priceListName, updatedBy: user.id }).where(eq(clients.id, to.id));
    await audit(user, "client.rates_copy", { entity: "client", entityId: to.id, summary: `Copied rate card of ${from.name} to ${to.name} (${src.length} agreed rates)` });
    revalidatePath(`/clients/${to.id}/rates`);
    revalidatePath(`/clients/${to.id}`);
    return ok({ n: src.length }, `Copied ${from.name}'s rate card (${from.discountPercent}% flat, ${src.length} agreed rate${src.length === 1 ? "" : "s"})`);
  });
}
