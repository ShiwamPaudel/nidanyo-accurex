"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send, Upload, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { sendToAnalyzer, importAnalyzerResults, saveAnalyzer } from "@/lib/actions/worklist-actions";

export function SendToAnalyzerButton({ departmentId, analyzers, queued }: { departmentId: string; analyzers: { id: string; name: string }[]; queued: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [analyzerId, setAnalyzerId] = useState(analyzers[0]?.id ?? "");
  function send() {
    start(async () => {
      const res = await sendToAnalyzer({ departmentId, analyzerId });
      if (res.ok) {
        toast.success(res.message ?? "Sent");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button onClick={() => (analyzers.length === 1 ? send() : setOpen(true))} loading={pending} disabled={queued === 0 || analyzers.length === 0}>
        <Send className="size-4" /> Send to analyzer{queued ? ` (${queued})` : ""}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Send queued tubes" size="sm" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={send} loading={pending}>Send</Button></>}>
        <Field label="Analyzer">
          <Select value={analyzerId} onChange={(e) => setAnalyzerId(e.target.value)}>
            {analyzers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
      </Modal>
    </>
  );
}

/** Import an analyzer result file (CSV) — paste or choose a file. */
export function ImportResultsButton({ analyzers }: { analyzers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [analyzerId, setAnalyzerId] = useState(analyzers[0]?.id ?? "");
  const [text, setText] = useState("");
  const [autoVerify, setAutoVerify] = useState(true);

  async function onFile(f: File | undefined) {
    if (f) setText(await f.text());
  }
  function submit() {
    start(async () => {
      const res = await importAnalyzerResults({ analyzerId, text, autoVerify });
      if (res.ok) {
        toast.success(res.message ?? "Imported");
        if (res.data.skipped.length) toast.warning(`Skipped: ${res.data.skipped.slice(0, 3).join(" · ")}${res.data.skipped.length > 3 ? " …" : ""}`);
        setOpen(false);
        setText("");
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={analyzers.length === 0}><Upload className="size-4" /> Import results</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Import analyzer results"
        description="Use the order file with the value column filled in (sample_code, test_code, parameter, value). Results are checked against reference ranges and critical limits."
        size="lg"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button onClick={submit} loading={pending} disabled={!text.trim()}>Import</Button></>}
      >
        <div className="space-y-3">
          <Field label="Analyzer">
            <Select value={analyzerId} onChange={(e) => setAnalyzerId(e.target.value)}>
              {analyzers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Result file">
            <input type="file" accept=".csv,.txt" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
          </Field>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="font-mono text-xs" placeholder={"sample_code,test_code,parameter,value\nS-000812,RFT,Urea,32\nS-000812,RFT,Creatinine,1.1"} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoVerify} onChange={(e) => setAutoVerify(e.target.checked)} className="size-4 accent-[#075323]" />
            Auto-verify: send complete, all-normal results straight to approval. Anything flagged waits for a technician.
          </label>
        </div>
      </Modal>
    </>
  );
}

type AnalyzerValues = { id?: string; name: string; departmentId: string | null; protocol: "astm" | "hl7" | "file"; connection: "connected" | "idle" | "offline"; notes: string | null };

export function AnalyzerFormButton({ departments, analyzer, defaultDepartmentId }: { departments: { id: string; name: string }[]; analyzer?: AnalyzerValues; defaultDepartmentId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<AnalyzerValues>(analyzer ?? { name: "", departmentId: defaultDepartmentId ?? null, protocol: "astm", connection: "idle", notes: null });
  function submit() {
    start(async () => {
      const res = await saveAnalyzer({ ...v, notes: v.notes || null });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      {analyzer ? (
        <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label={`Edit ${analyzer.name}`}><Settings2 className="size-4" /></button>
      ) : (
        <Button variant="ghost" onClick={() => setOpen(true)}><Plus className="size-4" /> Add analyzer</Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={analyzer ? "Analyzer settings" : "Add analyzer"} size="sm" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Mindray BS-240" /></Field>
          <Field label="Bench">
            <Select value={v.departmentId ?? ""} onChange={(e) => setV({ ...v, departmentId: e.target.value || null })}>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Interface">
              <Select value={v.protocol} onChange={(e) => setV({ ...v, protocol: e.target.value as AnalyzerValues["protocol"] })}>
                <option value="astm">ASTM (serial / TCP)</option>
                <option value="hl7">HL7</option>
                <option value="file">File import</option>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={v.connection} onChange={(e) => setV({ ...v, connection: e.target.value as AnalyzerValues["connection"] })}>
                <option value="connected">Connected</option>
                <option value="idle">Idle</option>
                <option value="offline">Offline</option>
              </Select>
            </Field>
          </div>
          <Field label="Note"><Input value={v.notes ?? ""} onChange={(e) => setV({ ...v, notes: e.target.value })} placeholder="e.g. QC due 14:00" /></Field>
        </div>
      </Modal>
    </>
  );
}
