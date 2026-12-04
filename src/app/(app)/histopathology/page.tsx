import Link from "next/link";
import { Microscope, FileText } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listHistoCases, histoStageCounts, listHistoTemplates, STAGE_LABEL } from "@/lib/queries/histo";
import { HISTO_STAGES, type HistoStage } from "@/db/schema/operations";
import { PageHeader } from "@/components/ui/page";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDate, fmtRelative } from "@/lib/datetime";
import { ageLabel, cn } from "@/lib/utils";
import { TemplateButton } from "./histo-ui";
import { referrerLabel } from "@/lib/queries/tat";

export const metadata = { title: "Histopathology" };

const STAGE_TONE: Record<HistoStage, "neutral" | "info" | "warning" | "success" | "brand"> = {
  received: "neutral",
  grossed: "info",
  processed: "info",
  slides_ready: "brand",
  reporting: "warning",
  signed_out: "success",
};

export default async function HistoPage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  const user = await requirePermission(PERMISSIONS.HISTO_VIEW);
  const canEdit = hasPermission(user, PERMISSIONS.RESULT_ENTER);
  const stage = (await searchParams).stage ?? "open";
  const [rows, counts, templates] = await Promise.all([listHistoCases(user.labId, stage), histoStageCounts(user.labId), listHistoTemplates(user.labId)]);

  return (
    <>
      <PageHeader title="Histopathology" description="Biopsies and cytology tracked from receipt through grossing, processing and slides to sign-out" />
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {HISTO_STAGES.map((s, i) => (
          <Link key={s} href={`/histopathology?stage=${s}`} className={cn("rounded-xl border bg-card p-3 shadow-card transition hover:border-brand-300", stage === s ? "border-brand-600" : "border-border")}>
            <p className="text-xs text-muted-foreground">{i + 1}. {STAGE_LABEL[s]}</p>
            <p className="mt-1 text-2xl font-bold tabular">{counts[s]}</p>
          </Link>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[3fr_1fr]">
        <div>
          <div className="mb-4 flex justify-end">
            <FilterTabs param="stage" options={[{ value: "open", label: "In progress" }, { value: "reporting", label: "Reporting" }, { value: "signed_out", label: "Signed out" }, { value: "all", label: "All" }]} />
          </div>
          {rows.length === 0 ? (
            <EmptyState icon={Microscope} title="No cases here" description="A case opens automatically when a histopathology test is billed." />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Case</TH><TH>Patient</TH><TH>Specimen</TH><TH>From</TH><TH>Received</TH><TH>Blocks / slides</TH><TH>Stage</TH></TR></THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.c.id}>
                      <TD><Link href={`/histopathology/${r.c.id}`} className="font-mono font-semibold text-info hover:underline">{r.c.caseNo}</Link></TD>
                      <TD>{r.patientName}<span className="block text-xs capitalize text-muted-foreground">{r.patientCode} · {r.gender}, {ageLabel(r.ageValue, r.ageUnit)}</span></TD>
                      <TD>{r.c.specimen ?? <span className="text-muted-foreground">{r.testName}</span>}</TD>
                      <TD className="text-sm">{referrerLabel(r.referredBy, r.clientName)}</TD>
                      <TD className="text-muted-foreground">{fmtDate(r.c.createdAt)}<span className="block text-xs">{fmtRelative(r.c.createdAt)}</span></TD>
                      <TD className="tabular">{r.c.blocks} / {r.c.slides}</TD>
                      <TD><Badge tone={STAGE_TONE[r.c.stage]}>{STAGE_LABEL[r.c.stage]}</Badge></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </div>
        <Card>
          <CardHeader className="flex-row items-center justify-between"><CardTitle className="flex items-center gap-2"><FileText className="size-4" /> Report templates</CardTitle>{canEdit && <TemplateButton />}</CardHeader>
          <CardContent className="space-y-1.5">
            {templates.length === 0 && <p className="text-sm text-muted-foreground">Save standard gross / microscopy / diagnosis text for common specimens.</p>}
            {templates.map((t) => (
              <div key={t.id} className="flex items-start justify-between gap-2 border-b border-border/60 pb-1.5 text-sm last:border-0">
                <div><p className={cn("font-medium", !t.isActive && "text-muted-foreground line-through")}>{t.name}</p><p className="line-clamp-2 text-xs text-muted-foreground">{t.diagnosis}</p></div>
                {canEdit && <TemplateButton template={{ id: t.id, name: t.name, gross: t.gross ?? "", microscopic: t.microscopic ?? "", diagnosis: t.diagnosis ?? "", isActive: t.isActive }} />}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
