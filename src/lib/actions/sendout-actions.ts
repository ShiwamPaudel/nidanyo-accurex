"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { sendouts, partnerLabs, resultEntries } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { nextCode } from "@/lib/numbering";
import { sendoutCandidates } from "@/lib/queries/sendouts";

const refresh = () => {
  revalidatePath("/sendouts");
  revalidatePath("/results");
};

export async function findSendoutCandidates(visitCode: string) {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SENDOUT_MANAGE);
    const r = await sendoutCandidates(user.labId, visitCode);
    if (!r) return fail(`No visit ${visitCode.trim().toUpperCase()} found.`);
    if (r.tests.length === 0) return fail(`${r.visitCode} has no pending tests to send out.`);
    return ok(r);
  });
}

export async function createSendouts(input: { resultEntryIds: string[]; partnerLabId: string; cost: number; trackingNo?: string | null; sendNow: boolean }): Promise<ActionResult<{ n: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SENDOUT_MANAGE);
    if (input.resultEntryIds.length === 0) return fail("Pick at least one test.");
    const partner = (await db.select().from(partnerLabs).where(and(eq(partnerLabs.id, input.partnerLabId), eq(partnerLabs.labId, user.labId)))).at(0);
    if (!partner) return fail("Pick a partner lab.");
    const now = new Date();
    let n = 0;
    for (const id of input.resultEntryIds) {
      const e = (await db.select().from(resultEntries).where(and(eq(resultEntries.id, id), eq(resultEntries.labId, user.labId)))).at(0);
      if (!e) continue;
      const code = await nextCode(user.labId, "sendout");
      await db.insert(sendouts).values({
        labId: user.labId,
        code,
        visitId: e.visitId,
        resultEntryId: e.id,
        testName: e.testName,
        partnerLabId: partner.id,
        partnerLabName: partner.name,
        status: input.sendNow ? "sent" : "to_send",
        trackingNo: input.trackingNo || null,
        cost: input.cost || 0,
        sentAt: input.sendNow ? now : null,
        expectedAt: new Date(now.getTime() + partner.turnaroundDays * 86400_000),
        createdBy: user.id,
      });
      n++;
    }
    await audit(user, "sendout.create", { summary: `Referred ${n} test${n === 1 ? "" : "s"} to ${partner.name}` });
    await activity(user, "sendout", `Referred ${n} test${n === 1 ? "" : "s"} to ${partner.name}`);
    refresh();
    return ok({ n }, `${n} send-out${n === 1 ? "" : "s"} created`);
  });
}

export async function updateSendout(input: { id: string; action: "sent" | "received" | "cancelled"; trackingNo?: string | null }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SENDOUT_MANAGE);
    const s = (await db.select().from(sendouts).where(and(eq(sendouts.id, input.id), eq(sendouts.labId, user.labId)))).at(0);
    if (!s) return fail("Send-out not found.");
    const now = new Date();
    if (input.action === "sent") {
      const partner = (await db.select().from(partnerLabs).where(eq(partnerLabs.id, s.partnerLabId))).at(0);
      await db.update(sendouts).set({ status: "sent", sentAt: now, trackingNo: input.trackingNo || s.trackingNo, expectedAt: new Date(now.getTime() + (partner?.turnaroundDays ?? 3) * 86400_000), updatedBy: user.id }).where(eq(sendouts.id, s.id));
    } else if (input.action === "received") {
      await db.update(sendouts).set({ status: "received", receivedAt: now, updatedBy: user.id }).where(eq(sendouts.id, s.id));
      await db.update(resultEntries).set({ resultSource: "sendout" }).where(eq(resultEntries.id, s.resultEntryId));
    } else {
      await db.update(sendouts).set({ status: "cancelled", updatedBy: user.id }).where(eq(sendouts.id, s.id));
    }
    await audit(user, `sendout.${input.action}`, { entity: "sendout", entityId: s.id, summary: `${s.code} ${s.testName} → ${input.action}` });
    refresh();
    return ok(undefined, input.action === "received" ? "Marked received — enter the result on the visit" : input.action === "sent" ? "Marked as sent" : "Send-out cancelled");
  });
}

export async function savePartnerLab(input: { id?: string | null; name: string; contact?: string | null; phone?: string | null; turnaroundDays: number }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SENDOUT_MANAGE);
    if (!input.name || input.name.trim().length < 2) return fail("Enter the partner lab's name.");
    const values = { name: input.name.trim(), contact: input.contact || null, phone: input.phone || null, turnaroundDays: Math.max(0, Math.round(input.turnaroundDays || 0)) };
    if (input.id) await db.update(partnerLabs).set(values).where(and(eq(partnerLabs.id, input.id), eq(partnerLabs.labId, user.labId)));
    else await db.insert(partnerLabs).values({ ...values, labId: user.labId });
    refresh();
    return ok(undefined, input.id ? "Partner lab updated" : "Partner lab added");
  });
}
