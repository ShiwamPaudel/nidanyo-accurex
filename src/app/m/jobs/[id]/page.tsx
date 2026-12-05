import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Phone, Navigation, Info, ReceiptText } from "lucide-react";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getJob } from "@/lib/queries/home-collection";
import { getOrderableCatalog } from "@/lib/queries/catalog";
import { loadRateCard, netRate } from "@/lib/pricing";
import { getLab } from "@/lib/queries/lab";
import { fmtDate, fmtTime, fmtRelative } from "@/lib/datetime";
import { ageLabel, cn, money } from "@/lib/utils";
import { JOB_STATUS } from "@/lib/job-status";
import { JobStepButton, TubeCard, AddonSheet, CompleteButton } from "../../m-ui";

export const metadata = { title: "Collection" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const job = await getJob(user.labId, id);
  if (!job) notFound();
  const isDesk = hasPermission(user, PERMISSIONS.HOME_COLLECTION_MANAGE);
  if (job.job.collectorId !== user.id && !isDesk) redirect("/m");

  const [catalog, card, { settings }] = await Promise.all([getOrderableCatalog(user.labId), loadRateCard(user.labId, job.bill?.clientId), getLab(user.labId)]);
  const cur = settings?.currency ?? "NPR";
  const price = (kind: "test" | "group", refId: string, catalogPrice: number) => (card ? netRate(card, kind, refId, catalogPrice) : catalogPrice);
  const offer = [
    ...catalog.groups.map((g) => ({ kind: "group" as const, refId: g.id, name: g.name, sub: `${g.kind === "package" ? "Package" : "Profile"} · ${g.testIds.length} tests`, price: price("group", g.id, g.price), isPackage: g.kind === "package" })),
    ...catalog.tests.map((t) => ({ kind: "test" as const, refId: t.id, name: t.name, sub: t.shortCode, price: price("test", t.id, t.price), isPackage: false })),
  ];

  const j = job.job;
  const st = JOB_STATUS[j.status];
  const open = !["delivered", "cancelled"].includes(j.status);
  const mapQuery = j.latitude && j.longitude ? `${j.latitude},${j.longitude}` : [j.address, j.landmark].filter(Boolean).join(", ");
  const phone = j.contactPhone ?? job.patientPhone;
  const waiting = job.tubes.filter((t) => t.status === "waiting" || t.status === "recollection");
  const steps: { key: string; label: string }[] = [
    { key: "assigned", label: "Assigned" },
    { key: "en_route", label: "On the way" },
    { key: "arrived", label: "At patient" },
    { key: "collected", label: "Collected" },
    { key: "delivered", label: "At lab" },
  ];

  return (
    <div className="space-y-3">
      <Link href="/m" className="inline-flex items-center gap-1 px-1 text-sm font-medium text-muted-foreground"><ArrowLeft className="size-4" /> All jobs</Link>

      <section className="rounded-2xl bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-bold leading-tight">{job.patientName}</p>
            <p className="text-sm capitalize text-muted-foreground">{job.gender} · {ageLabel(job.ageValue, job.ageUnit)} · {job.visitCode}</p>
            <p className="mt-1 text-sm font-semibold text-brand-700">{fmtDate(j.scheduledAt)} · {fmtTime(j.scheduledAt)}</p>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{st?.label}</span>
        </div>
        <p className="mt-3 text-sm">{j.address ?? "No address on file"}{j.landmark ? <span className="text-muted-foreground"> · {j.landmark}</span> : null}</p>
        {j.instructions && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-sm text-amber-900"><Info className="mt-0.5 size-4 shrink-0" />{j.instructions}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          {phone ? (
            <a href={`tel:${phone}`} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold active:bg-muted"><Phone className="size-4" /> Call</a>
          ) : (
            <span className="flex h-12 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">No phone</span>
          )}
          {mapQuery ? (
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold active:bg-muted"><Navigation className="size-4" /> Directions</a>
          ) : (
            <span className="flex h-12 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">No address</span>
          )}
        </div>
        {open && ["assigned", "en_route"].includes(j.status) && <div className="mt-3"><JobStepButton jobId={j.id} status={j.status as "assigned" | "en_route"} /></div>}
      </section>

      <section className="rounded-2xl bg-card px-4 py-3 shadow-card">
        <ol className="flex items-center justify-between">
          {steps.map((s, i) => {
            const t = j.statusTimes?.[s.key as keyof typeof j.statusTimes];
            const done = !!t;
            return (
              <li key={s.key} className="flex flex-1 flex-col items-center text-center">
                <span className={cn("flex size-6 items-center justify-center rounded-full text-[11px] font-bold", done ? "bg-brand-700 text-white" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                <span className={cn("mt-1 text-[10px] leading-tight", done ? "font-semibold" : "text-muted-foreground")}>{s.label}</span>
                {t ? <span className="text-[10px] text-muted-foreground">{fmtTime(new Date(t * 1000))}</span> : null}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="space-y-2">
        <p className="px-1 text-sm font-semibold">Tubes to collect · {job.tubes.length - waiting.length}/{job.tubes.length}</p>
        {job.tubes.map((t) => (
          <TubeCard
            key={t.id}
            jobId={j.id}
            canAct={open}
            tube={{ id: t.id, code: t.code, typeName: t.sampleTypeName ?? "Sample", colorHex: t.colorHex, status: t.status, tests: t.tests, collectedAt: t.collectedAt ? fmtTime(t.collectedAt) : null, received: !!t.receivedAt }}
          />
        ))}
      </section>

      <section className="rounded-2xl bg-card p-4 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold">Extra tests</p>
          {open && <AddonSheet jobId={j.id} currency={cur} offer={offer} />}
        </div>
        {job.addons.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">If the patient asks for more tests, send a request — the front desk adds them to the bill and the new tubes appear here.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {job.addons.map((a) => (
              <li key={a.id} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{a.items.map((i) => i.name).join(", ")}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", a.status === "pending" ? "bg-amber-100 text-amber-800" : a.status === "approved" ? "bg-green-100 text-green-800" : "bg-danger-50 text-destructive")}>
                    {a.status === "pending" ? "Waiting for desk" : a.status === "approved" ? "Approved" : "Declined"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {cur} {money(a.status === "approved" && a.amountAdded != null ? a.amountAdded : a.items.reduce((s, i) => s + i.price, 0))} · {fmtRelative(a.createdAt)}
                  {a.decisionNote ? ` · “${a.decisionNote}”` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {job.bill && (
        <section className="flex items-center justify-between rounded-2xl bg-card px-4 py-3 text-sm shadow-card">
          <span className="flex items-center gap-2 text-muted-foreground"><ReceiptText className="size-4" /> Bill {job.bill.code}</span>
          <span className="text-right">
            <span className="font-semibold tabular">{cur} {money(job.bill.grandTotal)}</span>
            <span className="block text-xs text-muted-foreground">{job.clientName ? `On ${job.clientName}'s account` : job.bill.dueAmount > 0 ? `Due ${money(job.bill.dueAmount)} — payable at the lab` : "Paid"}</span>
          </span>
        </section>
      )}

      {open && !["collected"].includes(j.status) && <CompleteButton jobId={j.id} missing={waiting.map((w) => w.sampleTypeName ?? "Sample")} />}
      {j.status === "collected" && (
        <Link href="/m?tab=handover" className="flex h-14 items-center justify-center rounded-2xl bg-brand-700 text-base font-semibold text-white shadow-card">Collected — hand over at the lab</Link>
      )}
    </div>
  );
}
