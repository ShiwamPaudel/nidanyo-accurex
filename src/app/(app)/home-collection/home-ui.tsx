"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, Pencil, X, Check, Search, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { cn, money } from "@/lib/utils";
import { saveJob, cancelJob, decideAddon, searchVisitsToAssign } from "@/lib/actions/home-collection-actions";

type Collector = { id: string; name: string };
type JobForm = { id?: string; visitId: string; collectorId: string; scheduledAt: string; address: string; landmark: string; contactPhone: string; instructions: string };

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const nextSlot = () => {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return toLocalInput(d.toISOString());
};

export function DayPicker({ value }: { value: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  return (
    <Input
      type="date"
      value={value}
      className="w-44"
      aria-label="Day"
      onChange={(e) => {
        const q = new URLSearchParams(sp.toString());
        if (e.target.value) q.set("day", e.target.value);
        else q.delete("day");
        router.push(`${pathname}?${q.toString()}`);
      }}
    />
  );
}

export function AssignJobButton({ collectors }: { collectors: Collector[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={collectors.length === 0}><Plus className="size-4" /> Assign collection</Button>
      {open && <JobModal collectors={collectors} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EditJobButton({ collectors, job }: { collectors: Collector[]; job: Omit<JobForm, "scheduledAt"> & { id: string; scheduledAt: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="icon-sm" onClick={() => setOpen(true)} aria-label="Re-assign or re-schedule"><Pencil className="size-4" /></Button>
      {open && <JobModal collectors={collectors} initial={{ ...job, scheduledAt: toLocalInput(job.scheduledAt) }} onClose={() => setOpen(false)} />}
    </>
  );
}

function JobModal({ collectors, initial, onClose }: { collectors: Collector[]; initial?: JobForm; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState<JobForm>(initial ?? { visitId: "", collectorId: collectors.length === 1 ? collectors[0].id : "", scheduledAt: nextSlot(), address: "", landmark: "", contactPhone: "", instructions: "" });
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ visitId: string; visitCode: string; patientName: string; phone: string | null; address: string | null }[]>([]);
  const [picked, setPicked] = useState<string>("");
  const set = (k: keyof JobForm, v: string) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (initial) return;
    const t = setTimeout(async () => {
      const r = await searchVisitsToAssign(q);
      if (r.ok) setResults(r.data);
    }, 250);
    return () => clearTimeout(t);
  }, [q, initial]);

  function submit() {
    if (!form.visitId) return toast.error("Pick the visit to collect");
    start(async () => {
      const res = await saveJob({ ...form, scheduledAt: new Date(form.scheduledAt).toISOString() });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        onClose();
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? "Re-assign / re-schedule" : "Assign a home collection"}
      description={initial ? "Change the collector, time or address. The collector's phone updates on its next refresh." : "Pick a visit that is billed and waiting for collection."}
      size="lg"
      footer={<><Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button><Button onClick={submit} loading={pending}>{initial ? "Save" : "Assign"}</Button></>}
    >
      <div className="space-y-4">
        {!initial && (
          <div>
            <div className="relative mb-2">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Search visit no., patient or phone…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            </div>
            <div className="scroll-thin max-h-48 space-y-1 overflow-y-auto">
              {results.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">No billed visits waiting for collection{q ? " match" : ""}.</p>}
              {results.map((r) => (
                <button
                  key={r.visitId}
                  type="button"
                  onClick={() => {
                    setPicked(`${r.visitCode} · ${r.patientName}`);
                    setForm((f) => ({ ...f, visitId: r.visitId, address: f.address || r.address || "", contactPhone: f.contactPhone || r.phone || "" }));
                  }}
                  className={cn("flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm", form.visitId === r.visitId ? "border-brand-600 bg-brand-50" : "border-border hover:bg-surface")}
                >
                  <span><span className="font-medium">{r.patientName}</span> <span className="text-xs text-muted-foreground">{r.phone ?? ""}</span><span className="block truncate text-xs text-muted-foreground">{r.address ?? "No address on file"}</span></span>
                  <Badge tone="neutral">{r.visitCode}</Badge>
                </button>
              ))}
            </div>
            {picked && <p className="mt-2 text-sm">Selected: <span className="font-semibold">{picked}</span></p>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Collector" required>
            <Select value={form.collectorId} onChange={(e) => set("collectorId", e.target.value)}>
              <option value="">Choose…</option>
              {collectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Visit time" required><Input type="datetime-local" value={form.scheduledAt} onChange={(e) => set("scheduledAt", e.target.value)} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Address"><Input value={form.address} onChange={(e) => set("address", e.target.value)} /></Field>
          <Field label="Landmark"><Input value={form.landmark} onChange={(e) => set("landmark", e.target.value)} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact phone"><Input value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} /></Field>
          <Field label="Instructions"><Input value={form.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="Fasting, floor, gate code…" /></Field>
        </div>
      </div>
    </Modal>
  );
}

export function CancelJobButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="ghost" size="icon-sm" className="text-destructive" onClick={() => setOpen(true)} aria-label="Cancel job"><X className="size-4" /></Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Cancel home collection"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Keep</Button>
            <Button variant="danger" loading={pending} onClick={() => start(async () => { const r = await cancelJob({ jobId, reason }); if (r.ok) { toast.success(r.message ?? ""); setOpen(false); router.refresh(); } else toast.error(r.error); })}>Cancel job</Button>
          </>
        }
      >
        <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Patient will come to the lab / not reachable…" autoFocus /></Field>
        <p className="mt-2 text-xs text-muted-foreground">The visit and bill stay as they are; the tubes go back to the normal collection queue.</p>
      </Modal>
    </>
  );
}

type AddonReq = {
  id: string;
  items: { kind: "test" | "group"; refId: string; name: string; price: number }[];
  note: string | null;
  requestedByName: string | null;
  createdAt: string;
  ago: string;
  visitId: string;
  visitCode: string;
  patientName: string;
  clientName: string | null;
  jobCode: string | null;
};

export function AddonRequestCard({ request: r, currency }: { request: AddonReq; currency: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [keep, setKeep] = useState<Set<string>>(new Set(r.items.map((i) => `${i.kind}:${i.refId}`)));
  const [declineOpen, setDeclineOpen] = useState(false);
  const [note, setNote] = useState("");
  const total = r.items.filter((i) => keep.has(`${i.kind}:${i.refId}`)).reduce((s, i) => s + i.price, 0);

  function approve() {
    start(async () => {
      const res = await decideAddon({ requestId: r.id, approve: true, keepKeys: [...keep] });
      if (res.ok) {
        toast.success(res.message ?? "Approved");
        router.refresh();
      } else toast.error(res.error);
    });
  }
  function decline() {
    start(async () => {
      const res = await decideAddon({ requestId: r.id, approve: false, note });
      if (res.ok) {
        toast.success(res.message ?? "Declined");
        setDeclineOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{r.patientName} <Link href={`/visits/${r.visitId}`} className="ml-1 text-xs font-medium text-info hover:underline">{r.visitCode}</Link></p>
          <p className="text-xs text-muted-foreground">{r.requestedByName ?? "Collector"} · {r.ago}{r.jobCode ? ` · ${r.jobCode}` : ""}{r.clientName ? ` · ${r.clientName} rates` : " · walk-in rates"}</p>
        </div>
        <Badge tone="warning">Pending</Badge>
      </div>
      <ul className="mb-2 space-y-1">
        {r.items.map((i) => {
          const k = `${i.kind}:${i.refId}`;
          return (
            <li key={k} className="flex items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={keep.has(k)} onChange={(e) => setKeep((s) => { const n = new Set(s); if (e.target.checked) n.add(k); else n.delete(k); return n; })} className="size-4 accent-[#075323]" />
                {i.name}{i.kind === "group" && <Badge tone="info">profile</Badge>}
              </label>
              <span className="tabular">{money(i.price)}</span>
            </li>
          );
        })}
      </ul>
      {r.note && <p className="mb-2 flex items-start gap-1.5 rounded-lg bg-surface px-2 py-1.5 text-xs"><MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />{r.note}</p>}
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <span className="text-sm">Adds <span className="font-semibold tabular">{currency} {money(total)}</span> to the bill</span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDeclineOpen(true)} disabled={pending}>Decline</Button>
          <Button size="sm" onClick={approve} loading={pending} disabled={keep.size === 0}><Check className="size-4" /> Approve{keep.size < r.items.length ? ` ${keep.size}` : ""}</Button>
        </div>
      </div>
      <Modal
        open={declineOpen}
        onClose={() => setDeclineOpen(false)}
        title="Decline add-on request"
        size="sm"
        footer={<><Button variant="outline" onClick={() => setDeclineOpen(false)} disabled={pending}>Back</Button><Button variant="danger" onClick={decline} loading={pending}>Decline</Button></>}
      >
        <Field label="Message for the collector" required><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Needs doctor's request — ask patient to visit the lab" autoFocus /></Field>
      </Modal>
    </div>
  );
}
