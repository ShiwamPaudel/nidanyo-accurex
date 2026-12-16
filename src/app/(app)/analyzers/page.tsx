import Link from "next/link";
import { Cpu, Monitor, Activity } from "lucide-react";
import { requireProvider } from "@/lib/auth/guard";
import { listBridges, listInterfaceAnalyzers, recentMessages, benchOptions } from "@/lib/queries/interface";
import { publicServerUrl } from "@/lib/interface/server-url";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDateTime, fmtRelative } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { RegisterBridgeButton, BridgeActions, AddAnalyzerButton, MessageLog } from "./interface-ui";

export const metadata = { title: "Interfacing" };

const TRANSPORT = { tcp_client: "TCP → analyzer", tcp_server: "TCP ← analyzer", serial: "RS-232" } as const;

export default async function AnalyzersPage({ searchParams }: { searchParams: Promise<{ log?: string }> }) {
  const user = await requireProvider();
  const sp = await searchParams;
  const [bridges, list, log, depts, serverUrl] = await Promise.all([
    listBridges(user.labId),
    listInterfaceAnalyzers(user.labId),
    recentMessages(user.labId, { status: sp.log && sp.log !== "all" ? sp.log : null, limit: 60 }),
    benchOptions(user.labId),
    publicServerUrl(),
  ]);
  const bridgeName = new Map(bridges.map((b) => [b.id, b]));
  const activeBridges = bridges.filter((b) => b.isActive).map((b) => ({ id: b.id, name: b.name }));

  return (
    <>
      <PageHeader
        title="Interfacing"
        actions={
          <>
            <RegisterBridgeButton serverUrl={serverUrl} />
            <AddAnalyzerButton departments={depts} bridges={activeBridges} />
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Cpu className="size-5" /> Machines</CardTitle></CardHeader>
            <CardContent className="p-0">
              {list.length === 0 ? (
                <div className="p-5"><EmptyState icon={Cpu} title="No machines yet" description="Add a machine to connect it." /></div>
              ) : (
                <div className="divide-y divide-border">
                  {list.map((a) => {
                    const br = a.bridgeId ? bridgeName.get(a.bridgeId) : null;
                    const live = a.protocol !== "file" && br?.online;
                    const state = a.protocol === "file" ? "file" : !br ? "unlinked" : !br.online ? "bridge_offline" : a.connection;
                    return (
                      <Link key={a.id} href={`/analyzers/${a.id}`} className={cn("flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-muted/50", !a.isActive && "opacity-60")}>
                        <span className={cn("flex size-10 items-center justify-center rounded-lg", live && a.connection === "connected" ? "bg-brand-50 text-brand-700" : state === "idle" ? "bg-amber-50 text-amber-700" : "bg-muted text-muted-foreground")}>
                          <Cpu className="size-5" />
                        </span>
                        <div className="min-w-0 flex-1 max-sm:basis-[70%]">
                          <p className="font-semibold">{a.name} {!a.isActive && <Badge>not in use</Badge>}</p>
                          <p className="text-xs text-muted-foreground">
                            {a.departmentName ?? "No bench"} · {a.protocol === "file" ? "CSV import" : `${a.protocol.toUpperCase()} · ${a.direction === "bi" ? (a.orderMode === "query" ? "bi-directional (host query)" : "bi-directional (batch)") : "results only"} · ${TRANSPORT[a.transport]}${a.transport === "serial" ? ` ${a.serialPort ?? ""}` : a.host ? ` ${a.host}:${a.port ?? ""}` : a.port ? ` :${a.port}` : ""}`}
                          </p>
                        </div>
                        <div className="text-xs sm:text-right text-muted-foreground">
                          <p>{a.channels} channel{a.channels === 1 ? "" : "s"} · {a.resultsToday} today</p>
                          <p>{a.lastResultAt ? `last result ${fmtRelative(a.lastResultAt)}` : "no results yet"}</p>
                        </div>
                        <StateBadge state={state} error={a.lastError} />
                        {a.autoVerify && <Badge tone="brand">auto-verify</Badge>}
                      </Link>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2"><Activity className="size-5" /> Interface log</CardTitle>
              <FilterTabs
                param="log"
                options={[
                  { value: "all", label: "All" },
                  { value: "error", label: "Errors" },
                  { value: "partial", label: "Partial" },
                  { value: "ok", label: "OK" },
                ]}
              />
            </CardHeader>
            <CardContent className="p-0">
              <MessageLog showAnalyzer rows={log.map((m) => ({ id: m.id, at: fmtDateTime(m.at), direction: m.direction, kind: m.kind, status: m.status, sampleCode: m.sampleCode, summary: m.summary, raw: m.raw, analyzerName: m.analyzerName }))} />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Monitor className="size-5" /> Bridge PCs</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {bridges.length === 0 && <p className="text-sm text-muted-foreground">No bridge PC registered.</p>}
              {bridges.map((b) => (
                <div key={b.id} className="rounded-xl border border-border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{b.name}</p>
                      <p className="text-xs text-muted-foreground">key …{b.keyHint} · {b.analyzers} analyzer{b.analyzers === 1 ? "" : "s"}</p>
                    </div>
                    {!b.isActive ? <Badge tone="danger">revoked</Badge> : b.online ? <Badge tone="success" dot>online</Badge> : <Badge tone="neutral" dot>offline</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {b.lastSeenAt ? `Last call ${fmtRelative(b.lastSeenAt)}${b.hostname ? ` from ${b.hostname}` : ""}${b.version ? ` · v${b.version}` : ""}` : "Never connected"}
                  </p>
                  <div className="mt-2"><BridgeActions bridge={b} serverUrl={serverUrl} /></div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function StateBadge({ state, error }: { state: string; error: string | null }) {
  if (state === "file") return <Badge tone="outline">file</Badge>;
  if (state === "unlinked") return <Badge tone="neutral">no bridge</Badge>;
  if (state === "bridge_offline") return <Badge tone="neutral" dot>bridge offline</Badge>;
  if (state === "connected") return <Badge tone="success" dot>connected</Badge>;
  if (state === "idle") return <Badge tone="warning" dot title={error ?? undefined}>{error ? "link error" : "waiting"}</Badge>;
  return <Badge tone="danger" dot title={error ?? undefined}>offline</Badge>;
}
