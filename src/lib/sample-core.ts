import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { samples, sampleEvents, visitTests, visits } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";

type Sample = typeof samples.$inferSelect;

export async function recordSampleEvent(sampleId: string, from: string | null, to: string, note: string | null, actor?: Pick<SessionUser, "id" | "name"> | null) {
  await db.insert(sampleEvents).values({ sampleId, fromStatus: from, toStatus: to, note, actorId: actor?.id, actorName: actor?.name });
}

/**
 * Mark a tube collected: unlock its tests for the bench and advance the visit
 * when every tube is in. Used by the draw room and the collector app.
 */
export async function markCollected(actor: SessionUser, sample: Sample, note: string | null = null) {
  await db
    .update(samples)
    .set({ status: "collected", collectedAt: new Date(), collectedBy: actor.id, collectedByName: actor.name, rejectionReason: null })
    .where(eq(samples.id, sample.id));
  await recordSampleEvent(sample.id, sample.status, "collected", note, actor);
  if (sample.sampleTypeId) {
    await db
      .update(visitTests)
      .set({ status: "sample_collected" })
      .where(and(eq(visitTests.visitId, sample.visitId), eq(visitTests.sampleTypeId, sample.sampleTypeId), eq(visitTests.status, "ordered")));
  }
  await maybeAdvanceVisit(sample.visitId);
}

/** If all samples for a visit are collected, advance the visit to in_progress. */
export async function maybeAdvanceVisit(visitId: string) {
  const visitSamples = await db.select().from(samples).where(and(eq(samples.visitId, visitId), ne(samples.status, "rejected")));
  const allDone = visitSamples.length > 0 && visitSamples.every((s) => ["collected", "sent_to_lab", "processing", "completed"].includes(s.status));
  if (allDone) {
    const v = (await db.select().from(visits).where(eq(visits.id, visitId))).at(0);
    if (v && v.status === "sample_pending") await db.update(visits).set({ status: "in_progress" }).where(eq(visits.id, visitId));
  }
}

/**
 * Put a pre-printed barcode sticker on a tube: the sticker's number becomes the
 * tube's sample ID, so receiving, worklists and analyzers all know it by the
 * number on the tube. Fails if that number already belongs to another tube.
 */
export async function assignBarcode(actor: SessionUser, sample: Sample, raw: string): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{3,31}$/.test(code)) return { ok: false, error: "That barcode doesn't look like a sample label (4–32 letters, digits or dashes)." };
  if (code === sample.code) return { ok: true, code };
  const clash = (await db.select({ id: samples.id }).from(samples).where(and(eq(samples.labId, sample.labId), eq(samples.code, code)))).at(0);
  if (clash) return { ok: false, error: `Label ${code} is already on another tube. Use a fresh sticker.` };
  await db.update(samples).set({ code, updatedBy: actor.id }).where(eq(samples.id, sample.id));
  await recordSampleEvent(sample.id, sample.status, sample.status, `Pre-printed label ${code} assigned (was ${sample.code})`, actor);
  return { ok: true, code };
}
