"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Send, PackageCheck, X, Pencil, Search, FlaskConical } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { findSendoutCandidates, createSendouts, updateSendout, savePartnerLab } from "@/lib/actions/sendout-actions";

type Candidate = { visitId: string; visitCode: string; patientName: string; tests: { id: string; testName: string }[] };

export function NewSendoutButton({ partners }: { partners: { id: string; name: string; turnaroundDays: number }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [visitCode, setVisitCode] = useState("");
  const [cand, setCand] = useState<Candidate | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? "");
  const [cost, setCost] = useState(0);
  const [tracking, setTracking] = useState("");
  const [sendNow, setSendNow] = useState(true);

  function find() {
    start(async () => {
      const res = await findSendoutCandidates(visitCode);
      if (res.ok) {
        setCand(res.data);
        setPicked([]);
      } else {
        setCand(null);
        toast.error(res.error);
      }
    });
  }
  function submit() {
    start(async () => {
      const res = await createSendouts({ resultEntryIds: picked, partnerLabId: partnerId, cost, trackingNo: tracking || null, sendNow });
      if (res.ok) {
        toast.success(res.message ?? "Created");
        setOpen(false);
        setCand(null);
        setVisitCode("");
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={partners.length === 0}><Plus className="size-4" /> New send-out</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Refer tests to a partner lab"
        size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending} disabled={picked.length === 0}>Create send-out</Button></>}
      >
        <div className="space-y-3">
          <Field label="Visit number">
            <div className="flex gap-2">
              <Input value={visitCode} onChange={(e) => setVisitCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && find()} placeholder="e.g. V-000588" autoFocus />
              <Button variant="outline" onClick={find} loading={pending}><Search className="size-4" /> Find</Button>
            </div>
          </Field>
          {cand && (
            <div className="rounded-lg border border-border p-3">
              <p className="mb-2 text-sm font-medium">{cand.visitCode} · {cand.patientName}</p>
              <div className="space-y-1.5">
                {cand.tests.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-[#075323]" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))} />
                    {t.testName}
                  </label>
                ))}
              </div>
            </div>
          )}
          <Field label="Partner lab">
            <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              {partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.turnaroundDays}-day TAT)</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cost per test"><Input type="number" min={0} value={cost || ""} onChange={(e) => setCost(Number(e.target.value))} /></Field>
            <Field label="Courier / tracking no."><Input value={tracking} onChange={(e) => setTracking(e.target.value)} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendNow} onChange={(e) => setSendNow(e.target.checked)} className="size-4 accent-[#075323]" /> Dispatched now (otherwise it waits in “To send”)</label>
        </div>
      </Modal>
    </>
  );
}

export function SendoutRowActions({ id, status, visitId }: { id: string; status: string; visitId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (action: "sent" | "received" | "cancelled") =>
    start(async () => {
      const res = await updateSendout({ id, action });
      res.ok ? toast.success(res.message ?? "Updated") : toast.error(res.error);
      if (res.ok) router.refresh();
    });
  return (
    <div className="flex justify-end gap-1">
      {status === "to_send" && <Button size="sm" onClick={() => act("sent")} loading={pending}><Send className="size-4" /> Sent</Button>}
      {status === "sent" && <Button size="sm" onClick={() => act("received")} loading={pending}><PackageCheck className="size-4" /> Result back</Button>}
      {status === "received" && <Link href={`/results/${visitId}`} className={buttonVariants({ size: "sm", variant: "subtle" })}><FlaskConical className="size-4" /> Enter result</Link>}
      {(status === "to_send" || status === "sent") && <Button size="sm" variant="ghost" onClick={() => act("cancelled")} aria-label="Cancel send-out"><X className="size-4" /></Button>}
    </div>
  );
}

type Partner = { id?: string; name: string; contact: string | null; phone: string | null; turnaroundDays: number };
export function PartnerLabButton({ partner }: { partner?: Partner }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState<Partner>(partner ?? { name: "", contact: null, phone: null, turnaroundDays: 3 });
  function submit() {
    start(async () => {
      const res = await savePartnerLab({ ...v, id: partner?.id ?? null });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      {partner ? (
        <button onClick={() => setOpen(true)} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label={`Edit ${partner.name}`}><Pencil className="size-3.5" /></button>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Plus className="size-4" /> Add</Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={partner ? "Edit partner lab" : "Add partner lab"} size="sm" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Contact person"><Input value={v.contact ?? ""} onChange={(e) => setV({ ...v, contact: e.target.value })} /></Field>
          <Field label="Phone"><Input value={v.phone ?? ""} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
          <Field label="Usual turnaround (days)"><Input type="number" min={0} value={v.turnaroundDays} onChange={(e) => setV({ ...v, turnaroundDays: Number(e.target.value) })} /></Field>
        </div>
      </Modal>
    </>
  );
}
