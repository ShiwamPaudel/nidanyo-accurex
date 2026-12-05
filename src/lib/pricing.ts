import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients, clientRates } from "@/db/schema";

/**
 * A client's rate card. Two layers, in this order:
 *  1. an agreed rate for a specific test, profile or package (client_rates);
 *  2. otherwise the catalogue rate less the client's flat discount.
 * Walk-in patients have no card and pay the catalogue rate.
 */
export interface RateCard {
  clientId: string;
  clientName: string;
  discountPercent: number;
  /** "test:<id>" | "group:<id>" → agreed rate */
  overrides: Map<string, number>;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const rateKey = (kind: "test" | "group", refId: string) => `${kind}:${refId}`;

export async function loadRateCard(labId: string, clientId: string | null | undefined): Promise<RateCard | null> {
  if (!clientId) return null;
  const c = (await db.select().from(clients).where(and(eq(clients.id, clientId), eq(clients.labId, labId)))).at(0);
  if (!c) return null;
  const rows = await db.select().from(clientRates).where(and(eq(clientRates.clientId, c.id), eq(clientRates.labId, labId)));
  return {
    clientId: c.id,
    clientName: c.name,
    discountPercent: c.discountPercent,
    overrides: new Map(rows.map((r) => [rateKey(r.kind, r.refId), r.rate])),
  };
}

/** Rate after the flat discount only (layer 2). */
export function flatRate(card: Pick<RateCard, "discountPercent">, catalog: number) {
  return r2((catalog * (100 - card.discountPercent)) / 100);
}

/** The price this client pays for one item. */
export function netRate(card: RateCard, kind: "test" | "group", refId: string, catalog: number): number {
  const o = card.overrides.get(rateKey(kind, refId));
  return o != null ? r2(o) : flatRate(card, catalog);
}
