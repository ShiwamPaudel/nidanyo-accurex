import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Microscope, History, PenLine, Printer } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getHistoCase, listHistoTemplates, STAGE_LABEL } from "@/lib/queries/histo";
import { HISTO_STAGES } from "@/db/schema/operations";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { fmtDate, fmtTime } from "@/lib/datetime";
import { ageLabel } from "@/lib/utils";
import { CaseDetailsForm, StageButtons } from "../histo-ui";

export const metadata = { title: "Histopathology case" };

export default async function HistoCasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.HISTO_VIEW);
  const canEdit = hasPermission(user, PERMISSIONS.RESULT_ENTER);
  const { id } = await params;
  const [data, templates] = await Promise.all([getHistoCase(user.labId, id), listHistoTemplates(user.labId)]);
  if (!data) notFound();
  const { c } = data;
  const stageIdx = HISTO_STAGES.indexOf(c.stage);
  const reported = data.values.filter((v) => v.valueText);
  const approved = data.entryStatus === "approved" || data.entryStatus === "dispatched";

  return (
    <>
      <PageHeader
        title={`Histopathology · ${c.caseNo}`}
        description={`${data.patientName} · ${data.patientCode} · ${data.gender}, ${ageLabel(data.ageValue, data.ageUnit)} · ${c.specimen ?? data.testName}${data.clientName ? ` · ${data.clientName}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/histopathology" className={buttonVariants({ variant: "outline" })}><ArrowLeft className="size-4" /> Cases</Link>
            {approved ? (
              <Link href={`/print/report/${c.visitId}`} target="_blank" className={buttonVariants({ variant: "outline" })}><Printer className="size-4" /> Print report</Link>
            ) : (
              canEdit && <Link href={`/results/${c.visitId}`} className={buttonVariants({})}><PenLine className="size-4" /> {reported.length ? "Edit report" : "Write report"}</Link>
            )}
          </div>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Case details</CardTitle></CardHeader>
            <CardContent>
              <CaseDetailsForm
                disabled={!canEdit || approved}
                value={{ id: c.id, specimen: c.specimen ?? "", clinicalHistory: c.clinicalHistory ?? "", blocks: c.blocks, slides: c.slides, stain: c.stain ?? "H&E", templateId: c.templateId ?? "" }}
                templates={templates.filter((t) => t.isActive).map((t) => ({ id: t.id, name: t.name }))}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex-row items-center justify-between"><CardTitle>Report</CardTitle><Badge tone={approved ? "success" : data.entryStatus === "submitted" ? "warning" : "neutral"}>{approved ? "Signed out" : data.entryStatus === "submitted" ? "Awaiting sign-out" : reported.length ? "Draft" : "Not started"}</Badge></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {reported.length === 0 && <p className="text-muted-foreground">No report written yet. Use “Write report” — templates fill the gross, microscopy and diagnosis.</p>}
              {reported.map((v) => (
                <div key={v.id}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{v.label}</p>
                  <p className={`whitespace-pre-line ${v.label === "Diagnosis" ? "rounded-md border border-brand-200 bg-brand-50/50 p-2 font-semibold" : ""}`}>{v.valueText}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Microscope className="size-4" /> Case tracking</CardTitle></CardHeader>
            <CardContent className="space-y-0">
              {HISTO_STAGES.map((s, i) => {
                const t = c.stageTimes[s];
                return (
                  <div key={s} className="flex items-center justify-between border-b border-border/60 py-2 text-sm last:border-0">
                    <span className={i <= stageIdx ? "font-medium" : "text-muted-foreground"}>{STAGE_LABEL[s]}</span>
                    {i === stageIdx && s !== "signed_out" ? <Badge tone="warning">Now{t ? ` · since ${fmtTime(t * 1000)}` : ""}</Badge> : t && i <= stageIdx ? <Badge tone="success">{fmtDate(t * 1000)} · {fmtTime(t * 1000)}</Badge> : <Badge tone="neutral">—</Badge>}
                  </div>
                );
              })}
              {canEdit && c.stage !== "signed_out" && <StageButtons id={c.id} stage={c.stage} />}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" /> Previous reports</CardTitle></CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              {data.previous.length === 0 && <p className="text-muted-foreground">No earlier histopathology for this patient.</p>}
              {data.previous.map((p) => (
                <Link key={p.id} href={`/histopathology/${p.id}`} className="block hover:underline">
                  <span className="font-mono">{p.caseNo}</span> · {p.testName}{p.diagnosis ? ` · ${p.diagnosis}` : ""}
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
