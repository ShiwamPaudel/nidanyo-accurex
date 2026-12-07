import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { reportImages, resultEntries, visitTests } from "@/db/schema";
import { reportImageUrl } from "@/lib/report-images";

/** A panel (CBC…) is one choice, under its own name, rather than one per member test. */
export const imageLabel = sql<string>`coalesce(nullif(${visitTests.groupName}, ''), ${resultEntries.testName})`;

/** A visit's images, and the tests an image can be attached to. */
export async function getVisitImages(labId: string, visitId: string) {
  const [entries, images] = await db.batch([
    db
      .select({ entryId: resultEntries.id, label: imageLabel, status: resultEntries.status })
      .from(resultEntries)
      .leftJoin(visitTests, eq(visitTests.id, resultEntries.visitTestId))
      .where(and(eq(resultEntries.visitId, visitId), eq(resultEntries.labId, labId)))
      .orderBy(asc(imageLabel), asc(resultEntries.id)),
    db.select().from(reportImages).where(and(eq(reportImages.visitId, visitId), eq(reportImages.labId, labId))).orderBy(asc(reportImages.createdAt)),
  ]);
  const all = entries.map((e) => ({ entryId: e.entryId, label: e.label, approved: e.status === "approved" || e.status === "dispatched" }));
  return {
    tests: all.filter((t, i) => all.findIndex((x) => x.label === t.label) === i),
    images: images.flatMap((img) => {
      const test = all.find((t) => t.entryId === img.resultEntryId);
      return test ? [{ id: img.id, url: reportImageUrl(img.storageKey), label: test.label, approved: test.approved }] : [];
    }),
  };
}
export type VisitImages = Awaited<ReturnType<typeof getVisitImages>>;
