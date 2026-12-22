"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { registerHistoCases } from "@/lib/histo";
import { newId } from "@/db/schema/_shared";
import {
  visits,
  visitTests,
  bills,
  billItems,
  payments,
  patients,
  sampleTypes,
  samples,
  resultEntries,
  paymentModes,
  labSettings,
  clients,
  users,
  collectionJobs,
  referringDoctors,
} from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { nextCode } from "@/lib/numbering";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { notifyJobAssigned, notifyJobRemoved, notifyUrgentVisit } from "@/lib/notify";
import { recomputeBill, round2 } from "@/lib/billing-engine";
import { discountLimitOf, discountOverLimit } from "@/lib/discount-limit";
import { postPatientPayment, postBillRefund } from "@/lib/accounts";
import { ensureReportLink, activateReportLinkIfReady } from "@/lib/report-engine";
import { loadCatalogCtx, expandOrder, isReportable } from "@/lib/catalog-expand";
import { loadRateCard } from "@/lib/pricing";
import { appendToVisit } from "@/lib/visit-tests";
import { newVisitSchema, paymentSchema, cancelVisitSchema, type NewVisitInput, type PaymentInput } from "@/lib/validators/billing";

/** Create a visit with its bill, expanding groups into individual tests + samples + result stubs. */
export async function createVisitWithBill(input: NewVisitInput): Promise<ActionResult<{ visitId: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.VISIT_CREATE);
    const parsed = newVisitSchema.safeParse(input);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0] ?? "items")] = i.message;
      return fail(parsed.error.issues[0]?.message ?? "Please check the form.", fe);
    }
    const d = parsed.data;

    // A doctor picked from the list is linked by id, so commission follows the
    // doctor even if the name is later corrected. A typed name stays text only.
    const doctor = d.referringDoctorId
      ? (await db.select().from(referringDoctors).where(and(eq(referringDoctors.id, d.referringDoctorId), eq(referringDoctors.labId, user.labId)))).at(0)
      : undefined;
    if (d.referringDoctorId && !doctor) return fail("That referring doctor was not found.");
    if (doctor) d.referredBy = doctor.name;

    // Resolve the patient — either an existing one, or create a new one inline.
    let patient;
    if (d.patientId) {
      patient = (await db.select().from(patients).where(and(eq(patients.id, d.patientId), eq(patients.labId, user.labId)))).at(0);
      if (!patient) return fail("Patient not found.");
    } else if (d.newPatient) {
      const np = d.newPatient;
      const patientCode = await nextCode(user.labId, "patient");
      const [created] = await db
        .insert(patients)
        .values({
          labId: user.labId,
          code: patientCode,
          fullName: np.fullName,
          gender: np.gender,
          ageValue: np.ageValue ?? null,
          ageUnit: np.ageUnit,
          phone: np.phone || null,
          email: np.email || null,
          address: np.address || null,
          referredBy: d.referredBy || null,
          createdBy: user.id,
        })
        .returning();
      patient = created;
      await activity(user, "patient_registered", `Registered patient ${np.fullName} (${patientCode})`, { entity: "patient", entityId: created.id });
    } else {
      return fail("Select an existing patient or enter new patient details.");
    }

    // Resolve catalog and the client's rate card.
    const ctx = await loadCatalogCtx(user.labId);
    const settings = (await db.select().from(labSettings).where(eq(labSettings.labId, user.labId))).at(0);
    const client = d.clientId
      ? (await db.select().from(clients).where(and(eq(clients.id, d.clientId), eq(clients.labId, user.labId), eq(clients.isActive, true)))).at(0)
      : undefined;
    if (d.clientId && !client) return fail("That client account is not active.");
    const card = client ? await loadRateCard(user.labId, client.id) : null;

    // Bill lines + the flat list of tests to order. A line is priced at the
    // biller's per-bill rate when given, else the client's rate card, else the
    // catalogue rate. Profiles and packages expand into their tests.
    const { lines, members } = expandOrder(ctx, d.items, card);
    if (lines.length === 0) return fail("Add at least one test or profile.");
    const testById = ctx.testById;
    const allSampleTypes = await db.select().from(sampleTypes).where(eq(sampleTypes.labId, user.labId));
    const sampleTypeById = new Map(allSampleTypes.map((s) => [s.id, s]));
    const unitPriceByTest = new Map<string, number>();
    for (const l of lines) if (l.kind === "test") unitPriceByTest.set(l.refId, l.lineTotal);
    const seenTests = new Set(members.map((m) => m.testId));
    const reportable = (t: { departmentId: string | null }) => isReportable(ctx, t);

    // A visit made up purely of billing-only lines (consultation, dental…) has
    // nothing to collect, process or report.
    const hasReportable = [...seenTests].some((id) => {
      const t = testById.get(id);
      return t ? reportable(t) : false;
    });

    const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
    const discount = round2(Math.min(Math.max(d.discountAmount ?? 0, 0), subtotal));

    // Discount limit of the biller's role. On a self-pay bill a line priced below
    // the catalogue counts as discount too; a client's agreed rates do not.
    const limit = await discountLimitOf(user);
    if (limit != null) {
      const full = client ? subtotal : round2(lines.reduce((s, l) => s + Math.max(l.catalogPrice, l.lineTotal), 0));
      const lowered = client ? 0 : round2(lines.reduce((s, l) => s + Math.max(0, l.catalogPrice - l.lineTotal), 0));
      const over = discountOverLimit(limit, discount + lowered, full);
      if (over) return fail(over);
    }
    const taxPercent = settings?.taxEnabled ? settings.taxPercent : 0;
    const taxable = round2(subtotal - discount);
    const taxAmount = round2((taxable * taxPercent) / 100);
    const grandTotal = round2(taxable + taxAmount);

    // Home collection: the collector must be an active field collector.
    let collector: { id: string; name: string } | undefined;
    if (d.homeCollection?.collectorId) {
      collector = (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, d.homeCollection.collectorId), eq(users.labId, user.labId), eq(users.isActive, true)))).at(0);
      if (!collector) return fail("Choose an active collector for the home collection.");
    }

    // Generate codes
    const visitCode = await nextCode(user.labId, "visit");
    const billCode = await nextCode(user.labId, "bill");

    // Insert visit
    const [visit] = await db
      .insert(visits)
      .values({
        labId: user.labId,
        code: visitCode,
        patientId: patient.id,
        referredBy: d.referredBy ?? patient.referredBy ?? null,
        referringDoctorId: doctor?.id ?? null,
        priority: d.priority ?? "normal",
        clientId: client?.id ?? null,
        status: hasReportable ? "sample_pending" : "registered",
        createdBy: user.id,
      })
      .returning({ id: visits.id });

    // Insert visit tests (expanded) + result entry stubs, grouped by sample type for samples
    const orderedTests = [...seenTests].map((id) => testById.get(id)!).filter(Boolean);
    const reportableTests = orderedTests.filter(reportable);

    // Create one sample per distinct sample type — billing-only tests are never
    // collected, so they must not open a sample.
    const distinctSampleTypeIds = [...new Set(reportableTests.map((t) => t.sampleTypeId).filter(Boolean))] as string[];
    const sampleIdByType = new Map<string, string>();
    for (const stId of distinctSampleTypeIds) {
      const st = sampleTypeById.get(stId);
      const code = await nextCode(user.labId, "sample");
      const [s] = await db
        .insert(samples)
        .values({
          labId: user.labId,
          code,
          visitId: visit.id,
          sampleTypeId: stId,
          sampleTypeName: st?.name ?? "Sample",
          status: "waiting",
          createdBy: user.id,
        })
        .returning({ id: samples.id });
      sampleIdByType.set(stId, s.id);
    }

    // group membership lookup for visit_test tagging (a package's profiles keep their own heading)
    const groupOfTest = new Map<string, { groupId: string; groupName: string }>();
    for (const m of members) if (m.groupId) groupOfTest.set(m.testId, { groupId: m.groupId, groupName: m.groupName! });

    // Build every visit-test + result-entry row up front. Because ids are
    // generated in JS, a result entry can reference its visit test without a
    // round-trip, so both sets go in as one atomic batch instead of 2×N inserts.
    const visitTestRows = orderedTests.map((t) => {
      const grp = groupOfTest.get(t.id);
      return {
        id: newId(),
        visitId: visit.id,
        testId: t.id,
        testName: t.name,
        departmentId: t.departmentId,
        sampleTypeId: t.sampleTypeId,
        groupId: grp?.groupId ?? null,
        groupName: grp?.groupName ?? null,
        price: unitPriceByTest.get(t.id) ?? t.price,
        status: "ordered" as const,
      };
    });
    // Only reportable tests get a result entry. A billing-only line still bills
    // and still appears as a visit test, but never enters the results queue —
    // otherwise its stub would sit "pending" forever and block the visit's
    // report from ever being released.
    const resultEntryRows = visitTestRows
      .filter((vt) => reportable(vt))
      .map((vt) => ({
        labId: user.labId,
        visitId: visit.id,
        visitTestId: vt.id,
        testId: vt.testId,
        testName: vt.testName,
        sampleId: vt.sampleTypeId ? sampleIdByType.get(vt.sampleTypeId) : null,
        status: "pending" as const,
      }));
    if (visitTestRows.length > 0) {
      await db.batch([
        db.insert(visitTests).values(visitTestRows),
        ...(resultEntryRows.length > 0 ? [db.insert(resultEntries).values(resultEntryRows)] : []),
      ]);
    }
    if (resultEntryRows.length > 0) await registerHistoCases(user.labId, visit.id, user.id);

    // Insert bill
    const [bill] = await db
      .insert(bills)
      .values({
        labId: user.labId,
        code: billCode,
        visitId: visit.id,
        patientId: patient.id,
        subtotal,
        clientId: client?.id ?? null,
        discountAmount: discount,
        discountReason: d.discountReason || null,
        taxPercent,
        taxAmount,
        grandTotal,
        paidAmount: 0,
        dueAmount: grandTotal,
        paymentStatus: "unpaid",
        remarks: d.remarks ?? null,
        doctorId: doctor?.id ?? null,
        commissionPercent: doctor?.commissionPercent ?? 0,
        createdBy: user.id,
      })
      .returning({ id: bills.id });

    // Bill items — single multi-row insert instead of one insert per line.
    await db.insert(billItems).values(
      lines.map((l) => ({
        billId: bill.id,
        label: l.label,
        kind: l.kind,
        refId: l.refId,
        qty: 1,
        unitPrice: l.lineTotal,
        lineTotal: l.lineTotal,
      })),
    );

    // Optional initial payment
    if (!client && (d.paymentAmount ?? 0) > 0) {
      const mode = d.paymentModeId
        ? (await db.select().from(paymentModes).where(eq(paymentModes.id, d.paymentModeId))).at(0)
        : undefined;
      const payCode = await nextCode(user.labId, "payment");
      const [pay] = await db.insert(payments).values({
        labId: user.labId,
        code: payCode,
        billId: bill.id,
        patientId: patient.id,
        amount: round2(Math.min(d.paymentAmount, grandTotal)),
        modeId: mode?.id ?? null,
        mode: mode?.name ?? "Cash",
        kind: "payment",
        reference: d.paymentReference ?? null,
        receivedBy: user.id,
        receivedByName: user.name,
      }).returning();
      await postPatientPayment(user, { id: pay.id, code: pay.code, amount: pay.amount, modeId: pay.modeId, mode: pay.mode, patientName: patient.fullName, billCode });
      await recomputeBill(bill.id);
    }

    // No reportable test ⇒ no report ⇒ no link, and therefore no QR on the bill.
    if (hasReportable) await ensureReportLink(visit.id, user.labId);

    // Home collection job for the field collector.
    if (d.homeCollection && collector && hasReportable) {
      const hc = d.homeCollection;
      const jobCode = await nextCode(user.labId, "job");
      const scheduledAt = hc.scheduledAt ? new Date(hc.scheduledAt) : new Date();
      const [job] = await db.insert(collectionJobs).values({
        labId: user.labId,
        code: jobCode,
        visitId: visit.id,
        collectorId: collector.id,
        collectorName: collector.name,
        scheduledAt,
        address: hc.address || patient.address || null,
        landmark: hc.landmark || null,
        contactPhone: hc.contactPhone || patient.phone || null,
        instructions: hc.instructions || null,
        status: "assigned",
        statusTimes: { assigned: Math.floor(Date.now() / 1000) },
        createdBy: user.id,
      }).returning({ id: collectionJobs.id });
      notifyJobAssigned({ id: job.id, code: jobCode, scheduledAt }, collector.id);
      revalidatePath("/home-collection");
    } else if (hasReportable && d.priority === "urgent") {
      notifyUrgentVisit(user.labId, { id: visit.id, code: visitCode });
    }
    await audit(user, "visit.create", { entity: "visit", entityId: visit.id, summary: `Created visit ${visitCode} for ${patient.fullName}`, meta: { grandTotal } });
    await activity(user, "visit_created", `Created visit ${visitCode} for ${patient.fullName} (${lines.length} item${lines.length > 1 ? "s" : ""})`, { entity: "visit", entityId: visit.id });

    revalidatePath("/billing");
    revalidatePath("/sample-collection");
    revalidatePath("/patients");
    revalidatePath(`/patients/${patient.id}`);
    return ok({ visitId: visit.id }, "Visit and bill created successfully");
  });
}

/** Receive a payment or due collection against a bill. */
export async function receivePayment(input: PaymentInput): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.PAYMENT_RECEIVE);
    const parsed = paymentSchema.safeParse(input);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0])] = i.message;
      return fail(parsed.error.issues[0]?.message ?? "Please check the amount.", fe);
    }
    const d = parsed.data;
    const bill = (await db.select().from(bills).where(and(eq(bills.id, d.billId), eq(bills.labId, user.labId)))).at(0);
    if (!bill) return fail("Bill not found.");
    if (bill.status === "cancelled") return fail("This bill has been cancelled.");
    if (bill.dueAmount <= 0) return fail("This bill is already fully paid.");

    // Optional discount granted while collecting the due — waives part of the
    // outstanding amount. Applied to the bill's discount so the totals stay
    // consistent (tax, if any, is recomputed off the new taxable subtotal).
    const discount = round2(Math.max(0, Math.min(d.discount ?? 0, bill.dueAmount)));
    if (discount > 0) {
      const over = discountOverLimit(await discountLimitOf(user), bill.discountAmount + discount, bill.subtotal);
      if (over) return fail(over);
    }
    let grandTotal = bill.grandTotal;
    if (discount > 0) {
      const newDiscount = round2(bill.discountAmount + discount);
      const taxable = round2(Math.max(0, bill.subtotal - newDiscount));
      const taxAmount = round2((taxable * bill.taxPercent) / 100);
      grandTotal = round2(taxable + taxAmount);
      await db
        .update(bills)
        .set({
          discountAmount: newDiscount,
          taxAmount,
          grandTotal,
          discountReason: [bill.discountReason, d.remarks].filter(Boolean).join(" · ") || bill.discountReason,
        })
        .where(eq(bills.id, bill.id));
    }

    const newDue = round2(Math.max(0, grandTotal - bill.paidAmount));
    const amount = round2(Math.min(d.amount ?? 0, newDue));
    const mode = amount > 0 && d.modeId ? (await db.select().from(paymentModes).where(eq(paymentModes.id, d.modeId))).at(0) : undefined;
    const isDueCollection = bill.paidAmount > 0;

    if (amount > 0) {
      const payCode = await nextCode(user.labId, "payment");
      const [pay] = await db.insert(payments).values({
        labId: user.labId,
        code: payCode,
        billId: bill.id,
        patientId: bill.patientId,
        amount,
        modeId: mode?.id ?? null,
        mode: mode?.name ?? "Cash",
        kind: isDueCollection ? "due_collection" : "payment",
        reference: d.reference ?? null,
        remarks: d.remarks ?? null,
        receivedBy: user.id,
        receivedByName: user.name,
      }).returning();
      const pt = (await db.select({ fullName: patients.fullName }).from(patients).where(eq(patients.id, bill.patientId))).at(0);
      await postPatientPayment(user, { id: pay.id, code: pay.code, amount: pay.amount, modeId: pay.modeId, mode: pay.mode, patientName: pt?.fullName ?? "Patient", billCode: bill.code });
    }

    const res = await recomputeBill(bill.id);
    const summary = discount > 0 ? `Received ${amount}, discount ${discount} on ${bill.code}` : `Received ${amount} on ${bill.code}`;
    await audit(user, "payment.receive", { entity: "bill", entityId: bill.id, summary, meta: { amount, discount, mode: mode?.name } });
    await activity(user, "payment_received", `${discount > 0 ? `Discounted ${discount} and received` : "Received"} payment of ${amount} on bill ${bill.code}`, { entity: "bill", entityId: bill.id });

    revalidatePath("/dues");
    revalidatePath("/billing");
    revalidatePath("/transactions");
    return ok(undefined, res?.due === 0 ? "Payment received — bill fully paid" : "Payment received");
  });
}

/** Safely void/cancel a visit + bill with a required reason (never hard-deletes). */
export async function cancelVisit(input: { visitId: string; reason: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.VISIT_CANCEL);
    const parsed = cancelVisitSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "A reason is required.");
    const visit = (await db.select().from(visits).where(and(eq(visits.id, parsed.data.visitId), eq(visits.labId, user.labId)))).at(0);
    if (!visit) return fail("Visit not found.");
    if (visit.status === "cancelled") return fail("This visit is already cancelled.");
    if (visit.status === "dispatched") return fail("A dispatched visit cannot be cancelled.");

    // Money taken on a self-pay bill is handed back: it leaves Cash or Bank now.
    // A client's credit bill is settled through the client account instead.
    const bill = (await db.select().from(bills).where(eq(bills.visitId, visit.id))).at(0);
    if (bill && bill.status !== "cancelled" && !bill.clientId && bill.paidAmount > 0) {
      const pt = (await db.select({ fullName: patients.fullName }).from(patients).where(eq(patients.id, visit.patientId))).at(0);
      await postBillRefund(user, bill, pt?.fullName ?? "Patient");
    }

    await db
      .update(visits)
      .set({ status: "cancelled", cancelledReason: parsed.data.reason, cancelledAt: new Date(), cancelledBy: user.id })
      .where(eq(visits.id, visit.id));
    await db.update(bills).set({ status: "cancelled", paymentStatus: "cancelled", cancelledReason: parsed.data.reason }).where(eq(bills.visitId, visit.id));
    await db.update(visitTests).set({ status: "cancelled" }).where(eq(visitTests.visitId, visit.id));

    // Call off a home collection that hasn't drawn blood yet. One already
    // collected stays open: the collector still has to hand those tubes over.
    const jobs = await db
      .select()
      .from(collectionJobs)
      .where(and(eq(collectionJobs.visitId, visit.id), inArray(collectionJobs.status, ["assigned", "en_route", "arrived"])));
    for (const job of jobs) {
      await db
        .update(collectionJobs)
        .set({
          status: "cancelled",
          cancelReason: `Visit cancelled: ${parsed.data.reason}`,
          statusTimes: { ...job.statusTimes, cancelled: Math.floor(Date.now() / 1000) },
          updatedBy: user.id,
        })
        .where(eq(collectionJobs.id, job.id));
      await audit(user, "homecollection.cancel", { entity: "collection_job", entityId: job.id, summary: `Cancelled ${job.code}: visit ${visit.code} cancelled` });
      notifyJobRemoved(job, job.collectorId, "cancelled");
    }
    if (jobs.length > 0) {
      revalidatePath("/home-collection");
      revalidatePath("/m");
    }

    await audit(user, "visit.cancel", { entity: "visit", entityId: visit.id, summary: `Cancelled visit ${visit.code}: ${parsed.data.reason}` });
    await activity(user, "visit_cancelled", `Cancelled visit ${visit.code}`, { entity: "visit", entityId: visit.id });

    revalidatePath("/billing");
    revalidatePath(`/visits/${visit.id}`);
    revalidatePath("/patients");
    revalidatePath(`/patients/${visit.patientId}`);
    return ok(undefined, "Visit cancelled and recorded");
  });
}

export { activateReportLinkIfReady };

/** Count a print of the bill. The first print is the original; later ones print "Copy of original". */
export async function markBillPrinted(billId: string): Promise<ActionResult<{ count: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.BILL_VIEW);
    const [row] = await db
      .update(bills)
      .set({ printCount: sql`${bills.printCount} + 1` })
      .where(and(eq(bills.id, billId), eq(bills.labId, user.labId)))
      .returning({ count: bills.printCount, code: bills.code });
    if (!row) return fail("Bill not found.");
    await activity(user, "bill_printed", `Printed bill ${row.code}${row.count > 1 ? ` (copy ${row.count - 1})` : ""}`, { entity: "bill", entityId: billId });
    return ok({ count: row.count });
  });
}

/**
 * Add tests to an existing visit ("add-on" tests).
 *
 * Exists because a visit is a snapshot of what was ordered: editing a test
 * group later deliberately does NOT rewrite past visits, so a visit created
 * before a group gained members has no way to pick them up. This is that way.
 *
 * Rules (agreed with the lab):
 *  - The bill is NEVER touched. Added tests carry price 0 so the "Tests
 *    Performed" revenue report keeps matching what was actually billed.
 *  - The visit reopens: new tests come in as `pending`, so the report is only
 *    released again once they are entered and approved. Already-approved
 *    results are left completely alone.
 */
export async function addTestsToVisit(input: { visitId: string; testIds: string[] }): Promise<ActionResult<{ added: number; reopened: boolean }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.VISIT_CREATE);
    const wanted = [...new Set((input.testIds ?? []).filter(Boolean))];
    if (wanted.length === 0) return fail("Select at least one test to add.");
    const res = await appendToVisit(user, input.visitId, wanted.map((refId) => ({ kind: "test" as const, refId })), { bill: false });
    if (!res.ok) return fail(res.error);
    const visit = (await db.select({ code: visits.code }).from(visits).where(eq(visits.id, input.visitId))).at(0);
    await audit(user, "visit.add_tests", {
      entity: "visit",
      entityId: input.visitId,
      summary: `Added ${res.added} test${res.added === 1 ? "" : "s"} to ${visit?.code} (bill unchanged)`,
      meta: { tests: res.testNames, newStatus: res.newStatus },
    });
    await activity(user, "visit_tests_added", `Added ${res.added} test${res.added === 1 ? "" : "s"} to ${visit?.code}`, { entity: "visit", entityId: input.visitId });
    revalidatePath(`/visits/${input.visitId}`);
    revalidatePath("/results");
    revalidatePath("/approval");
    revalidatePath("/sample-collection");
    revalidatePath("/dispatch");
    return ok(
      { added: res.added, reopened: true },
      `${res.added} test${res.added === 1 ? "" : "s"} added. The bill is unchanged and the visit is back to ${res.newStatus === "sample_pending" ? "sample collection" : "result entry"}.`,
    );
  });
}
