import Link from "next/link";
import { PackageOpen, Truck, CheckCircle2, ScanBarcode } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listManifests, pendingInHouse, getSampleForReceiving, receivingToday } from "@/lib/queries/receiving";
import { clientOptions } from "@/lib/queries/clients";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/dashboard/stat-card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { fmtRelative } from "@/lib/datetime";
import { ScanBox, NewManifestButton } from "./receiving-ui";
import { TubeTable } from "./tube-table";

export const metadata = { title: "Sample Receiving" };

export default async function ReceivingPage({ searchParams }: { searchParams: Promise<{ sample?: string }> }) {
  const user = await requirePermission(PERMISSIONS.SAMPLE_RECEIVE);
  const sp = await searchParams;
  const [manifests, inHouse, clients, today, scanned] = await Promise.all([
    listManifests(user.labId),
    pendingInHouse(user.labId),
    clientOptions(user.labId),
    receivingToday(user.labId),
    sp.sample ? getSampleForReceiving(user.labId, sp.sample) : Promise.resolve(null),
  ]);
  const open = manifests.filter((m) => m.status !== "received");
  const done = manifests.filter((m) => m.status === "received");

  return (
    <>
      <PageHeader
        title="Sample Receiving"
        description="Scan the courier box from a collection centre — every tube is checked in, timed and inspected"
        actions={<NewManifestButton clients={clients.filter((c) => c.type === "collection_centre" || c.type === "hospital" || c.type === "clinic").map((c) => ({ id: c.id, name: c.name }))} />}
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <Card><CardContent className="pt-5"><p className="mb-2 text-sm font-medium text-muted-foreground">Scan a tube or manifest barcode</p><ScanBox /></CardContent></Card>
        <StatCard label="Boxes in transit" value={open.length} sub={`${open.reduce((s, m) => s + m.expected, 0)} tubes on the way`} icon={Truck} tone="info" />
        <StatCard label="Received today" value={today.received} sub="tubes checked in" icon={CheckCircle2} />
        <StatCard label="Rejected today" value={today.rejected} sub="recollection requested" icon={PackageOpen} tone="danger" />
      </div>

      {scanned && (
        <div className="mb-6">
          <p className="mb-2 text-sm font-semibold">Scanned tube</p>
          <TubeTable rows={[scanned]} canAct />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Manifests</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {manifests.length === 0 && <p className="text-sm text-muted-foreground">No manifests this week.</p>}
              {[...open, ...done].map((m) => (
                <Link key={m.id} href={`/receiving/${m.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:border-brand-600 hover:bg-surface">
                  <div>
                    <p className="font-mono font-semibold">{m.code}</p>
                    <p className="text-sm text-muted-foreground">{m.clientName ?? "—"}{m.courierName ? ` · ${m.courierName}` : ""} · packed {fmtRelative(m.packedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm tabular text-muted-foreground">{m.received}/{m.expected} tubes{m.rejected ? ` · ${m.rejected} rejected` : ""}</span>
                    {m.status === "received" ? <Badge tone="success">Received</Badge> : m.status === "receiving" ? <Badge tone="warning">Receiving</Badge> : <Badge tone="info">In transit</Badge>}
                  </div>
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
        <div>
          <Card>
            <CardHeader><CardTitle>In-house tubes to receive</CardTitle></CardHeader>
            <CardContent>
              {inHouse.length === 0 ? (
                <EmptyState icon={ScanBarcode} title="All caught up" description="Every tube collected here has reached the bench." className="py-8" />
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {inHouse.slice(0, 15).map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2">
                      <Link href={`/receiving?sample=${s.id}`} className="font-mono font-semibold text-info hover:underline">{s.code}</Link>
                      <span className="truncate text-muted-foreground">{s.patientName} · {s.sampleTypeName}</span>
                    </li>
                  ))}
                  {inHouse.length > 15 && <li className="text-xs text-muted-foreground">+{inHouse.length - 15} more — scan to receive</li>}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
