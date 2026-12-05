import "server-only";
import { loadCatalogCtx, catalogGroupPrice, groupMembers } from "@/lib/catalog-expand";
import { loadRateCard, flatRate, rateKey } from "@/lib/pricing";

export type RateRow = {
  kind: "test" | "group";
  groupKind: "profile" | "package" | null;
  refId: string;
  name: string;
  code: string | null;
  departmentId: string | null;
  members: number;
  catalog: number;
  flat: number;
  agreed: number | null;
};

/** Every orderable item with the client's catalogue, flat-discount and agreed rate. */
export async function clientRateSheet(labId: string, clientId: string) {
  const [ctx, card] = await Promise.all([loadCatalogCtx(labId), loadRateCard(labId, clientId)]);
  if (!card) return null;
  const rows: RateRow[] = [];
  for (const g of [...ctx.groupById.values()].filter((x) => x.isActive).sort((a, b) => a.name.localeCompare(b.name))) {
    const catalog = catalogGroupPrice(ctx, g);
    rows.push({
      kind: "group",
      groupKind: g.kind,
      refId: g.id,
      name: g.name,
      code: g.shortCode,
      departmentId: g.departmentId,
      members: groupMembers(ctx, g).length,
      catalog,
      flat: flatRate(card, catalog),
      agreed: card.overrides.get(rateKey("group", g.id)) ?? null,
    });
  }
  for (const t of [...ctx.testById.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    rows.push({
      kind: "test",
      groupKind: null,
      refId: t.id,
      name: t.name,
      code: t.shortCode,
      departmentId: t.departmentId,
      members: 1,
      catalog: t.price,
      flat: flatRate(card, t.price),
      agreed: card.overrides.get(rateKey("test", t.id)) ?? null,
    });
  }
  return { card: { clientId: card.clientId, name: card.clientName, discountPercent: card.discountPercent }, rows };
}
