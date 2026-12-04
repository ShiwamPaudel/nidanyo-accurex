import Link from "next/link";
import { ShieldCheck, CheckCircle2, OctagonX, FlaskConical, ListChecks, Printer, TriangleAlert, Check } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getQcOverview } from "@/lib/queries/qc";
import { listAnalyzers } from "@/lib/queries/worklists";
import { db } from "@/db/client";
import { tests } from "@/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LjChart } from "@/components/qc/lj-chart";
import { WESTGARD_RULES } from "@/lib/qc";
import { fmtDate, fmtTime, labYmd } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { EnterQcButton, CorrectiveActionButton, MaterialButton } from "./qc-ui";

export const metadata = { title: "Quality Control" };

const fmtV = (v: number) => String(Math.round(v * 1000) / 1000);

export default async function QcPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requirePermission(PERMISSIONS.QC_VIEW);
  const canEnter = hasPermission(user, PERMISSIONS.QC_ENTER);
  const canManage = hasPermission(user, PERMISSIONS.QC_MANAGE);
  const sp = await searchParams;
  const [qc, analyzers, testList] = await Promise.all([
    getQcOverview(user.labId, sp.m),
    listAnalyzers(user.labId),
    db.select({ id: tests.id, name: tests.name }).from(tests).where(and(eq(tests.labId, user.labId), eq(tests.isActive, true))).orderBy(asc(tests.name)),
  ]);
  const { grid, selected, chartRuns, rejections, stats } = qc;
  const active = qc.materials.filter((x) => x.m.isActive);
  const { y, m } = labYmd(new Date());
  const lastRun = chartRuns.at(-1);
  const opts = { analyzers: analyzers.map((a) => ({ id: a.id, name: a.name })), tests: testList };

  return (
    <>
      <PageHeader
        title="Quality Control"
        description="Daily controls on every analyzer, checked against Westgard rules — a failed run holds that analyte's patient results"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/print/qc?month=${y}-${String(m).padStart(2, "0")}`} target="_blank" className={buttonVariants({ variant: "outline" })}><Printer className="size-4" /> Monthly QC report</Link>
            {canManage && <MaterialButton {...opts} />}
            {canEnter && <EnterQcButton materials={active.map((a) => ({ id: a.m.id, analyte: a.m.analyte, level: a.m.level, unit: a.m.unit, mean: a.m.mean, sd: a.m.sd, analyzer: a.analyzerName }))} />}
          </div>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Controls run today" value={`${stats.doneToday} / ${stats.total}`} sub="control levels" icon={FlaskConical} tone="brand" />
        <StatCard label="Accepted today" value={grid.reduce((s, g) => s + g.levels.filter((l) => l.run?.status === "accepted").length, 0)} sub="all rules pass" icon={CheckCircle2} tone="info" />
        <StatCard label="Warnings today" value={grid.reduce((s, g) => s + g.levels.filter((l) => l.run?.status === "warning").length, 0)} sub="1-2s — review, results not held" icon={TriangleAlert} tone="warning" />
        <StatCard label="Analytes on hold" value={stats.heldAnalytes.length} sub={stats.heldAnalytes.length ? stats.heldAnalytes.join(", ") : "none — all released"} icon={OctagonX} tone="danger" />
      </div>

      {active.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No control materials yet" description="Add the control lots you run (analyte, level, mean and SD) to start daily QC." />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[2.3fr_1fr]">
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Levey-Jennings · {selected?.m.analyte} level {selected?.m.level}</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selected?.analyzerName ?? "—"} · lot {selected?.m.lotNo} · mean {fmtV(selected?.m.mean ?? 0)} · SD {fmtV(selected?.m.sd ?? 0)} {selected?.m.unit ?? ""} · last 30 days
                    {lastRun && <> · latest {fmtV(lastRun.value)} ({lastRun.zScore > 0 ? "+" : ""}{lastRun.zScore.toFixed(1)} SD)</>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {active.map((a) => (
                    <Link key={a.m.id} href={`/qc?m=${a.m.id}`} className={cn("rounded-md border px-2 py-1 text-xs", a.m.id === selected?.m.id ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-border text-muted-foreground hover:bg-muted")}>
                      {a.m.analyte} L{a.m.level}
                    </Link>
                  ))}
                </div>
              </CardHeader>
              <CardContent>
                {selected && <LjChart runs={chartRuns.map((r) => ({ id: r.id, value: r.value, zScore: r.zScore, status: r.status, runAt: r.runAt, violations: r.violations }))} mean={selected.m.mean} sd={selected.m.sd} unit={selected.m.unit} />}
              </CardContent>
            </Card>

            <TableWrap>
              <Table>
                <THead><TR><TH>Analyte</TH><TH>Analyzer</TH><TH>Level 1</TH><TH>Level 2</TH><TH>Level 3</TH><TH>Rule check</TH><TH>Today&apos;s run</TH></TR></THead>
                <TBody>
                  {grid.map((g) => {
                    const lv = (n: number) => g.levels.find((l) => l.material.level === n);
                    const runs = g.levels.map((l) => l.run).filter(Boolean);
                    const worst = g.levels.some((l) => l.run?.status === "rejected") ? "rejected" : g.levels.some((l) => l.run?.status === "warning") ? "warning" : runs.length ? "accepted" : null;
                    const held = g.levels.some((l) => l.latest?.status === "rejected");
                    const notes = g.levels.filter((l) => l.run && l.run.status !== "accepted").map((l) => `${(l.run!.violations ?? []).join(", ")} on Level ${l.material.level}`);
                    return (
                      <TR key={g.analyte + g.analyzer}>
                        <TD className="font-medium">{g.analyte}{g.testName && <span className="block text-xs text-muted-foreground">{g.testName}</span>}</TD>
                        <TD className="text-muted-foreground">{g.analyzer ?? "—"}</TD>
                        {[1, 2, 3].map((n) => {
                          const l = lv(n);
                          return (
                            <TD key={n} className="tabular">
                              {!l ? <span className="text-muted-foreground">—</span> : l.run ? (
                                <Link href={`/qc?m=${l.material.id}`} className={cn("font-mono hover:underline", l.run.status === "rejected" && "font-bold text-destructive", l.run.status === "warning" && "font-semibold text-amber-700")}>{fmtV(l.run.value)}</Link>
                              ) : <span className="text-xs text-muted-foreground">not run</span>}
                            </TD>
                          );
                        })}
                        <TD className="text-sm">{worst == null ? <span className="text-muted-foreground">Awaiting today&apos;s run</span> : notes.length ? notes.join("; ") : "All rules pass"}</TD>
                        <TD>
                          {worst === "accepted" && <Badge tone="success"><Check className="size-3" /> Accepted</Badge>}
                          {worst === "warning" && <Badge tone="warning"><TriangleAlert className="size-3" /> Warning</Badge>}
                          {worst === "rejected" && <Badge tone="danger"><OctagonX className="size-3" /> Rejected</Badge>}
                          {worst == null && (held ? <Badge tone="danger">On hold</Badge> : <Badge tone="neutral">Pending</Badge>)}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableWrap>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><ListChecks className="size-4" /> Westgard rules</CardTitle></CardHeader>
              <CardContent className="space-y-0">
                {WESTGARD_RULES.map((r) => (
                  <div key={r.rule} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-sm last:border-0">
                    <div><span className="font-mono font-semibold">{r.rule}</span><span className="block text-xs text-muted-foreground">{r.meaning}</span></div>
                    <Badge tone={r.action === "Warning" ? "warning" : "danger"}>{r.action}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
            {rejections.length === 0 ? (
              <Card><CardContent className="py-6 text-center text-sm text-muted-foreground"><CheckCircle2 className="mx-auto mb-2 size-6 text-brand-600" />No rejected runs in the last 30 days.</CardContent></Card>
            ) : (
              rejections.map(({ r, analyte, level, mean, sd }) => (
                <Card key={r.id} className="border-red-200 bg-red-50/40">
                  <CardHeader><CardTitle className="flex items-center gap-2 text-destructive"><OctagonX className="size-4" /> {fmtDate(r.runAt)} · run rejected</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <p>{analyte} L{level} = <b>{fmtV(r.value)}</b> ({r.zScore > 0 ? "+" : ""}{r.zScore.toFixed(1)} SD; mean {fmtV(mean)}, SD {fmtV(sd)}) · {(r.violations ?? []).join(", ")} at {fmtTime(r.runAt)}</p>
                    {r.correctiveAction ? (
                      <>
                        <p><b>Corrective action:</b> {r.correctiveAction}</p>
                        <p className="text-xs text-muted-foreground">{r.enteredByName}{r.reviewedByName ? ` · reviewed by ${r.reviewedByName}` : ""}</p>
                      </>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">Entered by {r.enteredByName} · corrective action pending</p>
                        {canManage && <CorrectiveActionButton runId={r.id} label={`${analyte} L${level}`} />}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
            <Card>
              <CardHeader><CardTitle>Control materials</CardTitle></CardHeader>
              <CardContent className="space-y-1.5">
                {qc.materials.map(({ m: mat, analyzerName }) => (
                  <div key={mat.id} className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5 text-sm last:border-0">
                    <div>
                      <p className={cn("font-medium", !mat.isActive && "text-muted-foreground line-through")}>{mat.analyte} · L{mat.level}</p>
                      <p className="text-xs text-muted-foreground">Lot {mat.lotNo} · {fmtV(mat.mean)} ± {fmtV(mat.sd)} {mat.unit ?? ""}{analyzerName ? ` · ${analyzerName}` : ""}{mat.expiryDate ? ` · exp ${fmtDate(mat.expiryDate)}` : ""}</p>
                    </div>
                    {canManage && <MaterialButton {...opts} material={{ id: mat.id, analyte: mat.analyte, testId: mat.testId, analyzerId: mat.analyzerId, level: mat.level, lotNo: mat.lotNo, unit: mat.unit, mean: mat.mean, sd: mat.sd, expiry: mat.expiryDate ? new Date(mat.expiryDate).toISOString().slice(0, 10) : "", isActive: mat.isActive }} />}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
