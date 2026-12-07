import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { collectionJobs, users } from "@/db/schema";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { fmtDate, fmtTime } from "@/lib/datetime";
import { push, usersWithPermission } from "@/lib/push";

/**
 * Every push notification the lab sends, in one place. See push.ts for the
 * privacy rule: codes and counts only, never patient details.
 */

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// ── Home collection ───────────────────────────────────────────────────────

type Job = { id: string; code: string; scheduledAt: Date };

/** Collector: a new job, or one whose time / place / instructions changed. */
export function notifyJobAssigned(job: Job, collectorId: string, changed = false) {
  push(
    {
      title: `${changed ? "Collection changed" : "New collection"} · ${job.code}`,
      body: `${fmtDate(job.scheduledAt)}, ${fmtTime(job.scheduledAt)}. Tap for the details.`,
      url: `/m/jobs/${job.id}`,
      tag: `job-${job.id}`,
      urgent: true,
    },
    async () => [collectorId],
  );
}

/** Collector: this job is no longer theirs. */
export function notifyJobRemoved(job: Pick<Job, "id" | "code">, collectorId: string | null, why: "cancelled" | "reassigned") {
  push(
    {
      title: why === "cancelled" ? `Collection cancelled · ${job.code}` : `Collection reassigned · ${job.code}`,
      body: why === "cancelled" ? "You don't need to go." : "Another collector has taken this one.",
      url: "/m",
      tag: `job-${job.id}`,
      urgent: true,
    },
    async () => [collectorId],
  );
}

/** Collector: the visit behind an open job was cancelled at the desk. */
export function notifyVisitCancelled(visitId: string, visitCode: string) {
  push({ title: `Visit cancelled · ${visitCode}`, body: "You don't need to collect this one.", url: "/m", tag: `visit-cancelled-${visitId}`, urgent: true }, async () => {
    const jobs = await db
      .select({ collectorId: collectionJobs.collectorId })
      .from(collectionJobs)
      .where(and(eq(collectionJobs.visitId, visitId), inArray(collectionJobs.status, ["assigned", "en_route", "arrived"])));
    return jobs.map((j) => j.collectorId);
  });
}

/** Front desk: the collector is at the patient and needs an answer. */
export function notifyAddonRequested(labId: string, visitCode: string, requestId: string, items: number, collectorName: string) {
  push(
    { title: `Extra tests requested · ${visitCode}`, body: `${collectorName} is asking for ${plural(items, "extra test")}. Please approve or decline.`, url: "/home-collection", tag: `addon-${requestId}`, urgent: true },
    () => usersWithPermission(labId, PERMISSIONS.HOME_COLLECTION_MANAGE),
  );
}

/** Collector: the desk's answer. */
export function notifyAddonDecided(req: { id: string; jobId: string | null; requestedBy: string | null }, visitCode: string, approved: boolean) {
  push(
    {
      title: `Extra tests ${approved ? "approved" : "declined"} · ${visitCode}`,
      body: approved ? "Check the job for any new tubes to collect." : "Tap to see the desk's note.",
      url: req.jobId ? `/m/jobs/${req.jobId}` : "/m",
      tag: `addon-${req.id}`,
      urgent: true,
    },
    async () => [req.requestedBy],
  );
}

// ── Samples ───────────────────────────────────────────────────────────────

/** Sample receiving: a box is on its way / at the counter. */
export function notifyManifestArriving(labId: string, manifest: { id: string; code: string }, tubes: number, from: string) {
  push({ title: `Samples to receive · ${manifest.code}`, body: `${plural(tubes, "tube")} from ${from}.`, url: `/receiving/${manifest.id}`, tag: `manifest-${manifest.id}` }, () =>
    usersWithPermission(labId, PERMISSIONS.SAMPLE_RECEIVE),
  );
}

/** A tube was rejected: the collector who drew it, and the draw room. */
export function notifyRecollection(labId: string, sample: { id: string; code: string; visitId: string }) {
  const base = { title: `Recollection needed · ${sample.code}`, body: "The tube was rejected. Tap for the reason.", urgent: true };
  const latestJob = async () =>
    (
      await db
        .select({ id: collectionJobs.id, collectorId: collectionJobs.collectorId })
        .from(collectionJobs)
        .where(and(eq(collectionJobs.visitId, sample.visitId), ne(collectionJobs.status, "cancelled")))
        .orderBy(desc(collectionJobs.createdAt))
        .limit(1)
    ).at(0);
  push({ ...base, url: "/m", tag: `recollect-${sample.id}` }, async () => [(await latestJob())?.collectorId]);
  push({ ...base, url: "/sample-collection", tag: `recollect-${sample.id}` }, async () => {
    const [ids, job] = await Promise.all([usersWithPermission(labId, PERMISSIONS.SAMPLE_MANAGE), latestJob()]);
    return ids.filter((id) => id !== job?.collectorId);
  });
}

/** Draw room: an urgent patient has been registered. */
export function notifyUrgentVisit(labId: string, visit: { id: string; code: string }) {
  push({ title: `URGENT visit · ${visit.code}`, body: "Samples are waiting to be collected.", url: "/sample-collection", tag: `urgent-${visit.id}`, urgent: true }, () =>
    usersWithPermission(labId, PERMISSIONS.SAMPLE_MANAGE),
  );
}

// ── Results & reports ─────────────────────────────────────────────────────

type Visit = { id: string; code: string; labId: string; priority?: string | null };

/** Pathologist: results are waiting for approval. */
export function notifyApprovalNeeded(visit: Visit, tests: number) {
  const urgent = visit.priority === "urgent";
  push({ title: `${urgent ? "URGENT approval" : "Approval needed"} · ${visit.code}`, body: `${plural(tests, "test")} ready to review.`, url: `/approval/${visit.id}`, tag: `approval-${visit.id}`, urgent }, () =>
    usersWithPermission(visit.labId, PERMISSIONS.APPROVAL_ACT),
  );
}

/** Pathologist and bench: a result has just come in at a critical level. */
export function notifyCritical(visit: Visit, tests: number) {
  push(
    { title: `Critical result · ${visit.code}`, body: `${plural(tests, "test")} at a critical level. The clinician must be called.`, url: `/visits/${visit.id}`, tag: `critical-${visit.id}`, urgent: true },
    () => usersWithPermission(visit.labId, PERMISSIONS.CRITICAL_LOG),
  );
}

/** Technician who entered the results (or the whole bench, if an analyzer did). */
export function notifySentBack(visit: Visit, tests: number, enteredBy: (string | null)[]) {
  push({ title: `Correction needed · ${visit.code}`, body: `${plural(tests, "test")} sent back. Tap for the reason.`, url: `/results/${visit.id}`, tag: `correction-${visit.id}`, urgent: true }, async () => {
    const ids = [...new Set(enteredBy.filter((id): id is string => !!id))];
    const active = ids.length ? await db.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), eq(users.isActive, true))) : [];
    return active.length ? active.map((u) => u.id) : usersWithPermission(visit.labId, PERMISSIONS.RESULT_ENTER);
  });
}

/** Dispatch: fully approved and paid, ready to hand over. */
export function notifyReportReady(visit: Visit) {
  push({ title: `Report ready · ${visit.code}`, body: "Approved and cleared for dispatch.", url: "/dispatch", tag: `report-${visit.id}` }, () => usersWithPermission(visit.labId, PERMISSIONS.DISPATCH_ACT));
}

// ── Quality & stock ───────────────────────────────────────────────────────

export function notifyQcRejected(labId: string, materialId: string, label: string) {
  push({ title: `QC failed · ${label}`, body: "Patient results for this test are on hold until a control passes.", url: "/qc", tag: `qc-${materialId}`, urgent: true }, () =>
    usersWithPermission(labId, PERMISSIONS.QC_MANAGE),
  );
}

export function notifyLowStock(labId: string, itemId: string, itemName: string) {
  push({ title: "Low stock", body: `${itemName} is at or below its reorder level.`, url: "/inventory", tag: `stock-${itemId}` }, () => usersWithPermission(labId, PERMISSIONS.INVENTORY_MANAGE));
}
