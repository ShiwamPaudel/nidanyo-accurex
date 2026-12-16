import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { newId } from "@/db/schema/_shared";
import { visits, visitTests, bills, billItems, samples, sampleTypes, resultEntries, testGroupItems, reportLinks } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { nextCode } from "@/lib/numbering";
import { registerHistoCases } from "@/lib/histo";
import { recomputeBill, round2 } from "@/lib/billing-engine";
import { loadCatalogCtx, expandOrder, isReportable, type CatalogCtx, type OrderItem } from "@/lib/catalog-expand";
import { loadRateCard } from "@/lib/pricing";

export type AppendResult =
  | { ok: true; added: number; testNames: string[]; newSampleTypes: string[]; amountAdded: number; newStatus: "sample_pending" | "result_pending"; billCode: string | null }
  | { ok: false; error: string };

/**
 * Add tests, profiles or packages to an existing visit.
 *
 * - Tests already on the visit are skipped.
 * - A tube already drawn for the visit is reused when the specimen type
 *   matches; otherwise a new tube (sample) is opened for collection.
 * - The visit reopens and its public report link is pulled until the new
 *   results are approved.
 * - With `bill: true` the items are added to the visit's bill at the visit's
 *   rate (client rate card, or catalogue for walk-ins) and the totals, tax and
 *   due are recomputed. With `bill: false` the bill is left untouched and the
 *   tests carry price 0 (the existing "add missing tests" correction).
 */
export async function appendToVisit(user: SessionUser, visitId: string, items: OrderItem[], opts: { bill: boolean; ctx?: CatalogCtx }): Promise<AppendResult> {
  const visit = (await db.select().from(visits).where(and(eq(visits.id, visitId), eq(visits.labId, user.labId)))).at(0);
  if (!visit) return { ok: false, error: "Visit not found." };
  if (visit.status === "cancelled") return { ok: false, error: "This visit is cancelled — tests cannot be added to it." };

  // A test taken off the visit can be ordered again.
  const existing = await db.select().from(visitTests).where(and(eq(visitTests.visitId, visit.id), ne(visitTests.status, "cancelled")));
  const ctx = opts.ctx ?? (await loadCatalogCtx(user.labId));
  const card = opts.bill ? await loadRateCard(user.labId, visit.clientId) : null;
  const { lines, members } = expandOrder(ctx, items, card, new Set(existing.map((e) => e.testId)));
  if (members.length === 0) return { ok: false, error: "Those tests are already on this visit." };

  // A loose test that belongs to a profile this visit already has prints under that profile.
  const orderedGroups = new Map<string, string>();
  for (const e of existing) if (e.groupId && e.groupName) orderedGroups.set(e.groupId, e.groupName);
  const inheritGroup = new Map<string, { groupId: string; groupName: string }>();
  if (orderedGroups.size > 0) {
    const its = await db.select().from(testGroupItems).where(inArray(testGroupItems.groupId, [...orderedGroups.keys()]));
    for (const it of its) inheritGroup.set(it.testId, { groupId: it.groupId, groupName: orderedGroups.get(it.groupId)! });
  }

  // Reuse tubes already opened for this visit; open new ones for new specimen types.
  const existingSamples = await db.select().from(samples).where(eq(samples.visitId, visit.id));
  const sampleByType = new Map<string, string>();
  for (const s of existingSamples) if (s.sampleTypeId && s.status !== "rejected") sampleByType.set(s.sampleTypeId, s.id);
  const typeRows = await db.select().from(sampleTypes).where(eq(sampleTypes.labId, user.labId));
  const typeName = new Map(typeRows.map((t) => [t.id, t.name]));
  const newSampleTypes: string[] = [];

  const linePriceByTest = new Map<string, number>();
  for (const l of lines) if (l.kind === "test") linePriceByTest.set(l.refId, l.lineTotal);

  const vtRows: (typeof visitTests.$inferInsert)[] = [];
  const reRows: (typeof resultEntries.$inferInsert)[] = [];
  for (const m of members) {
    const t = ctx.testById.get(m.testId)!;
    const reportable = isReportable(ctx, t);
    let sampleId: string | null = null;
    if (reportable && t.sampleTypeId) {
      if (!sampleByType.has(t.sampleTypeId)) {
        const code = await nextCode(user.labId, "sample");
        const name = typeName.get(t.sampleTypeId) ?? "Sample";
        const [s] = await db
          .insert(samples)
          .values({ labId: user.labId, code, visitId: visit.id, sampleTypeId: t.sampleTypeId, sampleTypeName: name, status: "waiting", createdBy: user.id })
          .returning({ id: samples.id });
        sampleByType.set(t.sampleTypeId, s.id);
        newSampleTypes.push(name);
      }
      sampleId = sampleByType.get(t.sampleTypeId) ?? null;
    }
    const grp = m.groupId ? { groupId: m.groupId, groupName: m.groupName! } : inheritGroup.get(t.id);
    const vtId = newId();
    vtRows.push({
      id: vtId,
      visitId: visit.id,
      testId: t.id,
      testName: t.name,
      departmentId: t.departmentId,
      sampleTypeId: t.sampleTypeId,
      groupId: grp?.groupId ?? null,
      groupName: grp?.groupName ?? null,
      price: opts.bill ? linePriceByTest.get(t.id) ?? t.price : 0,
      status: "ordered",
    });
    if (reportable) {
      reRows.push({ labId: user.labId, visitId: visit.id, visitTestId: vtId, testId: t.id, testName: t.name, sampleId, status: "pending" });
    }
  }
  await db.batch([db.insert(visitTests).values(vtRows), ...(reRows.length ? [db.insert(resultEntries).values(reRows)] : [])]);
  if (reRows.length) await registerHistoCases(user.labId, visit.id, user.id);

  // Reopen the visit. Collected tubes that already cover the new tests mean
  // the work goes straight to the bench; a new specimen type means collection.
  const needsCollection = newSampleTypes.length > 0 || existingSamples.some((s) => s.status === "waiting" || s.status === "recollection");
  const newStatus = needsCollection ? "sample_pending" : "result_pending";
  if (reRows.length) {
    await db.update(visits).set({ status: newStatus, updatedBy: user.id }).where(eq(visits.id, visit.id));
    await db.update(reportLinks).set({ isActive: false }).where(eq(reportLinks.visitId, visit.id));
  }

  // Bill the additions.
  let amountAdded = 0;
  let billCode: string | null = null;
  if (opts.bill) {
    const bill = (await db.select().from(bills).where(and(eq(bills.visitId, visit.id), eq(bills.status, "active")))).at(0);
    if (bill) {
      billCode = bill.code;
      amountAdded = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
      await db.insert(billItems).values(lines.map((l) => ({ billId: bill.id, label: l.label, kind: l.kind, refId: l.refId, qty: 1, unitPrice: l.lineTotal, lineTotal: l.lineTotal })));
      const subtotal = round2(bill.subtotal + amountAdded);
      const taxable = round2(subtotal - bill.discountAmount);
      const taxAmount = round2((taxable * bill.taxPercent) / 100);
      await db.update(bills).set({ subtotal, taxAmount, grandTotal: round2(taxable + taxAmount), updatedBy: user.id }).where(eq(bills.id, bill.id));
      await recomputeBill(bill.id);
    }
  }

  return { ok: true, added: members.length, testNames: lines.map((l) => l.label), newSampleTypes, amountAdded, newStatus, billCode };
}
