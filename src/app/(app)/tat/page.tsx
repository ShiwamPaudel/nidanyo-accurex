import Link from "next/link";
import { Timer, AlarmClock, Gauge, PhoneCall, FileDown, CheckCircle2 } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { tatDashboard, fmtMinutes, referrerLabel } from "@/lib/queries/tat";
import { PageHeader } from "@/components/ui/page";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { fmtTime, fmtDate, fmtRelative } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { LogCallButton } from "./tat-ui";

export const metadata = { title: "TAT & Critical Values" };

const STAGE_TONE = { "Awaiting run": "neutral", "On analyzer": "info", "Result entry": "info", Correction: "danger", Approval: "warning" } as const;

export default async function TatPage() {
  const user = await requirePermission(PERMISSIONS.TAT_VIEW);
  const canLog = hasPermission(user, PERMISSIONS.CRITICAL_LOG);
  const d = await tatDashboard(user.labId);
  const top = d.byTest[0];
  return (
    <>
      <PageHeader
        title="TAT & Critical Values"
        description="Every sample is timed from receipt to approval; critical results are called and logged"
        actions={<Link href="/print/tat?days=7" target="_blank" className={buttonVariants({ variant: "outline" })}><FileDown className="size-4" /> TAT report</Link>}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="On time today" value={d.today.onTimePct == null ? "—" : `${Math.round(d.today.onTimePct)}%`} sub={`of ${d.today.n} tests approved · 7 days ${d.week.onTimePct == null ? "—" : Math.round(d.week.onTimePct) + "%"}`} icon={Timer} tone="brand" />
        <StatCard label="Overdue now" value={d.overdue.length} sub="samples past promised time" icon={AlarmClock} tone="danger" />
        <StatCard label={`Average TAT · ${top?.testName ?? "—"}`} value={top ? fmtMinutes(top.avg) : "—"} sub={top?.tatHours ? `target ${top.tatHours} h · last 7 days` : "last 7 days"} icon={Gauge} tone="info" />
        <StatCard label="Critical calls today" value={d.callsToday.n} sub={d.toCall.length ? `${d.toCall.length} still to call` : d.callsToday.n ? (d.callsToday.readBack === d.callsToday.n ? "all read back" : `${d.callsToday.readBack} read back`) : "none to call"} icon={PhoneCall} tone="warning" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><AlarmClock className="size-4" /> Overdue samples</CardTitle></CardHeader>
            <CardContent className="p-0">
              {d.overdue.length === 0 ? (
                <p className="flex items-center gap-2 px-5 pb-5 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-brand-600" /> Nothing is past its promised time.</p>
              ) : (
                <Table>
                  <THead><TR><TH>Sample</TH><TH>Tests</TH><TH>Patient · client</TH><TH>Due by</TH><TH>Late by</TH><TH>Stuck at</TH></TR></THead>
                  <TBody>
                    {d.overdue.slice(0, 25).map((r) => (
                      <TR key={r.sampleCode}>
                        <TD className="whitespace-nowrap font-mono">{r.sampleCode}{r.priority === "urgent" && <Badge tone="danger" className="ml-1">Urgent</Badge>}</TD>
                        <TD className="min-w-[150px] font-medium">{r.tests.slice(0, 3).join(", ")}{r.tests.length > 3 && <span className="text-xs text-muted-foreground"> +{r.tests.length - 3}</span>}</TD>
                        <TD className="min-w-[170px]">{r.patientName}<span className="block text-xs text-muted-foreground"><Link href={`/visits/${r.visitId}`} className="text-info hover:underline">{r.visitCode}</Link> · {r.clientName ?? "Walk-in"}</span></TD>
                        <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(r.due) === fmtDate(new Date()) ? fmtTime(r.due) : `${fmtDate(r.due)} ${fmtTime(r.due)}`}</TD>
                        <TD className="whitespace-nowrap font-semibold text-destructive">{fmtMinutes(r.lateMinutes)}</TD>
                        <TD><Badge tone={STAGE_TONE[r.stage]}>{r.stage}</Badge></TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
              {d.overdue.length > 25 && <p className="px-5 py-3 text-xs text-muted-foreground">+ {d.overdue.length - 25} more</p>}
            </CardContent>
          </Card>

          <TableWrap>
            <Table>
              <THead><TR><TH>Test (last 7 days)</TH><TH className="text-right">Tests</TH><TH className="text-right">Target</TH><TH className="text-right">Average</TH><TH className="text-right">Median</TH><TH className="text-right">90th pct</TH><TH className="text-right">On time</TH></TR></THead>
              <TBody>
                {d.byTest.slice(0, 15).map((t) => (
                  <TR key={t.testName}>
                    <TD className="font-medium">{t.testName}</TD>
                    <TD className="text-right tabular">{t.n}</TD>
                    <TD className="text-right tabular text-muted-foreground">{t.tatHours ? `${t.tatHours} h` : "—"}</TD>
                    <TD className="whitespace-nowrap text-right tabular">{fmtMinutes(t.avg)}</TD>
                    <TD className="whitespace-nowrap text-right tabular">{fmtMinutes(t.median)}</TD>
                    <TD className="whitespace-nowrap text-right tabular">{fmtMinutes(t.p90)}</TD>
                    <TD className={cn("text-right tabular font-semibold", t.onTimePct >= 90 ? "text-brand-700" : t.onTimePct >= 75 ? "text-amber-700" : "text-destructive")}>{Math.round(t.onTimePct)}%</TD>
                  </TR>
                ))}
                {d.byTest.length === 0 && <TR><TD colSpan={7} className="py-6 text-center text-muted-foreground">No approved tests in the last 7 days.</TD></TR>}
              </TBody>
            </Table>
          </TableWrap>
        </div>

        <div className="space-y-6">
          <Card className={d.toCall.length ? "border-red-200" : undefined}>
            <CardHeader><CardTitle className="flex items-center gap-2"><PhoneCall className="size-4" /> Critical results to call</CardTitle></CardHeader>
            <CardContent className="space-y-0">
              {d.toCall.length === 0 && <p className="text-sm text-muted-foreground">Every critical result has been called.</p>}
              {d.toCall.map((c) => (
                <div key={c.entryId} className="border-b border-border/60 py-2.5 last:border-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{c.values.length ? c.values.map((v) => `${v.label} ${v.value ?? ""}${v.unit ? ` ${v.unit}` : ""}`).join(" · ") : c.testName}</p>
                      <p className="text-xs text-muted-foreground"><Link href={`/visits/${c.visitId}`} className="text-info hover:underline">{c.visitCode}</Link> · {c.patientName}{c.patientPhone ? ` · ${c.patientPhone}` : ""} · {referrerLabel(c.referredBy, c.clientName)} · {fmtRelative(c.updatedAt)}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {c.values.map((v) => <Badge key={v.label} tone="danger">{v.flag === "critical_low" ? "LL" : "HH"}</Badge>)}
                    </div>
                  </div>
                  {canLog && <div className="mt-2"><LogCallButton entryId={c.entryId} summary={`${c.patientName} · ${c.values.map((v) => `${v.label} ${v.value ?? ""}`).join(", ") || c.testName}`} suggested={referrerLabel(c.referredBy, c.clientName) === "Walk-in" ? "" : referrerLabel(c.referredBy, c.clientName)} /></div>}
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><PhoneCall className="size-4" /> Critical call log · 7 days</CardTitle></CardHeader>
            <CardContent className="space-y-0">
              {d.calls.length === 0 && <p className="text-sm text-muted-foreground">No calls logged yet.</p>}
              {d.calls.map(({ c, visitCode, patientName }) => (
                <div key={c.id} className="border-b border-border/60 py-2 last:border-0">
                  <div className="flex items-center justify-between gap-2"><b className="text-sm">{c.analyte} {c.value}</b><Badge tone="danger">{c.flag}</Badge></div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{visitCode} · {patientName} · called {c.calledTo} · {fmtDate(c.calledAt)} {fmtTime(c.calledAt)}{c.readBack ? " · read back ✓" : ""} · by {c.calledByName}</p>
                  {c.notes && <p className="mt-0.5 text-xs">{c.notes}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
