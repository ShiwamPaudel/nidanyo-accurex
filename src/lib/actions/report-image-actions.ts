"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { reportImages, resultEntries, visitTests, visits } from "@/db/schema";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";
import { hasAny, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { storage } from "@/lib/storage";
import { reportImageUrl } from "@/lib/report-images";
import { imageLabel, type VisitImages } from "@/lib/queries/report-images";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PER_VISIT = 10;

/** The real type, from the file's own bytes. */
function imageType(b: Buffer) {
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

async function signedIn() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Your session has expired. Please sign in again.");
  return user;
}

const isApproved = (status: string) => status === "approved" || status === "dispatched";

/** The bench may change images until the test is approved; after that, only an approver. */
function whyNot(user: SessionUser, status: string) {
  if (hasPermission(user, PERMISSIONS.APPROVAL_ACT)) return null;
  if (!hasAny(user, [PERMISSIONS.RESULT_ENTER])) return "You do not have permission to change report images.";
  return isApproved(status) ? "This test is already approved. Only someone who approves results can change its images." : null;
}

/** Attach an image to a test. It prints on its own page after the report once the test is approved. */
export async function addReportImage(formData: FormData): Promise<ActionResult<VisitImages["images"][number]>> {
  return run(async () => {
    const user = await signedIn();
    const entryId = String(formData.get("entryId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return fail("Please choose an image.");
    if (file.size > MAX_BYTES) return fail("That image is too large (max 4 MB).");

    const entry = (
      await db
        .select({ id: resultEntries.id, visitId: resultEntries.visitId, status: resultEntries.status, label: imageLabel, visitCode: visits.code, visitStatus: visits.status })
        .from(resultEntries)
        .innerJoin(visits, eq(visits.id, resultEntries.visitId))
        .leftJoin(visitTests, eq(visitTests.id, resultEntries.visitTestId))
        .where(and(eq(resultEntries.id, entryId), eq(resultEntries.labId, user.labId)))
    ).at(0);
    if (!entry) return fail("Please choose a test.");
    if (entry.visitStatus === "cancelled") return fail("This visit is cancelled.");
    const blocked = whyNot(user, entry.status);
    if (blocked) return fail(blocked);

    const existing = await db.select({ id: reportImages.id }).from(reportImages).where(eq(reportImages.visitId, entry.visitId));
    if (existing.length >= MAX_PER_VISIT) return fail(`A report can carry at most ${MAX_PER_VISIT} images.`);

    const data = Buffer.from(await file.arrayBuffer());
    const contentType = imageType(data);
    if (!contentType) return fail("Please upload a JPG, PNG or WebP image.");

    const { key } = await storage.save({ data, contentType, kind: "report-image" });
    const [row] = await db
      .insert(reportImages)
      .values({ labId: user.labId, visitId: entry.visitId, resultEntryId: entry.id, storageKey: key, size: data.length, createdBy: user.id })
      .returning({ id: reportImages.id });
    await audit(user, "report_image.add", { entity: "visit", entityId: entry.visitId, summary: `Added an image to ${entry.label} on ${entry.visitCode}` });
    return ok({ id: row.id, url: reportImageUrl(key), label: entry.label, approved: isApproved(entry.status) }, "Image added");
  });
}

export async function removeReportImage(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await signedIn();
    const img = (
      await db
        .select({ id: reportImages.id, key: reportImages.storageKey, visitId: reportImages.visitId, status: resultEntries.status, label: imageLabel, visitCode: visits.code })
        .from(reportImages)
        .innerJoin(visits, eq(visits.id, reportImages.visitId))
        .innerJoin(resultEntries, eq(resultEntries.id, reportImages.resultEntryId))
        .leftJoin(visitTests, eq(visitTests.id, resultEntries.visitTestId))
        .where(and(eq(reportImages.id, id), eq(reportImages.labId, user.labId)))
    ).at(0);
    if (!img) return fail("Image not found.");
    const blocked = whyNot(user, img.status);
    if (blocked) return fail(blocked);

    await db.delete(reportImages).where(eq(reportImages.id, img.id));
    await storage.remove(img.key).catch((err) => console.error("[report image] file not deleted", err));
    await audit(user, "report_image.remove", { entity: "visit", entityId: img.visitId, summary: `Removed an image from ${img.label} on ${img.visitCode}` });
    return ok(undefined, "Image removed");
  });
}
