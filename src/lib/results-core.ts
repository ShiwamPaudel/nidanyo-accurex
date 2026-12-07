import "server-only";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { resultEntries, resultValues, resultVersions, visitTests, visits, tests, testParameters } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { ActionResult, ok, fail } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { notifyApprovalNeeded, notifyCritical } from "@/lib/notify";
import { computeFlag, isAbnormal, isCritical, refRangeText, type ResultFlag } from "@/lib/result-flags";
import { qcHeldTests } from "@/lib/qc-hold";
import { isSpecialKind, SPECIAL_KEY_FIELD } from "@/lib/special-results";

export interface ResultValueInput {
  parameterId: string | null;
  label: string;
  value: string; // raw entered value
  /** Culture / histopathology rows carry their own unit, marker and flag. */
  unit?: string | null;
  refText?: string | null;
  flag?: ResultFlag;
  /** Instrument flags / comment kept with the value (analyzer interface). */
  remarks?: string | null;
}
export interface ResultEntryInput {
  entryId: string;
  technicianRemarks?: string | null;
  values: ResultValueInput[];
}

/**
 * Save result values for a visit as `user` (a signed-in technician, or the
 * analyzer interface acting for its analyzer). mode 'draft' keeps the results
 * editable; 'submit' sends tests with a value for approval.
 */
export async function saveResultsAs(user: SessionUser, input: { visitId: string; entries: ResultEntryInput[]; mode: "draft" | "submit" }): Promise<ActionResult<{ submitted: number; drafted: number }>> {
    const visit = (await db.select().from(visits).where(and(eq(visits.id, input.visitId), eq(visits.labId, user.labId)))).at(0);
    if (!visit) return fail("Visit not found.");

    const entryIds = input.entries.map((e) => e.entryId);
    if (entryIds.length === 0) return fail("Nothing to save.");
    const entries = await db.select().from(resultEntries).where(and(inArray(resultEntries.id, entryIds), eq(resultEntries.labId, user.labId)));
    const entryById = new Map(entries.map((e) => [e.id, e]));

    const testIds = [...new Set(entries.map((e) => e.testId))];
    const testRows = await db.select().from(tests).where(inArray(tests.id, testIds));
    const testById = new Map(testRows.map((t) => [t.id, t]));
    const paramRows = await db.select().from(testParameters).where(inArray(testParameters.testId, testIds));
    const paramById = new Map(paramRows.map((p) => [p.id, p]));

    // Failed QC holds patient results: a test whose control was rejected stays
    // a draft until a passing control run is entered.
    const qcHeld = input.mode === "submit" ? await qcHeldTests(user.labId, testIds) : new Map<string, string>();
    const heldNames: string[] = [];

    let touched = 0;
    let newCriticals = 0; // tests that were not critical before this save
    let submittedCount = 0; // tests actually sent for approval (had a value)
    let draftedCount = 0; // tests left as draft during a submit (still empty)
    for (const e of input.entries) {
      const entry = entryById.get(e.entryId);
      if (!entry) continue;
      if (entry.status === "approved" || entry.status === "dispatched") continue; // locked

      const test = testById.get(entry.testId);
      const special = isSpecialKind(test?.resultType) ? test!.resultType as "culture" | "histopathology" : null;
      let entryAbnormal = false;
      let entryCritical = false;

      // Replace existing values.
      await db.delete(resultValues).where(eq(resultValues.resultEntryId, e.entryId));

      let order = 0;
      let anyValue = false;
      for (const v of e.values) {
        const raw = (v.value ?? "").trim();
        const param = v.parameterId ? paramById.get(v.parameterId) : null;
        const ref = param
          ? { refLow: param.refLow, refHigh: param.refHigh, criticalLow: param.criticalLow, criticalHigh: param.criticalHigh, refRangeText: param.refRangeText }
          : { refLow: test?.refLow, refHigh: test?.refHigh, criticalLow: test?.criticalLow, criticalHigh: test?.criticalHigh, refRangeText: test?.refRangeText };
        const unit = param?.unit ?? test?.unit ?? null;
        const num = raw === "" ? null : Number(raw);
        const isNumeric = num != null && !Number.isNaN(num);
        let flag: ResultFlag = "normal";
        if (isNumeric && !special) flag = computeFlag(num, ref);
        if (special && v.flag) flag = v.flag;
        if (raw !== "" && (!special || v.label === SPECIAL_KEY_FIELD[special])) anyValue = true;
        if (isAbnormal(flag)) entryAbnormal = true;
        if (isCritical(flag)) entryCritical = true;

        await db.insert(resultValues).values({
          resultEntryId: e.entryId,
          parameterId: v.parameterId,
          label: v.label,
          valueText: raw || null,
          valueNum: isNumeric && !special ? num : null,
          unit: special ? v.unit ?? null : unit,
          refText: special ? v.refText ?? null : refRangeText(ref),
          refLow: special ? null : ref.refLow ?? null,
          refHigh: special ? null : ref.refHigh ?? null,
          flag,
          remarks: v.remarks ?? null,
          displayOrder: order++,
        });
      }

      if (entryCritical && !entry.hasCritical) newCriticals++;

      // On submit, only tests that actually have a value are sent for approval;
      // an empty test is kept as a draft so the technician can submit the ready
      // tests now and finish the rest later. (Draft mode never submits anything.)
      const held = qcHeld.get(entry.testId);
      if (input.mode === "submit" && anyValue && held) heldNames.push(`${entry.testName} (QC failed: ${held})`);
      const submitThis = input.mode === "submit" && anyValue && !held;
      const newStatus = submitThis ? "submitted" : "draft";
      const version = submitThis ? entry.version + 1 : entry.version;

      await db
        .update(resultEntries)
        .set({
          status: newStatus,
          hasAbnormal: entryAbnormal,
          hasCritical: entryCritical,
          technicianRemarks: e.technicianRemarks ?? null,
          enteredBy: user.id,
          enteredByName: user.name,
          submittedAt: submitThis ? new Date() : entry.submittedAt,
          correctionNote: submitThis ? null : entry.correctionNote,
          version,
        })
        .where(eq(resultEntries.id, e.entryId));

      // Per-test status
      await db
        .update(visitTests)
        .set({ status: submitThis ? "result_submitted" : "result_draft" })
        .where(eq(visitTests.id, entry.visitTestId));

      // Snapshot on submit
      if (submitThis) {
        const snap = await db.select().from(resultValues).where(eq(resultValues.resultEntryId, e.entryId));
        await db.insert(resultVersions).values({ resultEntryId: e.entryId, version, snapshot: snap, reason: "Submitted for approval", actorId: user.id, actorName: user.name });
      }
      if (submitThis) submittedCount++;
      else if (input.mode === "submit") draftedCount++;
      touched++;
    }

    // Advance visit status.
    if (input.mode === "submit") {
      const remaining = await db
        .select({ n: resultEntries.id })
        .from(resultEntries)
        .where(and(eq(resultEntries.visitId, input.visitId), inArray(resultEntries.status, ["pending", "draft", "correction_required"] as never)));
      const newVisitStatus = remaining.length === 0 ? "awaiting_approval" : "result_pending";
      await db.update(visits).set({ status: newVisitStatus }).where(eq(visits.id, input.visitId));
    } else if (visit.status === "in_progress" || visit.status === "sample_pending") {
      await db.update(visits).set({ status: "result_pending" }).where(eq(visits.id, input.visitId));
    }

    await audit(user, "result.save", { entity: "visit", entityId: input.visitId, summary: `${input.mode === "submit" ? "Submitted" : "Saved draft"} results for ${visit.code} (${touched} test${touched > 1 ? "s" : ""})` });
    if (input.mode === "submit") await activity(user, "result_submitted", `Submitted results for ${visit.code}`, { entity: "visit", entityId: input.visitId });

    if (newCriticals > 0) notifyCritical(visit, newCriticals);
    if (submittedCount > 0) notifyApprovalNeeded(visit, submittedCount);

    revalidatePath("/results");
    revalidatePath("/approval");
    revalidatePath("/reports");
    revalidatePath(`/results/${input.visitId}`);

    let message: string;
    if (input.mode !== "submit") {
      message = "Draft saved";
    } else if (heldNames.length > 0) {
      message = submittedCount > 0
        ? `${submittedCount} sent for approval · held by QC: ${heldNames.join(", ")}`
        : `Held — QC failed for ${heldNames.join(", ")}. Results stay as draft until a control passes.`;
    } else if (draftedCount > 0) {
      // Partial submit: some tests went for approval, the empty ones stay draft.
      message = `${submittedCount} test${submittedCount === 1 ? "" : "s"} sent for approval · ${draftedCount} kept as draft`;
    } else {
      message = "Results submitted for approval";
    }
    return ok({ submitted: submittedCount, drafted: draftedCount }, message);
}
