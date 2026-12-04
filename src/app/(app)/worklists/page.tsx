import Link from "next/link";
import { Cpu, ShieldCheck, Eye, Download, Loader, AlertTriangle, PencilLine, Clock3, Printer } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { benchDepartments, getWorklist, listAnalyzers, type WorklistStatus } from "@/lib/queries/worklists";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { fmtRelative } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { SendToAnalyzerButton, ImportResultsButton, AnalyzerFormButton } from "./worklist-ui";

export const metadata = { title: "Worklists" };

const STATUS: Record<WorklistStatus, { label: string; tone: "brand" | "warning" | "info" | "neutral" | "danger" | "success"; icon?: React.ComponentType<{ className?: string }> }> = {
  queued: { label: "Queued", tone: "neutral" },
  on_analyzer: { label: "On analyzer", tone: "info", icon: Loader },
  result_received: { label: "Result received", tone: "info", icon: Download },
  needs_review: { label: "Needs review", tone: "warning", icon: Eye },
  draft: { label: "Draft", tone: "neutral", icon: PencilLine },
  correction: { label: "Correction", tone: "danger", icon: AlertTriangle },
  awaiting_approval: { label: "Awaiting approval", tone: "warning", icon: Clock3 },
  auto_verified: { label: "Auto-verified", tone: "brand", icon: ShieldCheck },
};

export default async function WorklistsPage({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const user = await requirePermission(PERMISSIONS.WORKLIST_VIEW);
  const canRun = hasPermission(user, PERMISSIONS.ANALYZER_MANAGE);
  const canEnter = hasPermission(user, PERMISSIONS.RESULT_ENTER);
  const sp = await searchParams;
  const depts = await benchDepartments(user.labId);
  const dept = depts.find((d) => d.id === sp.dept) ?? depts.find((d) => d.name === "Biochemistry") ?? depts[0];
  const [rows, machines] = dept ? await Promise.all([getWorklist(user.labId, dept.id), listAnalyzers(user.labId, dept.id)]) : [[], []];
  const queued = rows.filter((r) => r.status === "queued").length;
  const analyzerName = new Map(machines.map((m) => [m.id, m.name]));

  return (
    <>
      <PageHeader
        title="Worklists"
        description="Bench-wise work queues — orders go to the analyzer, results come back on their own"
        actions={
          dept && (
            <>
              <a href={`/print/worklist?dept=${dept.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><Printer className="size-4" /> Print worklist</a>
              <a href={`/api/worklist?dept=${dept.id}`} className={buttonVariants({ variant: "outline" })}><Download className="size-4" /> Order file</a>
              {canRun && <ImportResultsButton analyzers={machines.map((m) => ({ id: m.id, name: m.name }))} />}
              {canRun && <SendToAnalyzerButton departmentId={dept.id} analyzers={machines.filter((m) => m.connection !== "offline").map((m) => ({ id: m.id, name: m.name }))} queued={queued} />}
            </>
          )
        }
      />

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
        {depts.map((d) => (
          <Link
            key={d.id}
            href={`/worklists?dept=${d.id}`}
            className={cn("whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold", d.id === dept?.id ? "border-brand-700 text-brand-700" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {d.name}
          </Link>
        ))}
      </div>

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {machines.map((m) => (
          <Card key={m.id}>
            <CardContent className="flex items-center gap-3 pt-5">
              <span className={cn("flex size-10 items-center justify-center rounded-lg", m.connection === "connected" ? "bg-brand-50 text-brand-700" : m.connection === "idle" ? "bg-amber-50 text-amber-700" : "bg-muted text-muted-foreground")}>
                <Cpu className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{m.name}</p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={cn("inline-block size-2 rounded-full", m.connection === "connected" ? "bg-green-500" : m.connection === "idle" ? "bg-amber-500" : "bg-gray-400")} />
                  {m.connection === "connected" ? "Connected" : m.connection === "idle" ? "Idle" : "Offline"} · {m.lastResultAt ? `last result ${fmtRelative(m.lastResultAt)}` : "no results yet"} · {m.resultsToday} today
                </p>
                {m.notes && <p className="truncate text-xs text-muted-foreground">{m.notes}</p>}
              </div>
              {canRun && <AnalyzerFormButton departments={depts} analyzer={{ id: m.id, name: m.name, departmentId: m.departmentId, protocol: m.protocol, connection: m.connection, notes: m.notes }} />}
            </CardContent>
          </Card>
        ))}
        {canRun && dept && (
          <Card className="border-dashed">
            <CardContent className="flex h-full items-center justify-center pt-5"><AnalyzerFormButton departments={depts} defaultDepartmentId={dept.id} /></CardContent>
          </Card>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Cpu} title="Bench is clear" description={`No ${dept?.name ?? ""} tubes waiting. Collected samples appear here automatically.`} />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Pos</TH>
                <TH>Sample ID</TH>
                <TH>Patient</TH>
                <TH>Client</TH>
                <TH>Tests</TH>
                <TH>Priority</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => {
                const st = STATUS[r.status];
                const Icon = st.icon;
                return (
                  <TR key={r.sample.sampleId}>
                    <TD className="tabular font-semibold">{String(r.pos).padStart(2, "0")}</TD>
                    <TD className="whitespace-nowrap font-mono font-semibold">
                      {canEnter ? <Link href={`/results/${r.sample.visitId}`} className="hover:text-brand-700 hover:underline">{r.sample.sampleCode}</Link> : r.sample.sampleCode}
                    </TD>
                    <TD>{r.sample.patientName} <span className="text-muted-foreground">· {r.sample.gender?.[0]?.toUpperCase()} {r.sample.ageValue ?? ""}</span></TD>
                    <TD>{r.sample.clientName ?? "Walk-in"}</TD>
                    <TD className="max-w-[280px]">{r.tests.join(", ")}</TD>
                    <TD>{r.sample.priority === "urgent" ? <Badge tone="danger">STAT</Badge> : "Routine"}</TD>
                    <TD>
                      <Badge tone={st.tone}>{Icon && <Icon className="size-3" />} {st.label}{r.note ? ` · ${r.note}` : ""}</Badge>
                      {r.status === "on_analyzer" && r.analyzerId && <span className="block text-xs text-muted-foreground">{analyzerName.get(r.analyzerId) ?? ""}</span>}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
