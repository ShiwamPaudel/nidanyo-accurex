import Link from "next/link";
import { Bike, MapPin, Phone, TestTube, Clock, CheckCircle2, Truck, Smartphone } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listJobs, listCollectors, pendingAddons, recentAddonDecisions } from "@/lib/queries/home-collection";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { fmtDate, fmtTime, fmtRelative } from "@/lib/datetime";
import { ageLabel, money } from "@/lib/utils";
import { JOB_STATUS } from "@/lib/job-status";
import { AssignJobButton, EditJobButton, CancelJobButton, AddonRequestCard, DayPicker } from "./home-ui";

export const metadata = { title: "Home Collection" };

export default async function HomeCollectionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.HOME_COLLECTION_MANAGE);
  const sp = await searchParams;
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? new Date(`${sp.day}T12:00:00+05:45`) : new Date();
  const status = sp.status ?? "all";
  const collectorId = sp.collector || undefined;
  const [jobs, allDay, collectors, addons, decided, { settings }] = await Promise.all([
    listJobs(user.labId, { day, status, collectorId }),
    listJobs(user.labId, { day }),
    listCollectors(user.labId),
    pendingAddons(user.labId),
    recentAddonDecisions(user.labId),
    getLab(user.labId),
  ]);
  const cur = settings?.currency ?? "NPR";
  const count = (s: string[]) => allDay.filter((j) => s.includes(j.job.status)).length;
  const collectorOpts = collectors.map((c) => ({ id: c.id, name: c.name }));

  return (
    <>
      <PageHeader
        title="Home Collection"
        description="Bills are made here; collectors draw the tubes at the patient's home or collection point and hand them over at the lab."
        actions={
          <>
            <a href="/m" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"><Smartphone className="size-4" /> Collector app</a>
            <AssignJobButton collectors={collectorOpts} />
          </>
        }
      />

      {addons.length > 0 && (
        <Card className="mb-6 border-amber-300 bg-amber-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75" /><span className="relative inline-flex size-2.5 rounded-full bg-amber-500" /></span>
              Add-on tests waiting for approval · {addons.length}
            </CardTitle>
            <p className="text-sm text-muted-foreground">The patient asked the collector for more tests. Approving adds them to the visit and the bill at the patient&apos;s rate; new tubes appear on the collector&apos;s phone.</p>
          </CardHeader>
          <CardContent className="grid gap-3 lg:grid-cols-2">
            {addons.map((a) => (
              <AddonRequestCard
                key={a.r.id}
                currency={cur}
                request={{
                  id: a.r.id,
                  items: a.r.items,
                  note: a.r.note,
                  requestedByName: a.r.requestedByName,
                  createdAt: a.r.createdAt.toISOString(),
                  ago: fmtRelative(a.r.createdAt),
                  visitId: a.r.visitId,
                  visitCode: a.visitCode,
                  patientName: a.patientName,
                  clientName: a.clientName,
                  jobCode: a.jobCode,
                }}
              />
            ))}
          </CardContent>
        </Card>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Booked" value={String(allDay.filter((j) => j.job.status !== "cancelled").length)} sub={fmtDate(day)} icon={Bike} />
        <StatCard label="Out in the field" value={String(count(["assigned", "en_route", "arrived"]))} sub={`${count(["en_route"])} on the way · ${count(["arrived"])} at patient`} icon={Clock} tone="warning" />
        <StatCard label="Collected, not at lab" value={String(count(["collected"]))} sub="waiting for hand-over" icon={TestTube} tone="info" />
        <StatCard label="Handed over" value={String(count(["delivered"]))} sub="received through Sample Receiving" icon={CheckCircle2} tone="brand" />
      </div>

      {collectors.length === 0 && (
        <Card className="mb-6"><CardContent className="pt-5 text-sm text-muted-foreground">No collectors yet. Create a user with the <span className="font-semibold text-foreground">Field Collector</span> role in Settings → Users; they sign in on their phone and land straight in the collector app.</CardContent></Card>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <DayPicker value={sp.day ?? ""} />
          <form className="flex items-center gap-2">
            {sp.day && <input type="hidden" name="day" value={sp.day} />}
            <select name="collector" defaultValue={collectorId ?? ""} className="h-10 rounded-lg border border-border bg-card px-3 text-sm" aria-label="Collector">
              <option value="">All collectors</option>
              {collectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button className="h-10 rounded-lg border border-border px-3 text-sm hover:bg-muted">Filter</button>
          </form>
        </div>
        <FilterTabs
          param="status"
          options={[
            { value: "all", label: "All" },
            { value: "open", label: "Open (any day)" },
            { value: "collected", label: "Collected" },
            { value: "delivered", label: "At lab" },
            { value: "cancelled", label: "Cancelled" },
          ]}
        />
      </div>

      {jobs.length === 0 ? (
        <EmptyState icon={Bike} title="No home collections" description="Tick “Send a collector” when creating a visit, or assign one here for a visit already billed." />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Time</TH>
                <TH>Patient</TH>
                <TH>Address</TH>
                <TH>Collector</TH>
                <TH>Tubes</TH>
                <TH>Status</TH>
                <TH className="text-right">Actions</TH>
              </TR>
            </THead>
            <TBody>
              {jobs.map((j) => {
                const st = JOB_STATUS[j.job.status];
                const lastStep = Object.entries(j.job.statusTimes ?? {}).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0];
                return (
                  <TR key={j.job.id}>
                    <TD className="whitespace-nowrap">
                      <span className="font-semibold tabular">{fmtTime(j.job.scheduledAt)}</span>
                      <span className="block text-xs text-muted-foreground">{j.job.code}</span>
                    </TD>
                    <TD>
                      <Link href={`/visits/${j.job.visitId}`} className="font-medium hover:text-brand-700 hover:underline">{j.patientName}</Link>
                      {j.priority === "urgent" && <Badge tone="danger" className="ml-1">Urgent</Badge>}
                      <span className="block text-xs text-muted-foreground capitalize">{j.visitCode} · {j.gender?.[0]} {ageLabel(j.ageValue, j.ageUnit)}{j.clientName ? ` · ${j.clientName}` : ""}</span>
                    </TD>
                    <TD className="max-w-[260px]">
                      <span className="flex items-start gap-1 text-sm"><MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /> <span className="line-clamp-2">{j.job.address ?? "—"}{j.job.landmark ? ` (${j.job.landmark})` : ""}</span></span>
                      {j.job.contactPhone && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Phone className="size-3" /> {j.job.contactPhone}</span>}
                    </TD>
                    <TD>{j.job.collectorName ?? "—"}</TD>
                    <TD>
                      <span className="tabular font-medium">{j.tubesCollected}/{j.tubesTotal}</span>
                      {j.pendingAddons > 0 && <Badge tone="warning" className="ml-1">+ add-on</Badge>}
                    </TD>
                    <TD>
                      <Badge tone={st?.tone ?? "neutral"} dot>{st?.label ?? j.job.status}</Badge>
                      {lastStep && lastStep[1] && <span className="block text-xs text-muted-foreground">{fmtRelative(new Date(lastStep[1] * 1000))}</span>}
                      {j.job.status === "delivered" && j.job.manifestId && <Link href={`/receiving/${j.job.manifestId}`} className="block text-xs text-info hover:underline"><Truck className="mr-0.5 inline size-3" />manifest</Link>}
                      {j.job.cancelReason && <span className="block text-xs text-destructive">{j.job.cancelReason}</span>}
                    </TD>
                    <TD>
                      {!["delivered", "cancelled"].includes(j.job.status) && (
                        <div className="flex items-center justify-end gap-1">
                          <EditJobButton
                            collectors={collectorOpts}
                            job={{
                              id: j.job.id,
                              visitId: j.job.visitId,
                              collectorId: j.job.collectorId ?? "",
                              scheduledAt: j.job.scheduledAt.toISOString(),
                              address: j.job.address ?? "",
                              landmark: j.job.landmark ?? "",
                              contactPhone: j.job.contactPhone ?? "",
                              instructions: j.job.instructions ?? "",
                            }}
                          />
                          <CancelJobButton jobId={j.job.id} />
                        </div>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </TableWrap>
      )}

      {decided.length > 0 && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Recent add-on decisions</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {decided.map((d) => (
              <div key={d.r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm last:border-0">
                <span>
                  <Badge tone={d.r.status === "approved" ? "success" : "danger"}>{d.r.status === "approved" ? "Approved" : "Declined"}</Badge>{" "}
                  <Link href={`/visits/${d.r.visitId}`} className="font-medium hover:underline">{d.visitCode}</Link> · {d.patientName} · {d.r.items.map((i) => i.name).join(", ")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {d.r.status === "approved" && d.r.amountAdded ? `+${cur} ${money(d.r.amountAdded)} · ` : ""}
                  {d.r.decidedByName} · {fmtRelative(d.r.decidedAt)}{d.r.decisionNote ? ` · “${d.r.decisionNote}”` : ""}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}
