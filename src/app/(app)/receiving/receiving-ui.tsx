"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ScanBarcode, Check, X, PackagePlus, CheckCheck, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { lookupScan, receiveByCode, receiveSample, createManifest, acceptAllOnManifest, closeManifest } from "@/lib/actions/receiving-actions";

export const REJECT_REASONS = ["Haemolysed", "Clotted", "Insufficient quantity", "Leaking / broken tube", "Wrong tube / container", "Unlabelled or mislabelled", "Delayed beyond stability", "Temperature excursion"];

/**
 * Barcode scan box. Scanners type the code and send Enter. On a manifest page
 * a tube code is received straight away; elsewhere the code is looked up and
 * opens its manifest.
 */
export function ScanBox({ manifestId, placeholder = "Scan barcode or manifest number" }: { manifestId?: string; placeholder?: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    start(async () => {
      if (manifestId && !/^MF-/i.test(c)) {
        const res = await receiveByCode({ code: c, manifestId });
        res.ok ? toast.success(res.message ?? "Received") : toast.error(res.error);
        if (res.ok) router.refresh();
      } else {
        const res = await lookupScan(c);
        if (!res.ok) toast.error(res.error);
        else if (res.data.kind === "manifest") router.push(`/receiving/${res.data.id}`);
        else if (res.data.manifestId) router.push(`/receiving/${res.data.manifestId}?focus=${res.data.id}`);
        else router.push(`/receiving?sample=${res.data.id}`);
      }
      setCode("");
      ref.current?.focus();
    });
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2 rounded-xl border-2 border-brand-600 bg-card px-3 py-2 shadow-[0_0_0_4px_rgba(7,83,35,0.12)]">
      <ScanBarcode className="size-6 shrink-0 text-brand-700" />
      <input
        ref={ref}
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder={placeholder}
        className="h-10 flex-1 bg-transparent font-mono text-lg font-semibold tracking-wide outline-none placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground"
        aria-label="Scan barcode"
      />
      <Button type="submit" size="sm" loading={pending}>Go</Button>
    </form>
  );
}

/** Accept / reject buttons for one tube. */
export function ReceiveRowActions({ sampleId, code, received }: { sampleId: string; code: string; received: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [other, setOther] = useState("");

  function act(accept: boolean) {
    start(async () => {
      const res = await receiveSample({ sampleId, accept, condition: accept ? "Good" : reason === "Other" ? other : reason });
      if (res.ok) {
        toast.success(res.message ?? "Done");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  if (received) return null;
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" onClick={() => act(true)} loading={pending}><Check className="size-4" /> Accept</Button>
      <Button size="sm" variant="outline" className="text-destructive" onClick={() => setOpen(true)} aria-label={`Reject ${code}`}><X className="size-4" /></Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Reject ${code}`}
        description="The tube is marked for recollection and the sending centre is told why."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button variant="danger" onClick={() => act(false)} loading={pending}>Reject tube</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Condition">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}
              <option>Other</option>
            </Select>
          </Field>
          {reason === "Other" && <Field label="Describe"><Input value={other} onChange={(e) => setOther(e.target.value)} autoFocus /></Field>}
        </div>
      </Modal>
    </div>
  );
}

/** Pack a new courier box from a client's collected tubes. */
export function NewManifestButton({ clients }: { clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [courier, setCourier] = useState("");
  const [temp, setTemp] = useState("");

  function submit() {
    start(async () => {
      const res = await createManifest({ clientId, courierName: courier || null, temperatureC: temp === "" ? null : Number(temp) });
      if (res.ok) {
        toast.success(res.message ?? "Manifest created");
        setOpen(false);
        router.push(`/receiving/${res.data.id}`);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={clients.length === 0}><PackagePlus className="size-4" /> Pack manifest</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Pack a courier manifest"
        description="Used at the collection centre: every collected tube for this client that has not been sent yet goes into the box."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} loading={pending}>Create manifest</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="From (client / centre)">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Courier"><Input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="e.g. Suman K. (bike)" /></Field>
          <Field label="Box temperature at packing (°C)"><Input type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="e.g. 6.0" /></Field>
        </div>
      </Modal>
    </>
  );
}

export function AcceptAllButton({ manifestId, pendingCount }: { manifestId: string; pendingCount: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      onClick={() =>
        start(async () => {
          const res = await acceptAllOnManifest(manifestId);
          res.ok ? toast.success(res.message ?? "Done") : toast.error(res.error);
          if (res.ok) router.refresh();
        })
      }
      loading={pending}
      disabled={pendingCount === 0}
    >
      <CheckCheck className="size-4" /> Accept remaining tubes
    </Button>
  );
}

export function CloseManifestButton({ manifestId, temperatureC }: { manifestId: string; temperatureC: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [temp, setTemp] = useState(temperatureC == null ? "" : String(temperatureC));
  const [notes, setNotes] = useState("");
  function submit() {
    start(async () => {
      const res = await closeManifest({ manifestId, temperatureC: temp === "" ? null : Number(temp), notes: notes || null });
      if (res.ok) {
        toast.success(res.message ?? "Closed");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><PackageCheck className="size-4" /> Close manifest</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Close manifest"
        description="Tubes not scanned are reported as missing; rejected tubes are listed for recollection."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} loading={pending}>Close manifest</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Box temperature on arrival (°C)"><Input type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} /></Field>
          <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the centre should know" /></Field>
        </div>
      </Modal>
    </>
  );
}
