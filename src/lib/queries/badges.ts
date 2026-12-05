import "server-only";
import { db } from "@/db/client";
import { visits, bills, samples, resultEntries, sampleManifests, histoCases, sendouts, addonRequests } from "@/db/schema";
import { and, eq, isNull, ne, sql } from "drizzle-orm";

/** Sidebar badge counts for pending work in each queue. */
export async function getNavBadges(labId: string): Promise<Record<string, number>> {
  // Independent counts sent as a single libSQL batch (one HTTP request)
  // rather than separate round-trips. Runs on every app page (layout).
  const [dues, samplesWaiting, resultsPending, approvalPending, dispatchReady, receiving, histo, sendoutsOpen, qcFailed, criticalsUncalled, lowStock, addons] = await db.batch([
    db
      .select({ n: sql<number>`count(*)` })
      .from(bills)
      .where(and(eq(bills.labId, labId), eq(bills.status, "active"), ne(bills.paymentStatus, "paid"), ne(bills.paymentStatus, "cancelled"), isNull(bills.clientId))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(samples)
      .where(and(eq(samples.labId, labId), eq(samples.status, "waiting"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(resultEntries)
      .where(and(eq(resultEntries.labId, labId), sql`${resultEntries.status} in ('pending','draft','correction_required')`)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(resultEntries)
      .where(and(eq(resultEntries.labId, labId), eq(resultEntries.status, "submitted"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(visits)
      .where(and(eq(visits.labId, labId), eq(visits.status, "approved"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(sampleManifests)
      .where(and(eq(sampleManifests.labId, labId), ne(sampleManifests.status, "received"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(histoCases)
      .where(and(eq(histoCases.labId, labId), ne(histoCases.stage, "signed_out"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(sendouts)
      .where(and(eq(sendouts.labId, labId), sql`${sendouts.status} in ('to_send','sent')`)),
    // QC materials whose most recent run is a rejection (patient results held).
    db.select({ n: sql<number>`count(*)` }).from(sql`(
      select r.status from qc_runs r
      join qc_materials m on m.id = r.material_id and m.lab_id = ${labId} and m.is_active = 1
      where r.run_at = (select max(r2.run_at) from qc_runs r2 where r2.material_id = r.material_id)
    ) x`).where(sql`x.status = 'rejected'`),
    // Critical results not yet phoned through.
    db
      .select({ n: sql<number>`count(*)` })
      .from(resultEntries)
      .where(
        and(
          eq(resultEntries.labId, labId),
          eq(resultEntries.hasCritical, true),
          sql`${resultEntries.status} in ('submitted','approved')`,
          sql`not exists (select 1 from critical_calls c where c.result_entry_id = ${resultEntries.id})`,
          sql`${resultEntries.updatedAt} > unixepoch() - 7*86400`,
        ),
      ),
    // Inventory items at or below their reorder level.
    db.select({ n: sql<number>`count(*)` }).from(sql`(
      select i.id, i.reorder_level, coalesce((select sum(l.qty_remaining) from inventory_lots l where l.item_id = i.id), 0) as stock
      from inventory_items i where i.lab_id = ${labId} and i.is_active = 1
    ) s`).where(sql`s.stock <= s.reorder_level`),
    // Add-on tests requested by collectors, waiting at the front desk.
    db.select({ n: sql<number>`count(*)` }).from(addonRequests).where(and(eq(addonRequests.labId, labId), eq(addonRequests.status, "pending"))),
  ]);

  return {
    dues: Number(dues[0]?.n ?? 0),
    samples: Number(samplesWaiting[0]?.n ?? 0),
    results: Number(resultsPending[0]?.n ?? 0),
    approval: Number(approvalPending[0]?.n ?? 0),
    dispatch: Number(dispatchReady[0]?.n ?? 0),
    receiving: Number(receiving[0]?.n ?? 0),
    histo: Number(histo[0]?.n ?? 0),
    sendouts: Number(sendoutsOpen[0]?.n ?? 0),
    qc: Number(qcFailed[0]?.n ?? 0),
    criticals: Number(criticalsUncalled[0]?.n ?? 0),
    inventory: Number(lowStock[0]?.n ?? 0),
    homeCollection: Number(addons[0]?.n ?? 0),
  };
}
