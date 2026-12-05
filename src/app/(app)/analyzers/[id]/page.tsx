import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Cable, ListTree, TestTube2, Activity } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { analyzerDetail, benchOptions, listBridges, recentMessages } from "@/lib/queries/interface";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtDateTime, fmtRelative } from "@/lib/datetime";
import { AnalyzerForm, ChannelMap, TestConsole, MessageLog } from "../interface-ui";

export const metadata = { title: "Analyzer" };

export default async function AnalyzerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.ANALYZER_MANAGE);
  const { id } = await params;
  const [detail, depts, bridges, log] = await Promise.all([analyzerDetail(user.labId, id), benchOptions(user.labId), listBridges(user.labId), recentMessages(user.labId, { analyzerId: id, limit: 80 })]);
  if (!detail) notFound();
  const a = detail.analyzer;
  const bridge = bridges.find((b) => b.id === a.bridgeId);

  return (
    <>
      <Link href="/analyzers" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Analyzers & Interface</Link>
      <PageHeader
        title={a.name}
        description={a.protocol === "file" ? "Results imported from the analyzer's export file" : `${a.protocol.toUpperCase()} · ${a.direction === "bi" ? "bi-directional" : "results only"} · ${bridge ? `via ${bridge.name}` : "no bridge assigned"}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {a.protocol !== "file" && (bridge?.online ? <Badge tone="success" dot>bridge online</Badge> : <Badge dot>bridge offline</Badge>)}
            {a.protocol !== "file" && bridge?.online && <Badge tone={a.connection === "connected" ? "success" : a.connection === "idle" ? "warning" : "danger"} dot>analyzer {a.connection}</Badge>}
            {a.lastSeenAt && <span className="text-xs text-muted-foreground">link checked {fmtRelative(a.lastSeenAt)}</span>}
          </div>
        }
      />
      {a.lastError && <div className="mb-4 rounded-xl border border-red-200 bg-danger-50 px-4 py-3 text-sm text-destructive">Last link error: {a.lastError}</div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Cable className="size-5" /> Connection</CardTitle></CardHeader>
            <CardContent>
              <AnalyzerForm
                departments={depts}
                bridges={bridges.filter((b) => b.isActive || b.id === a.bridgeId).map((b) => ({ id: b.id, name: b.name }))}
                initial={{
                  id: a.id,
                  name: a.name,
                  departmentId: a.departmentId,
                  protocol: a.protocol,
                  bridgeId: a.bridgeId,
                  direction: a.direction,
                  orderMode: a.orderMode,
                  transport: a.transport,
                  host: a.host,
                  port: a.port,
                  serialPort: a.serialPort,
                  baudRate: a.baudRate,
                  autoVerify: a.autoVerify,
                  qcPrefix: a.qcPrefix,
                  driverOptions: a.driverOptions ? JSON.stringify(a.driverOptions, null, 2) : null,
                  notes: a.notes,
                  isActive: a.isActive,
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ListTree className="size-5" /> Channel map</CardTitle>
              <p className="text-sm text-muted-foreground">The analyzer&apos;s own code for each test or parameter. Used both ways — codes go down in orders, results come back onto the mapped parameter. One code may serve several tests (GLU for fasting, PP and random glucose); the result lands on whichever is ordered on the tube.</p>
            </CardHeader>
            <CardContent>
              <ChannelMap
                analyzerId={a.id}
                maps={detail.maps.map((m) => ({ id: m.id, analyzerCode: m.analyzerCode, testId: m.testId, parameterId: m.parameterId, testName: m.testName, testCode: m.testCode, paramName: m.paramName, unit: m.unit, factor: m.factor, decimals: m.decimals, sendInOrders: m.sendInOrders, isActive: m.isActive }))}
                tests={detail.tests.map((t) => ({ id: t.id, name: t.name, shortCode: t.shortCode, onBench: t.onBench, unit: t.unit, params: t.params.map((p) => ({ id: p.id, name: p.name, unit: p.unit })) }))}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><TestTube2 className="size-5" /> Test the link</CardTitle></CardHeader>
            <CardContent><TestConsole analyzerId={a.id} bidirectional={a.direction === "bi"} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-5" /> Messages</CardTitle></CardHeader>
            <CardContent className="p-0">
              <MessageLog rows={log.map((m) => ({ id: m.id, at: fmtDateTime(m.at), direction: m.direction, kind: m.kind, status: m.status, sampleCode: m.sampleCode, summary: m.summary, raw: m.raw, analyzerName: m.analyzerName }))} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
