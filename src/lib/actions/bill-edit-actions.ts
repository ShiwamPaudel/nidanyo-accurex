"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import {
  billItems, bills, histoCases, paymentModes, payments, patients, reportImages, resultEntries, resultValues, sampleEvents, samples, sendouts, testGroups, visitTests, visits,
} from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { nextCode } from "@/lib/numbering";
import { recomputeBill, round2 } from "@/lib/billing-engine";
import { ACCOUNT_LABEL, accountOfCategory, getBalances, postCash } from "@/lib/accounts";
import { activateReportLinkIfReady } from "@/lib/report-engine";
import { maybeAdvanceVisit } from "@/lib/sample-core";

/**
 * Take one line (a test or a profile) off an issued bill, e.g. a test billed
 * by mistake. Allowed only while nothing has been entered for its tests. The
 * line stays on record, marked removed; its tests are cancelled; the bill is
 * worked out again keeping the same discount rate; money paid above the new
 * total is handed back from Cash or Bank.
 */
export async function removeBillLine(input: { billItemId: string; reason: string; refundModeId?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.VISIT_CANCEL);
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3) return fail("Give a reason for taking it off.");

    const item = (await db.select().from(billItems).where(eq(billItems.id, input.billItemId))).at(0);
    if (!item) return fail("That bill line was not found.");
    const bill = (await db.select().from(bills).where(and(eq(bills.id, item.billId), eq(bills.labId, user.labId)))).at(0);
    if (!bill) return fail("Bill not found.");
    const visit = (await db.select().from(visits).where(eq(visits.id, bill.visitId))).at(0);
    if (!visit) return fail("Visit not found.");
    if (bill.status === "cancelled" || visit.status === "cancelled") return fail("This visit is cancelled.");
    if (visit.status === "dispatched") return fail("The report has gone out. This bill can't be changed.");
    if (item.status === "removed") return fail("That line is already off the bill.");
    const active = await db.select({ id: billItems.id }).from(billItems).where(and(eq(billItems.billId, bill.id), eq(billItems.status, "active")));
    if (active.length <= 1) return fail("This is the only item on the bill. Cancel the visit instead.");
    if (!item.refId) return fail("This line can't be taken off on its own. Cancel the visit instead.");

    // The visit's tests that came from this line.
    let tests: (typeof visitTests.$inferSelect)[];
    if (item.kind === "test") {
      tests = await db.select().from(visitTests).where(and(eq(visitTests.visitId, visit.id), eq(visitTests.testId, item.refId), isNull(visitTests.groupId), ne(visitTests.status, "cancelled")));
    } else {
      const group = (await db.select({ kind: testGroups.kind }).from(testGroups).where(eq(testGroups.id, item.refId))).at(0);
      if (!group || group.kind === "package") return fail("A package can't be taken off on its own. Cancel the visit instead.");
      tests = await db.select().from(visitTests).where(and(eq(visitTests.visitId, visit.id), eq(visitTests.groupId, item.refId), ne(visitTests.status, "cancelled")));
    }

    // Nothing may have been done on them: only empty "pending" placeholders.
    const vtIds = tests.map((t) => t.id);
    const entries = vtIds.length ? await db.select().from(resultEntries).where(inArray(resultEntries.visitTestId, vtIds)) : [];
    const entryIds = entries.map((e) => e.id);
    const started = entries.find((e) => e.status !== "pending");
    if (started) return fail(`${started.testName} already has results. It can't be taken off.`);
    if (entryIds.length) {
      const [vals, imgs, histo, outs] = await Promise.all([
        db.select({ id: resultValues.id }).from(resultValues).where(inArray(resultValues.resultEntryId, entryIds)).limit(1),
        db.select({ id: reportImages.id }).from(reportImages).where(inArray(reportImages.resultEntryId, entryIds)).limit(1),
        db.select({ id: histoCases.id }).from(histoCases).where(inArray(histoCases.resultEntryId, entryIds)).limit(1),
        db.select({ id: sendouts.id }).from(sendouts).where(inArray(sendouts.resultEntryId, entryIds)).limit(1),
      ]);
      if (vals.length || imgs.length) return fail("Results were already typed for this. It can't be taken off.");
      if (histo.length) return fail("A histopathology case is open for this test. Close it there first.");
      if (outs.length) return fail("This test was sent out to a partner lab. It can't be taken off.");
    }

    // New totals, keeping the same discount rate.
    const oldSub = bill.subtotal;
    const newSub = round2(Math.max(0, oldSub - item.lineTotal));
    const newDisc = oldSub > 0 ? round2((bill.discountAmount * newSub) / oldSub) : 0;
    const taxable = round2(Math.max(0, newSub - newDisc));
    const taxAmount = round2((taxable * bill.taxPercent) / 100);
    const grandTotal = round2(taxable + taxAmount);
    const refund = round2(Math.max(0, bill.paidAmount - grandTotal));

    let mode: typeof paymentModes.$inferSelect | undefined;
    if (refund > 0) {
      if (bill.clientId) return fail("The client has already paid more than the new total. Settle it in Client Accounts first.");
      if (!input.refundModeId) return fail(`${refund.toFixed(2)} has to be handed back. Choose Cash or Bank.`);
      mode = (await db.select().from(paymentModes).where(and(eq(paymentModes.id, input.refundModeId), eq(paymentModes.labId, user.labId)))).at(0);
      if (!mode) return fail("Choose how the money is handed back.");
      const account = accountOfCategory(mode.category);
      const balances = await getBalances(user.labId);
      if (balances[account] < refund) return fail(`${ACCOUNT_LABEL[account]} has only ${balances[account].toFixed(2)}. Hand it back from the other account.`);
    }

    await db.batch([
      db.update(billItems).set({ status: "removed", removedReason: reason, removedAt: new Date(), removedByName: user.name }).where(eq(billItems.id, item.id)),
      db.update(bills).set({ subtotal: newSub, discountAmount: newDisc, taxAmount, grandTotal, updatedBy: user.id }).where(eq(bills.id, bill.id)),
      ...(vtIds.length ? [db.update(visitTests).set({ status: "cancelled" }).where(inArray(visitTests.id, vtIds))] : []),
      // Empty placeholders only (checked above): nothing typed, nothing approved.
      ...(entryIds.length ? [db.delete(resultEntries).where(inArray(resultEntries.id, entryIds))] : []),
    ]);

    if (refund > 0 && mode) {
      const pt = (await db.select({ fullName: patients.fullName }).from(patients).where(eq(patients.id, bill.patientId))).at(0);
      const code = await nextCode(user.labId, "payment");
      const [pay] = await db
        .insert(payments)
        .values({ labId: user.labId, code, billId: bill.id, patientId: bill.patientId, amount: refund, modeId: mode.id, mode: mode.name, kind: "refund", remarks: `${item.label} taken off: ${reason}`, receivedBy: user.id, receivedByName: user.name })
        .returning({ id: payments.id });
      await postCash(user, [{ account: accountOfCategory(mode.category), type: "refund", amount: -refund, party: pt?.fullName ?? "Patient", note: `${item.label} taken off bill ${bill.code}`, refType: "payment", refId: pay.id, refCode: code }]);
    }
    await recomputeBill(bill.id);

    // A tube that was never collected and now has no tests goes away.
    const typeIds = [...new Set(tests.map((t) => t.sampleTypeId).filter(Boolean))] as string[];
    for (const typeId of typeIds) {
      const still = await db.select({ id: visitTests.id }).from(visitTests).where(and(eq(visitTests.visitId, visit.id), eq(visitTests.sampleTypeId, typeId), ne(visitTests.status, "cancelled"))).limit(1);
      if (still.length) continue;
      const tubes = await db.select().from(samples).where(and(eq(samples.visitId, visit.id), eq(samples.sampleTypeId, typeId), eq(samples.status, "waiting")));
      for (const tube of tubes) {
        const events = await db.select({ id: sampleEvents.id }).from(sampleEvents).where(eq(sampleEvents.sampleId, tube.id)).limit(1);
        const used = await db.select({ id: resultEntries.id }).from(resultEntries).where(eq(resultEntries.sampleId, tube.id)).limit(1);
        if (!events.length && !used.length) await db.delete(samples).where(eq(samples.id, tube.id));
      }
    }

    // If every test left is approved, the visit is done and the report can go out.
    const open = await db.select({ id: resultEntries.id }).from(resultEntries).where(and(eq(resultEntries.visitId, visit.id), inArray(resultEntries.status, ["pending", "draft", "submitted", "correction_required"] as never))).limit(1);
    const approved = await db.select({ id: resultEntries.id }).from(resultEntries).where(and(eq(resultEntries.visitId, visit.id), eq(resultEntries.status, "approved"))).limit(1);
    if (!open.length && approved.length && visit.status !== "approved") await db.update(visits).set({ status: "approved" }).where(eq(visits.id, visit.id));
    else await maybeAdvanceVisit(visit.id);
    await activateReportLinkIfReady(visit.id);

    const summary = `Took ${item.label} off bill ${bill.code} (${item.lineTotal.toFixed(2)}): ${reason}${refund > 0 ? `; handed back ${refund.toFixed(2)} by ${mode?.name}` : ""}`;
    await audit(user, "bill.remove_line", { entity: "bill", entityId: bill.id, summary, meta: { line: item.label, amount: item.lineTotal, refund, newTotal: grandTotal } });
    await activity(user, "bill_line_removed", summary, { entity: "visit", entityId: visit.id });

    for (const p of [`/visits/${visit.id}`, "/billing", "/dues", "/results", "/sample-collection", "/transactions", "/accounts"]) revalidatePath(p);
    return ok(undefined, refund > 0 ? `${item.label} taken off. Hand back ${refund.toFixed(2)} (${mode?.name}).` : `${item.label} taken off. New total ${grandTotal.toFixed(2)}.`);
  });
}
