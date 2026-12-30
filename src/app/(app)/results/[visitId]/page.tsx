import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, UserRound } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getVisitResults } from "@/lib/queries/results";
import { getCultureLists } from "@/lib/queries/lab-lists";
import { getVisitImages } from "@/lib/queries/report-images";
import { ReportImages } from "@/components/report-images";
import { PageHeader } from "@/components/ui/page";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { ageLabel, genderLabel } from "@/lib/utils";
import { choicesOf, keptDefault } from "@/lib/result-choices";
import { resolveRange } from "@/lib/ref-ranges";
import { getPreviousResults, prevKey } from "@/lib/queries/previous-results";
import { previousLabel } from "@/lib/previous-label";
import { ResultEntryForm, type EntryDef, type RowDef } from "./result-entry-form";
import { db } from "@/db/client";
import { histoCases, histoTemplates, sampleTypes } from "@/db/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { isSpecialKind, valuesToCulture, valuesToHisto } from "@/lib/special-results";

export const metadata = { title: "Enter results" };

export default async function ResultEntryPage({ params }: { params: Promise<{ visitId: string }> }) {
  const user = await requirePermission(PERMISSIONS.RESULT_ENTER);
  const { visitId } = await params;
  const data = await getVisitResults(user.labId, visitId);
  if (!data) notFound();
  const { visit, patient, entries } = data;

  // Culture and histopathology entries get their own editors.
  const specialIds = entries.filter((x) => isSpecialKind(x.test?.resultType)).map((x) => x.entry.id);
  const stIds = [...new Set(entries.map((x) => x.sample?.sampleTypeId).filter(Boolean))] as string[];
  const [images, stRows, cases, templates, cultureLists] = await Promise.all([
    getVisitImages(user.labId, visitId),
    stIds.length ? db.select({ id: sampleTypes.id, name: sampleTypes.name }).from(sampleTypes).where(inArray(sampleTypes.id, stIds)) : [],
    specialIds.length ? db.select().from(histoCases).where(inArray(histoCases.resultEntryId, specialIds)) : [],
    specialIds.length
      ? db.select({ id: histoTemplates.id, name: histoTemplates.name, gross: histoTemplates.gross, microscopic: histoTemplates.microscopic, diagnosis: histoTemplates.diagnosis }).from(histoTemplates).where(and(eq(histoTemplates.labId, user.labId), eq(histoTemplates.isActive, true))).orderBy(asc(histoTemplates.name))
      : [],
    entries.some((x) => x.test?.resultType === "culture") ? getCultureLists(user.labId) : undefined,
  ]);
  const stName = new Map(stRows.map((r) => [r.id, r.name]));
  // The patient's last approved value of each test, to compare with.
  const previous = patient ? await getPreviousResults(user.labId, patient.id, visit, entries.map((x) => x.entry.testId)) : new Map();

  // The technician sees the range this patient's result is checked against.
  const rangeFor = (src: Parameters<typeof resolveRange>[0]) => {
    const { refLow, refHigh, criticalLow, criticalHigh, ownText } = resolveRange(src, patient);
    return { refLow, refHigh, criticalLow, criticalHigh, refText: ownText };
  };

  const formEntries: EntryDef[] = entries.map(({ entry, test, department, params: paramRows, values, sample }) => {
    const locked = entry.status === "approved" || entry.status === "dispatched";
    if (isSpecialKind(test?.resultType)) {
      const hc = cases.find((c) => c.resultEntryId === entry.id);
      const specimen = hc?.specimen ?? (sample?.sampleTypeId ? stName.get(sample.sampleTypeId) ?? "" : "");
      const stored = values.map((v) => ({ label: v.label, valueText: v.valueText, unit: v.unit, refText: v.refText }));
      return {
        entryId: entry.id,
        testName: entry.testName,
        department,
        status: entry.status,
        locked,
        correctionNote: entry.correctionNote ?? null,
        technicianRemarks: entry.technicianRemarks ?? "",
        rows: [],
        special:
          test!.resultType === "culture"
            ? { kind: "culture", culture: valuesToCulture(stored, specimen) }
            : { kind: "histopathology", histo: { ...valuesToHisto(stored, specimen), clinicalHistory: valuesToHisto(stored).clinicalHistory || hc?.clinicalHistory || "" }, caseNo: hc?.caseNo ?? null },
      };
    }
    const valueByKey = new Map(values.map((v) => [v.parameterId ?? "single", v.valueText ?? ""]));

    // A result never saved starts with the test's default; once saved, what was saved stands, even empty.
    const startValue = (src: Parameters<typeof keptDefault>[0] | undefined, key: string) => valueByKey.get(key) ?? (src && !locked ? keptDefault(src) : null) ?? "";

    let rows: RowDef[];
    if (paramRows.length > 0) {
      rows = paramRows.map((p) => ({
        parameterId: p.id,
        label: p.name,
        unit: p.unit ?? null,
        ...rangeFor(p),
        resultType: (p.resultType as RowDef["resultType"]) ?? "numeric",
        options: choicesOf(p.resultType, p.selectOptions),
        value: startValue(p, p.id),
        previous: previousLabel(previous.get(prevKey(entry.testId, p.id))),
      }));
    } else {
      rows = [
        {
          parameterId: null,
          label: test?.name ?? entry.testName,
          unit: test?.unit ?? null,
          ...rangeFor(test),
          resultType: (test?.resultType as RowDef["resultType"]) ?? "numeric",
          options: test ? choicesOf(test.resultType, test.selectOptions) : null,
          value: startValue(test, "single"),
          previous: previousLabel(previous.get(prevKey(entry.testId, null))),
        },
      ];
    }

    return {
      entryId: entry.id,
      testName: entry.testName,
      department,
      status: entry.status,
      locked,
      correctionNote: entry.correctionNote ?? null,
      technicianRemarks: entry.technicianRemarks ?? "",
      rows,
      untouchedDefault: values.length === 0 && rows.some((r) => r.value !== ""),
    };
  });

  const sampleNotCollected = entries.every((e) => e.sample && e.sample.status === "waiting");

  return (
    <>
      <PageHeader
        title={`Results · ${visit.code}`}
        description={`${patient?.fullName} · ${patient?.code} · ${genderLabel(patient?.gender)}, ${ageLabel(patient?.ageValue, patient?.ageUnit)}`}
        actions={
          <Link href="/results" className={buttonVariants({ variant: "outline", className: "max-lg:hidden" })}>
            <ArrowLeft className="size-4" /> Back to queue
          </Link>
        }
      />

      <Card className="mb-4">
        <CardContent className="flex items-center gap-3 pt-5">
          <span className="flex size-10 items-center justify-center rounded-full bg-brand-700 text-white"><UserRound className="size-5" /></span>
          <div>
            <p className="font-semibold">{patient?.fullName}</p>
            <p className="text-sm capitalize text-muted-foreground">{patient?.code} · {patient?.gender} · {ageLabel(patient?.ageValue, patient?.ageUnit)} · {patient?.phone ?? "—"}</p>
          </div>
        </CardContent>
      </Card>

      {formEntries.length === 0 ? (
        <EmptyState title="No tests to report" description="This visit has no result entries." />
      ) : sampleNotCollected ? (
        <EmptyState title="Samples not collected yet" description="Collect the samples before entering results." />
      ) : (
        <>
          <ResultEntryForm visitId={visitId} initialEntries={formEntries} histoTemplates={templates} cultureLists={cultureLists} />
          <ReportImages {...images} canEnter canApprove={hasPermission(user, PERMISSIONS.APPROVAL_ACT)} className="mt-4" />
        </>
      )}
    </>
  );
}
