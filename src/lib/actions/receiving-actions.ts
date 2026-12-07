"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { sampleManifests, samples, sampleEvents, clients, visitTests, visits } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { notifyManifestArriving, notifyRecollection } from "@/lib/notify";
import { nextCode } from "@/lib/numbering";
import { manifestCandidates } from "@/lib/queries/receiving";

function refresh(manifestId?: string | null) {
  revalidatePath("/receiving");
  revalidatePath("/sample-collection");
  revalidatePath("/worklists");
  if (manifestId) revalidatePath(`/receiving/${manifestId}`);
}

/**
 * Pack a courier box at a collection centre: every collected tube of that
 * client that is not yet on a manifest goes into it.
 */
export async function createManifest(input: { clientId: string; courierName?: string | null; temperatureC?: number | null }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const client = (await db.select().from(clients).where(and(eq(clients.id, input.clientId), eq(clients.labId, user.labId)))).at(0);
    if (!client) return fail("Client not found.");
    const ids = await manifestCandidates(user.labId, client.id);
    if (ids.length === 0) return fail(`No collected samples from ${client.name} are waiting to be sent.`);
    const code = await nextCode(user.labId, "manifest");
    const [m] = await db
      .insert(sampleManifests)
      .values({
        labId: user.labId,
        code,
        clientId: client.id,
        courierName: input.courierName || null,
        temperatureC: input.temperatureC ?? null,
        packedAt: new Date(),
        status: "in_transit",
        createdBy: user.id,
      })
      .returning({ id: sampleManifests.id });
    await db.update(samples).set({ manifestId: m.id }).where(inArray(samples.id, ids));
    await audit(user, "manifest.create", { entity: "manifest", entityId: m.id, summary: `Packed manifest ${code} from ${client.name} (${ids.length} tubes)` });
    notifyManifestArriving(user.labId, { id: m.id, code }, ids.length, client.name);
    refresh(m.id);
    return ok({ id: m.id }, `Manifest ${code} created with ${ids.length} tube${ids.length === 1 ? "" : "s"}`);
  });
}

/**
 * Receive one tube at the lab. A good tube is checked in; a tube in bad
 * condition is rejected and flagged for recollection with the reason.
 */
export async function receiveSample(input: { sampleId: string; condition?: string | null; accept: boolean }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const s = (await db.select().from(samples).where(and(eq(samples.id, input.sampleId), eq(samples.labId, user.labId)))).at(0);
    if (!s) return fail("Sample not found.");
    if (s.receivedAt && input.accept) return fail(`Sample ${s.code} is already received.`);
    const now = new Date();
    const condition = (input.condition ?? "").trim() || (input.accept ? "Good" : "");
    if (!input.accept && condition.length < 3) return fail("Please give the reason (e.g. Haemolysed).");

    if (input.accept) {
      // A tube drawn at a collection centre arrives already collected; if it
      // was never marked collected, receiving it counts as collection.
      const wasWaiting = s.status === "waiting";
      await db
        .update(samples)
        .set({
          receivedAt: now,
          receivedBy: user.id,
          receivedByName: user.name,
          receiveCondition: condition,
          ...(wasWaiting ? { status: "collected" as const, collectedAt: now, collectedBy: user.id, collectedByName: user.name } : {}),
        })
        .where(eq(samples.id, s.id));
      if (wasWaiting && s.sampleTypeId) {
        await db
          .update(visitTests)
          .set({ status: "sample_collected" })
          .where(and(eq(visitTests.visitId, s.visitId), eq(visitTests.sampleTypeId, s.sampleTypeId), eq(visitTests.status, "ordered")));
        await db.update(visits).set({ status: "in_progress" }).where(and(eq(visits.id, s.visitId), eq(visits.status, "sample_pending")));
      }
      await db.insert(sampleEvents).values({ sampleId: s.id, fromStatus: s.status, toStatus: wasWaiting ? "collected" : s.status, note: `Received at lab · ${condition}`, actorId: user.id, actorName: user.name });
    } else {
      await db
        .update(samples)
        .set({ receivedAt: now, receivedBy: user.id, receivedByName: user.name, receiveCondition: condition, status: "recollection", rejectionReason: condition })
        .where(eq(samples.id, s.id));
      await db.insert(sampleEvents).values({ sampleId: s.id, fromStatus: s.status, toStatus: "recollection", note: `Rejected at receiving · ${condition}`, actorId: user.id, actorName: user.name });
      await audit(user, "sample.reject", { entity: "sample", entityId: s.id, summary: `Rejected ${s.code} at receiving: ${condition}` });
      notifyRecollection(user.labId, s);
    }

    if (s.manifestId) {
      // First tube scanned opens the box: stamp the arrival time once.
      await db
        .update(sampleManifests)
        .set({ status: "receiving", receivedAt: now, receivedBy: user.id, receivedByName: user.name })
        .where(and(eq(sampleManifests.id, s.manifestId), eq(sampleManifests.status, "in_transit")));
    }
    refresh(s.manifestId);
    return ok(undefined, input.accept ? `${s.code} received` : `${s.code} rejected — recollection requested`);
  });
}

/** Scan a tube barcode: received as good (the common case). */
export async function receiveByCode(input: { code: string; manifestId?: string | null }): Promise<ActionResult<{ sampleId: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const code = input.code.trim().toUpperCase();
    const s = (await db.select().from(samples).where(and(eq(samples.labId, user.labId), eq(samples.code, code)))).at(0);
    if (!s) return fail(`No sample found with code ${code}.`);
    if (input.manifestId && s.manifestId !== input.manifestId) return fail(`${code} is not on this manifest.`);
    const res = await receiveSample({ sampleId: s.id, accept: true });
    if (!res.ok) return res;
    return ok({ sampleId: s.id }, res.message);
  });
}

/** Accept every tube on the manifest that has not been scanned yet. */
export async function acceptAllOnManifest(manifestId: string): Promise<ActionResult<{ n: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const rows = await db.select().from(samples).where(and(eq(samples.labId, user.labId), eq(samples.manifestId, manifestId), isNull(samples.receivedAt)));
    for (const r of rows) await receiveSample({ sampleId: r.id, accept: true });
    return ok({ n: rows.length }, `${rows.length} tube${rows.length === 1 ? "" : "s"} received`);
  });
}

/**
 * Close the box: record temperature and discrepancies. Tubes listed but never
 * scanned are reported as missing to the collection centre.
 */
export async function closeManifest(input: { manifestId: string; temperatureC?: number | null; notes?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const m = (await db.select().from(sampleManifests).where(and(eq(sampleManifests.id, input.manifestId), eq(sampleManifests.labId, user.labId)))).at(0);
    if (!m) return fail("Manifest not found.");
    const items = await db.select().from(samples).where(eq(samples.manifestId, m.id));
    const missing = items.filter((s) => !s.receivedAt);
    const rejected = items.filter((s) => s.status === "recollection" || s.status === "rejected");
    const auto = [
      ...rejected.map((s) => `${s.code} ${s.receiveCondition?.toLowerCase() ?? "rejected"} → recollection requested from centre.`),
      ...missing.map((s) => `${s.code} not in box → centre notified.`),
    ].join("\n");
    await db
      .update(sampleManifests)
      .set({
        status: "received",
        receivedAt: m.receivedAt ?? new Date(),
        receivedBy: m.receivedBy ?? user.id,
        receivedByName: m.receivedByName ?? user.name,
        temperatureC: input.temperatureC ?? m.temperatureC,
        notes: [input.notes?.trim(), auto].filter(Boolean).join("\n") || null,
        updatedBy: user.id,
      })
      .where(eq(sampleManifests.id, m.id));
    await audit(user, "manifest.close", { entity: "manifest", entityId: m.id, summary: `Closed manifest ${m.code}: ${items.length - missing.length - rejected.length} received, ${rejected.length} rejected, ${missing.length} missing` });
    await activity(user, "manifest_received", `Received manifest ${m.code} (${items.length - missing.length} of ${items.length} tubes)`, { entity: "manifest", entityId: m.id });
    refresh(m.id);
    return ok(undefined, missing.length ? `Manifest closed · ${missing.length} missing reported` : "Manifest closed");
  });
}

/** Where a scanned code leads: a manifest page, or a single tube. */
export async function lookupScan(code: string): Promise<ActionResult<{ kind: "manifest" | "sample"; id: string; manifestId?: string | null }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SAMPLE_RECEIVE);
    const { resolveScan } = await import("@/lib/queries/receiving");
    const r = await resolveScan(user.labId, code);
    if (!r || r.kind === "none") return fail(`Nothing found for “${code.trim()}”. Check the barcode and try again.`);
    return ok(r.kind === "manifest" ? { kind: "manifest", id: r.id } : { kind: "sample", id: r.id, manifestId: r.manifestId });
  });
}
