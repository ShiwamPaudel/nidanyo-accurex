"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/input";
import { ReportSheet, type ReportEntry, type ReportSheetProps } from "@/components/print/report-sheet";
import { saveReportText } from "@/lib/actions/settings-actions";
import { REPORT_TEXT_LIMITS, type ReportLayout } from "@/lib/report-layout";

type Key = keyof typeof REPORT_TEXT_LIMITS;

const FIELDS: { key: Key; label: string; hint: string; placeholder: string; rows: number }[] = [
  { key: "textTop", label: "Top of every page", hint: "Under the letterhead", placeholder: "e.g. NPHL registered laboratory", rows: 2 },
  { key: "textBottom", label: "Bottom of every page", hint: "Above the footer", placeholder: "e.g. This report is not valid for medico-legal purposes.", rows: 2 },
  { key: "textAfterSignature", label: "After the signatures", hint: "Follows the signatures, on every page or at the end", placeholder: "e.g. Electronically verified. No physical signature required.", rows: 2 },
  { key: "textEnd", label: "End of the report", hint: "Once, after the last result", placeholder: "e.g. Results relate only to the sample received. Please consult your doctor.", rows: 4 },
];

/** A made-up result, so the admin can see where each text lands. */
const entry = (id: string, testName: string, valueText: string, unit: string, refText: string, flag = "normal"): ReportEntry => ({
  entry: { id, testName, interpretation: null, approvedByName: null, approvedByDesignation: null, approvedAt: null },
  values: [{ id, label: testName, valueText, unit, refText, flag }],
  department: "Biochemistry",
});
const SAMPLE: ReportEntry[] = [
  entry("1", "Glucose (Fasting)", "92", "mg/dL", "70 – 110"),
  entry("2", "Urea", "48", "mg/dL", "15 – 45", "high"),
  entry("3", "Creatinine", "0.9", "mg/dL", "0.6 – 1.2"),
];

const PREVIEW_SCALE = 0.58;

export function ReportTextForm({
  layout,
  preview,
  visitDate,
}: {
  layout: ReportLayout;
  preview: Omit<ReportSheetProps, "patient" | "visit" | "entries">;
  visitDate: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState<Record<Key, string>>({
    textTop: layout.textTop ?? "",
    textBottom: layout.textBottom ?? "",
    textEnd: layout.textEnd ?? "",
    textAfterSignature: layout.textAfterSignature ?? "",
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveReportText(text);
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_auto]">
      <Card>
        <CardHeader>
          <CardTitle>Text on reports</CardTitle>
          <p className="text-sm text-muted-foreground">Printed on every report and on the patient&rsquo;s online copy. Leave a box empty to print nothing there.</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            {FIELDS.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint} htmlFor={f.key}>
                <Textarea
                  id={f.key}
                  rows={f.rows}
                  maxLength={REPORT_TEXT_LIMITS[f.key]}
                  value={text[f.key]}
                  onChange={(e) => setText((t) => ({ ...t, [f.key]: e.target.value }))}
                  placeholder={f.placeholder}
                  className="min-h-0"
                />
              </Field>
            ))}
            <Button type="submit" loading={pending}>
              <Save className="size-4" /> Save
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="scroll-thin overflow-x-auto">
        <p className="mb-2 text-sm font-medium">Preview</p>
        <div aria-hidden className="overflow-hidden rounded-lg border border-border bg-white" style={{ width: `${210 * PREVIEW_SCALE}mm` }}>
          <div style={{ zoom: PREVIEW_SCALE }}>
            <ReportSheet
              {...preview}
              layout={{ ...layout, ...text }}
              watermark="Sample"
              patient={{ fullName: "Sample Patient", code: "P-000001", gender: "female", ageValue: 34, ageUnit: "years", phone: null, address: "Kathmandu" }}
              visit={{ code: "V-000001", referredBy: "Dr. Example", visitDate }}
              entries={SAMPLE}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
