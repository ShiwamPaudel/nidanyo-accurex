"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PhoneCall } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { logCriticalCall } from "@/lib/actions/critical-actions";

export function LogCallButton({ entryId, summary, suggested }: { entryId: string; summary: string; suggested: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [calledTo, setCalledTo] = useState(suggested);
  const [readBack, setReadBack] = useState(true);
  const [notes, setNotes] = useState("");
  function submit() {
    start(async () => {
      const res = await logCriticalCall({ resultEntryId: entryId, calledTo, readBack, notes });
      if (res.ok) { toast.success(res.message ?? "Logged"); setOpen(false); router.refresh(); } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button size="sm" variant="danger" onClick={() => setOpen(true)}><PhoneCall className="size-3.5" /> Log call</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Log critical value call" size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Save call</Button></>}>
        <div className="space-y-3">
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-destructive">{summary}</p>
          <Field label="Called to" required hint="Name and role, e.g. Dr. Ramesh Adhikari / ward nurse, Valley Care">
            <Input value={calledTo} onChange={(e) => setCalledTo(e.target.value)} autoFocus />
          </Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={readBack} onChange={(e) => setReadBack(e.target.checked)} /> Value was read back by the receiver</label>
          <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Advice given, patient to be recalled…" /></Field>
        </div>
      </Modal>
    </>
  );
}
