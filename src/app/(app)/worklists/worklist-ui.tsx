"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { sendToAnalyzer, importAnalyzerResults } from "@/lib/actions/worklist-actions";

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
        <Send className="size-4" /> Send to machine{queued ? ` (${queued})` : ""}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Send queued tubes" size="sm" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={send} loading={pending}>Send</Button></>}>
        <Field label="Machine">
          <Select value={analyzerId} onChange={(e) => setAnalyzerId(e.target.value)}>
            {analyzers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
      </Modal>
    </>
  );
}

/** Import a machine's result file. */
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
        title="Import machine results"
        description="Choose the order file with the results filled in."
        size="lg"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button onClick={submit} loading={pending} disabled={!text.trim()}>Import</Button></>}
      >
        <div className="space-y-3">
          <Field label="Machine">
            <Select value={analyzerId} onChange={(e) => setAnalyzerId(e.target.value)}>
              {analyzers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Result file">
            <input type="file" accept=".csv,.txt" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoVerify} onChange={(e) => setAutoVerify(e.target.checked)} className="size-4 accent-[#075323]" />
            Send all-normal results straight to approval
          </label>
        </div>
      </Modal>
    </>
  );
}
