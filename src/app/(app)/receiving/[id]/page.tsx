import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PackageCheck, Clock3, MessageSquareWarning, Thermometer, Printer } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getManifest } from "@/lib/queries/receiving";
import { PageHeader } from "@/components/ui/page";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtTime, fmtDateTime } from "@/lib/datetime";
import { ScanBox, AcceptAllButton, CloseManifestButton } from "../receiving-ui";
import { TubeTable } from "../tube-table";

export const metadata = { title: "Manifest" };

function minutesLabel(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export default async function ManifestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ focus?: string }> }) {
  const user = await requirePermission(PERMISSIONS.SAMPLE_RECEIVE);
  const { id } = await params;
  const sp = await searchParams;
  const data = await getManifest(user.labId, id);
  if (!data) notFound();
  const { manifest: m, client, items, stats } = data;
  const closed = m.status === "received";
  const transitMs = m.packedAt && m.receivedAt ? new Date(m.receivedAt).getTime() - new Date(m.packedAt).getTime() : null;
  const tempOk = m.temperatureC == null || (m.temperatureC >= 2 && m.temperatureC <= 8);
  const discrepancies = closed
    ? (m.notes ?? "").split("\n").filter(Boolean)
    : items.filter((s) => s.status === "recollection" || s.status === "rejected").map((s) => `${s.code} ${s.receiveCondition?.toLowerCase() ?? "rejected"} → recollection requested from centre.`);

  return (
    <>
      <PageHeader
        title={`Manifest ${m.code}`}
        description={`${client?.name ?? "—"} · ${items.length} tube${items.length === 1 ? "" : "s"}`}
        actions={
          <>
            <Link href="/receiving" className={buttonVariants({ variant: "outline", className: "max-lg:hidden" })}><ArrowLeft className="size-4" /> Receiving</Link>
            <a href={`/print/manifest/${m.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><Printer className="size-4" /> Print receipt</a>
            {!closed && <CloseManifestButton manifestId={m.id} temperatureC={m.temperatureC} />}
            {!closed && <AcceptAllButton manifestId={m.id} pendingCount={stats.pending} />}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[2.2fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-3 pt-5">
              {!closed && <ScanBox manifestId={m.id} placeholder="Scan each tube in the box" />}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                <span className="text-muted-foreground">From <b className="text-foreground">{client?.name ?? "—"}</b></span>
                <span className="text-muted-foreground">Courier <b className="text-foreground">{m.courierName ?? "—"}</b></span>
                <span className="text-muted-foreground">Packed <b className="text-foreground">{fmtTime(m.packedAt)}</b></span>
                <span className="text-muted-foreground">Received <b className="text-foreground">{m.receivedAt ? fmtTime(m.receivedAt) : "—"}</b></span>
                {m.temperatureC != null && (
                  <Badge tone={tempOk ? "brand" : "danger"}><Thermometer className="size-3" /> Box {m.temperatureC} °C · {tempOk ? "OK" : "Out of range"}</Badge>
                )}
                {closed ? <Badge tone="success">Closed {fmtDateTime(m.updatedAt)}</Badge> : <Badge tone="info">{m.status === "receiving" ? "Receiving" : "In transit"}</Badge>}
              </div>
            </CardContent>
          </Card>
          <TubeTable rows={items} canAct={!closed} closed={closed} focusId={sp.focus} />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><PackageCheck className="size-[18px] text-brand-700" /> Manifest check</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
              <div><p className="text-xs text-muted-foreground">Expected</p><p className="text-2xl font-bold tabular">{stats.expected}</p></div>
              <div><p className="text-xs text-muted-foreground">Received</p><p className="text-2xl font-bold tabular text-brand-700">{stats.received}</p></div>
              <div><p className="text-xs text-muted-foreground">Rejected</p><p className="text-2xl font-bold tabular text-destructive">{stats.rejected}</p></div>
              <div><p className="text-xs text-muted-foreground">{closed ? "Missing" : "To scan"}</p><p className="text-2xl font-bold tabular text-amber-700">{closed ? stats.missing : stats.pending}</p></div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Clock3 className="size-[18px] text-brand-700" /> Transit time</CardTitle></CardHeader>
            <CardContent>
              {transitMs != null ? (
                <>
                  <p className="text-2xl font-bold">{minutesLabel(transitMs)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{transitMs <= 2 * 3600_000 ? "Within the 2-hour limit for serum" : "Over the 2-hour limit — check stability"}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Starts when the first tube is scanned.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><MessageSquareWarning className="size-[18px] text-brand-700" /> Discrepancy</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              {discrepancies.length === 0 ? <p className="text-muted-foreground">None so far.</p> : discrepancies.map((d, i) => <p key={i}>{d}</p>)}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
