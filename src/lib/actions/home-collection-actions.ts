"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { collectionJobs, addonRequests, visits, visitTests, users, samples, sampleManifests, patients, type JobStatus, type AddonItem } from "@/db/schema";
import { authorize, hasPermission } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { nextCode } from "@/lib/numbering";
import { markCollected, assignBarcode, recordSampleEvent } from "@/lib/sample-core";
import { appendToVisit } from "@/lib/visit-tests";
import { loadCatalogCtx, expandOrder } from "@/lib/catalog-expand";
import { loadRateCard } from "@/lib/pricing";
import { unassignedVisits } from "@/lib/queries/home-collection";
import { notifyAddonDecided, notifyAddonRequested, notifyJobAssigned, notifyJobRemoved, notifyManifestArriving } from "@/lib/notify";

const now = () => Math.floor(Date.now() / 1000);

function refresh(jobId?: string, visitId?: string) {
  revalidatePath("/home-collection");
  revalidatePath("/m");
  if (jobId) revalidatePath(`/m/jobs/${jobId}`);
  if (visitId) revalidatePath(`/visits/${visitId}`);
  revalidatePath("/sample-collection");
}

async function loadJob(user: SessionUser, jobId: string) {
  const job = (await db.select().from(collectionJobs).where(and(eq(collectionJobs.id, jobId), eq(collectionJobs.labId, user.labId)))).at(0);
  if (!job) throw new Error("Job not found.");
  // A collector only works their own jobs; the front desk can act on any.
  if (job.collectorId !== user.id && !hasPermission(user, PERMISSIONS.HOME_COLLECTION_MANAGE)) {
    throw new Error("You do not have permission to work on this job.");
  }
  return job;
}

/** Collector app or front desk — whoever is signed in and allowed. */
async function fieldUser() {
  try {
    return await authorize(PERMISSIONS.FIELD_COLLECT);
  } catch {
    return authorize(PERMISSIONS.HOME_COLLECTION_MANAGE);
  }
}

// ── Front desk ────────────────────────────────────────────────────────────

const jobSchema = z.object({
  id: z.string().optional().nullable(),
  visitId: z.string().min(1),
  collectorId: z.string().min(1, "Choose a collector"),
  scheduledAt: z.string().min(1, "Pick the date and time"),
  address: z.string().trim().max(250).optional().nullable(),
  landmark: z.string().trim().max(160).optional().nullable(),
  contactPhone: z.string().trim().max(20).optional().nullable(),
  instructions: z.string().trim().max(300).optional().nullable(),
});

/** Book (or re-assign / re-schedule) a home collection for a visit. */
export async function saveJob(input: z.input<typeof jobSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.HOME_COLLECTION_MANAGE);
    const parsed = jobSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    const visit = (await db.select().from(visits).where(and(eq(visits.id, d.visitId), eq(visits.labId, user.labId)))).at(0);
    if (!visit) return fail("Visit not found.");
    if (visit.status === "cancelled") return fail("This visit is cancelled.");
    const collector = (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, d.collectorId), eq(users.labId, user.labId), eq(users.isActive, true)))).at(0);
    if (!collector) return fail("Choose an active collector.");
    const patient = (await db.select().from(patients).where(eq(patients.id, visit.patientId))).at(0);
    const values = {
      collectorId: collector.id,
      collectorName: collector.name,
      scheduledAt: new Date(d.scheduledAt),
      address: d.address || patient?.address || null,
      landmark: d.landmark || null,
      contactPhone: d.contactPhone || patient?.phone || null,
      instructions: d.instructions || null,
    };
    let id = d.id ?? null;
    if (id) {
      const job = (await db.select().from(collectionJobs).where(and(eq(collectionJobs.id, id), eq(collectionJobs.labId, user.labId)))).at(0);
      if (!job) return fail("Job not found.");
      if (job.status === "delivered") return fail("This job is already handed over at the lab.");
      await db.update(collectionJobs).set({ ...values, updatedBy: user.id }).where(eq(collectionJobs.id, id));
      await audit(user, "homecollection.update", { entity: "collection_job", entityId: id, summary: `Updated ${job.code}: ${collector.name}, ${values.scheduledAt.toISOString()}` });
      const next = { id, code: job.code, scheduledAt: values.scheduledAt };
      if (job.collectorId !== collector.id) {
        notifyJobRemoved(job, job.collectorId, "reassigned");
        notifyJobAssigned(next, collector.id);
      } else if (
        job.scheduledAt.getTime() !== values.scheduledAt.getTime() ||
        (["address", "landmark", "contactPhone", "instructions"] as const).some((k) => job[k] !== values[k])
      ) {
        notifyJobAssigned(next, collector.id, true);
      }
    } else {
      const open = (await db.select({ id: collectionJobs.id }).from(collectionJobs).where(and(eq(collectionJobs.visitId, visit.id), inArray(collectionJobs.status, ["assigned", "en_route", "arrived"])))).at(0);
      if (open) return fail("This visit already has an open home collection.");
      const code = await nextCode(user.labId, "job");
      const [row] = await db
        .insert(collectionJobs)
        .values({ ...values, labId: user.labId, code, visitId: visit.id, status: "assigned", statusTimes: { assigned: now() }, createdBy: user.id })
        .returning({ id: collectionJobs.id });
      id = row.id;
      await audit(user, "homecollection.create", { entity: "collection_job", entityId: id, summary: `Booked ${code} for ${visit.code} with ${collector.name}` });
      notifyJobAssigned({ id, code, scheduledAt: values.scheduledAt }, collector.id);
      await activity(user, "home_collection_booked", `Home collection ${code} for ${visit.code} assigned to ${collector.name}`, { entity: "visit", entityId: visit.id });
    }
    refresh(id!, visit.id);
    return ok({ id: id! }, d.id ? "Home collection updated" : `Assigned to ${collector.name}`);
  });
}

export async function cancelJob(input: { jobId: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.HOME_COLLECTION_MANAGE);
    if (!input.reason || input.reason.trim().length < 3) return fail("Please give a reason.");
    const job = await loadJob(user, input.jobId);
    if (job.status === "delivered") return fail("Already handed over — it can't be cancelled.");
    await db
      .update(collectionJobs)
      .set({ status: "cancelled", cancelReason: input.reason.trim(), statusTimes: { ...job.statusTimes, cancelled: now() }, updatedBy: user.id })
      .where(eq(collectionJobs.id, job.id));
    await audit(user, "homecollection.cancel", { entity: "collection_job", entityId: job.id, summary: `Cancelled ${job.code}: ${input.reason.trim()}` });
    notifyJobRemoved(job, job.collectorId, "cancelled");
    refresh(job.id, job.visitId);
    return ok(undefined, "Home collection cancelled");
  });
}

/**
 * Approve or reject a collector's add-on request. On approval the chosen
 * items are added to the visit and to its bill at the visit's rate; new tube
 * types show up on the collector's job straight away.
 */
export async function decideAddon(input: { requestId: string; approve: boolean; note?: string | null; keepKeys?: string[] | null }): Promise<ActionResult<{ amountAdded: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.HOME_COLLECTION_MANAGE);
    const req = (await db.select().from(addonRequests).where(and(eq(addonRequests.id, input.requestId), eq(addonRequests.labId, user.labId)))).at(0);
    if (!req) return fail("Request not found.");
    if (req.status !== "pending") return fail(`This request is already ${req.status}.`);
    const visit = (await db.select().from(visits).where(eq(visits.id, req.visitId))).at(0);

    if (!input.approve) {
      if (!input.note || input.note.trim().length < 3) return fail("Please give a reason for the collector.");
      await db
        .update(addonRequests)
        .set({ status: "rejected", decidedBy: user.id, decidedByName: user.name, decidedAt: new Date(), decisionNote: input.note.trim() })
        .where(eq(addonRequests.id, req.id));
      await audit(user, "addon.reject", { entity: "visit", entityId: req.visitId, summary: `Rejected add-on for ${visit?.code}: ${input.note.trim()}` });
      notifyAddonDecided(req, visit?.code ?? "", false);
      refresh(req.jobId ?? undefined, req.visitId);
      return ok({ amountAdded: 0 }, "Request declined — the collector will see your note");
    }

    const keep = input.keepKeys ? new Set(input.keepKeys) : null;
    const items = req.items.filter((i) => !keep || keep.has(`${i.kind}:${i.refId}`));
    if (items.length === 0) return fail("Pick at least one test to approve, or decline the request.");
    const res = await appendToVisit(user, req.visitId, items.map((i) => ({ kind: i.kind, refId: i.refId })), { bill: true });
    if (!res.ok) return fail(res.error);
    await db
      .update(addonRequests)
      .set({
        status: "approved",
        decidedBy: user.id,
        decidedByName: user.name,
        decidedAt: new Date(),
        decisionNote: [input.note?.trim(), items.length < req.items.length ? `Approved ${items.length} of ${req.items.length}` : null].filter(Boolean).join(" · ") || null,
        amountAdded: res.amountAdded,
      })
      .where(eq(addonRequests.id, req.id));
    await audit(user, "addon.approve", {
      entity: "visit",
      entityId: req.visitId,
      summary: `Approved add-on for ${visit?.code}: ${res.testNames.join(", ")} (+${res.amountAdded} on ${res.billCode ?? "bill"})`,
      meta: { requestId: req.id, requestedBy: req.requestedByName },
    });
    await activity(user, "addon_approved", `Added ${res.testNames.join(", ")} to ${visit?.code} on ${req.requestedByName ?? "collector"}'s request`, { entity: "visit", entityId: req.visitId });
    notifyAddonDecided(req, visit?.code ?? "", true);
    refresh(req.jobId ?? undefined, req.visitId);
    revalidatePath("/billing");
    return ok(
      { amountAdded: res.amountAdded },
      `Added to ${visit?.code} · bill ${res.billCode ?? ""} +${res.amountAdded}${res.newSampleTypes.length ? ` · new tube: ${res.newSampleTypes.join(", ")}` : ""}`,
    );
  });
}

// ── Collector app ─────────────────────────────────────────────────────────

const STEP: Partial<Record<JobStatus, JobStatus[]>> = { en_route: ["assigned"], arrived: ["assigned", "en_route"] };

/** On the way / arrived. */
export async function setJobStep(input: { jobId: string; status: "en_route" | "arrived"; lat?: number | null; lng?: number | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await fieldUser();
    const job = await loadJob(user, input.jobId);
    if (!STEP[input.status]?.includes(job.status)) return fail("This job has already moved past that step.");
    await db
      .update(collectionJobs)
      .set({
        status: input.status,
        statusTimes: { ...job.statusTimes, [input.status]: now() },
        ...(input.lat != null && input.lng != null ? { latitude: input.lat, longitude: input.lng } : {}),
        updatedBy: user.id,
      })
      .where(eq(collectionJobs.id, job.id));
    refresh(job.id);
    return ok(undefined, input.status === "en_route" ? "On the way — the lab can see it" : "Marked arrived");
  });
}

/** Draw one tube, optionally sticking a pre-printed barcode label on it. */
export async function collectTube(input: { jobId: string; sampleId: string; barcode?: string | null }): Promise<ActionResult<{ code: string }>> {
  return run(async () => {
    const user = await fieldUser();
    const job = await loadJob(user, input.jobId);
    if (job.status === "delivered" || job.status === "cancelled") return fail(`This job is ${job.status}.`);
    let sample = (await db.select().from(samples).where(and(eq(samples.id, input.sampleId), eq(samples.visitId, job.visitId)))).at(0);
    if (!sample) return fail("Tube not found on this visit.");
    if (input.barcode && input.barcode.trim()) {
      const r = await assignBarcode(user, sample, input.barcode);
      if (!r.ok) return fail(r.error);
      sample = { ...sample, code: r.code };
    }
    if (sample.status === "waiting" || sample.status === "recollection") {
      await markCollected(user, sample, `Collected at ${job.code}`);
    }
    if (job.status === "assigned" || job.status === "en_route") {
      await db.update(collectionJobs).set({ status: "arrived", statusTimes: { ...job.statusTimes, arrived: job.statusTimes.arrived ?? now() } }).where(eq(collectionJobs.id, job.id));
    }
    await audit(user, "sample.collect", { entity: "sample", entityId: sample.id, summary: `Collected ${sample.code} (${sample.sampleTypeName}) at ${job.code}` });
    refresh(job.id, job.visitId);
    return ok({ code: sample.code }, `${sample.sampleTypeName} collected · ${sample.code}`);
  });
}

/** Undo a tube marked collected by mistake (before hand-over). */
export async function undoTube(input: { jobId: string; sampleId: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await fieldUser();
    const job = await loadJob(user, input.jobId);
    if (job.status === "delivered") return fail("Already handed over at the lab.");
    const sample = (await db.select().from(samples).where(and(eq(samples.id, input.sampleId), eq(samples.visitId, job.visitId)))).at(0);
    if (!sample || sample.status !== "collected" || sample.receivedAt) return fail("That tube can't be undone.");
    await db.update(samples).set({ status: "waiting", collectedAt: null, collectedBy: null, collectedByName: null }).where(eq(samples.id, sample.id));
    await recordSampleEvent(sample.id, "collected", "waiting", "Collection undone by collector", user);
    refresh(job.id, job.visitId);
    return ok(undefined, "Tube set back to waiting");
  });
}

/** Done at the house: every tube drawn (or the reason one could not be). */
export async function completeCollection(input: { jobId: string; note?: string | null; lat?: number | null; lng?: number | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await fieldUser();
    const job = await loadJob(user, input.jobId);
    if (job.status === "collected" || job.status === "delivered") return fail("Already completed.");
    if (job.status === "cancelled") return fail("This job is cancelled.");
    const tubes = await db.select().from(samples).where(eq(samples.visitId, job.visitId));
    const missing = tubes.filter((t) => t.status === "waiting" || t.status === "recollection");
    const collectedCount = tubes.filter((t) => t.status === "collected").length;
    if (collectedCount === 0) return fail("Mark at least one tube collected first.");
    if (missing.length > 0 && (!input.note || input.note.trim().length < 3)) {
      return fail(`${missing.map((m) => m.sampleTypeName).join(", ")} not collected — add a note saying why.`);
    }
    const pending = (await db.select({ id: addonRequests.id }).from(addonRequests).where(and(eq(addonRequests.visitId, job.visitId), eq(addonRequests.status, "pending")))).length;
    await db
      .update(collectionJobs)
      .set({
        status: "collected",
        statusTimes: { ...job.statusTimes, collected: now() },
        instructions: input.note?.trim() ? [job.instructions, `Collector: ${input.note.trim()}`].filter(Boolean).join(" · ") : job.instructions,
        ...(input.lat != null && input.lng != null ? { latitude: input.lat, longitude: input.lng } : {}),
        updatedBy: user.id,
      })
      .where(eq(collectionJobs.id, job.id));
    await activity(user, "home_collected", `${job.code}: ${collectedCount} tube${collectedCount === 1 ? "" : "s"} collected${missing.length ? `, ${missing.length} not collected` : ""}`, { entity: "visit", entityId: job.visitId });
    refresh(job.id, job.visitId);
    return ok(undefined, pending ? "Collection complete — an add-on request is still waiting for the front desk" : "Collection complete. Hand the tubes over at the lab.");
  });
}

/**
 * Drop-off at the lab: every completed job the collector is carrying goes on
 * one manifest, which the lab receives by scanning the tubes as usual.
 */
export async function handOverAtLab(): Promise<ActionResult<{ manifestCode: string; jobs: number; tubes: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.FIELD_COLLECT);
    const jobs = await db.select().from(collectionJobs).where(and(eq(collectionJobs.labId, user.labId), eq(collectionJobs.collectorId, user.id), eq(collectionJobs.status, "collected")));
    if (jobs.length === 0) return fail("No completed collections to hand over.");
    const tubes = await db
      .select()
      .from(samples)
      .where(and(inArray(samples.visitId, jobs.map((j) => j.visitId)), eq(samples.status, "collected")));
    const toShip = tubes.filter((t) => !t.receivedAt);
    const code = await nextCode(user.labId, "manifest");
    const [m] = await db
      .insert(sampleManifests)
      .values({ labId: user.labId, code, clientId: null, courierName: `${user.name} (home collection)`, packedAt: new Date(), status: "in_transit", notes: jobs.map((j) => j.code).join(", "), createdBy: user.id })
      .returning({ id: sampleManifests.id });
    if (toShip.length) await db.update(samples).set({ manifestId: m.id }).where(inArray(samples.id, toShip.map((t) => t.id)));
    for (const j of jobs) {
      await db.update(collectionJobs).set({ status: "delivered", manifestId: m.id, statusTimes: { ...j.statusTimes, delivered: now() }, updatedBy: user.id }).where(eq(collectionJobs.id, j.id));
    }
    await audit(user, "homecollection.handover", { entity: "manifest", entityId: m.id, summary: `${user.name} handed over ${jobs.length} collection${jobs.length === 1 ? "" : "s"} (${toShip.length} tubes) on ${code}` });
    await activity(user, "home_handover", `${user.name} handed over ${toShip.length} tube${toShip.length === 1 ? "" : "s"} — receive manifest ${code}`, { entity: "manifest", entityId: m.id });
    notifyManifestArriving(user.labId, { id: m.id, code }, toShip.length, user.name);
    refresh();
    revalidatePath("/receiving");
    return ok({ manifestCode: code, jobs: jobs.length, tubes: toShip.length }, `Handed over on ${code} — ${toShip.length} tube${toShip.length === 1 ? "" : "s"}. The lab will scan them in.`);
  });
}

const addonSchema = z.object({
  jobId: z.string().min(1),
  items: z.array(z.object({ kind: z.enum(["test", "group"]), refId: z.string().min(1) })).min(1, "Pick at least one test").max(30),
  note: z.string().trim().max(300).optional().nullable(),
});

/**
 * The patient wants more tests. The collector can't bill: this goes to the
 * front desk as a request with the price the patient will be charged.
 */
export async function requestAddon(input: z.input<typeof addonSchema>): Promise<ActionResult<{ id: string; total: number }>> {
  return run(async () => {
    const user = await fieldUser();
    const parsed = addonSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the request.");
    const d = parsed.data;
    const job = await loadJob(user, d.jobId);
    if (job.status === "delivered" || job.status === "cancelled") return fail(`This job is ${job.status}.`);
    const visit = (await db.select().from(visits).where(eq(visits.id, job.visitId))).at(0);
    if (!visit) return fail("Visit not found.");
    const ctx = await loadCatalogCtx(user.labId);
    const card = await loadRateCard(user.labId, visit.clientId);
    const have = await db.select({ testId: visitTests.testId }).from(visitTests).where(eq(visitTests.visitId, visit.id));
    const { lines } = expandOrder(ctx, d.items, card, new Set(have.map((h) => h.testId)));
    if (lines.length === 0) return fail("Those tests are already on this visit or no longer offered.");
    const items: AddonItem[] = lines.map((l) => ({ kind: l.kind, refId: l.refId, name: l.label, price: l.lineTotal }));
    const total = Math.round(items.reduce((s, i) => s + i.price, 0) * 100) / 100;
    const [row] = await db
      .insert(addonRequests)
      .values({ labId: user.labId, jobId: job.id, visitId: job.visitId, items, note: d.note || null, status: "pending", requestedBy: user.id, requestedByName: user.name })
      .returning({ id: addonRequests.id });
    await activity(user, "addon_requested", `${user.name} requests ${items.map((i) => i.name).join(", ")} for ${visit.code} (+${total})`, { entity: "visit", entityId: visit.id });
    notifyAddonRequested(user.labId, visit.code, row.id, items.length, user.name);
    refresh(job.id, job.visitId);
    return ok({ id: row.id, total }, "Sent to the front desk for approval");
  });
}

/** Visits waiting for collection without a home-collection job (assign dialog search). */
export async function searchVisitsToAssign(q: string): Promise<ActionResult<{ visitId: string; visitCode: string; patientName: string; phone: string | null; address: string | null }[]>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.HOME_COLLECTION_MANAGE);
    const rows = await unassignedVisits(user.labId, q.trim() || undefined);
    return ok(rows.map((r) => ({ visitId: r.visitId, visitCode: r.visitCode, patientName: r.patientName, phone: r.phone, address: r.address })));
  });
}
