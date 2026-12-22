"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn, money } from "@/lib/utils";
import { closeMyDay } from "@/lib/actions/day-close-actions";

/** Count the cash in hand, say who it goes to, and close the day. */
export function DayCloseForm({ expected, canClose, staff }: { expected: number; canClose: boolean; staff: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [counted, setCounted] = useState("");
  const [handedTo, setHandedTo] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const diff = counted === "" ? null : Math.round((Number(counted) - expected) * 100) / 100;
  const needNote = !!diff && note.trim().length < 3;

  function submit() {
    start(async () => {
      const res = await closeMyDay({ counted: Number(counted), handedTo: handedTo || null, note: note || null });
      if (res.ok) {
        toast.success(res.message ?? "Day closed");
        setCounted("");
        setHandedTo("");
        setNote("");
        setConfirm(false);
        router.refresh();
      } else toast.error(res.error ?? "Something went wrong.");
    });
  }

  return (
    <div className="h-fit rounded-xl border border-border bg-card p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><HandCoins className="size-4 text-brand-700" /> Count and close</h2>
      <div className="space-y-3">
        <Field label="Cash you have in hand" required>
          <Input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} className="tabular" disabled={!canClose} placeholder={money(expected)} />
        </Field>
        {diff !== null && (
          <div className={cn("rounded-lg px-3 py-2 text-sm", diff === 0 ? "bg-brand-50 text-brand-700" : "bg-danger-50 text-destructive")}>
            {diff === 0 ? "Matches the system." : <>{diff > 0 ? "More" : "Less"} than the system by <span className="font-semibold tabular">{money(Math.abs(diff))}</span>.</>}
          </div>
        )}
        <Field label="Handed to">
          <Input list="day-close-staff" value={handedTo} onChange={(e) => setHandedTo(e.target.value)} placeholder="Who takes the cash" disabled={!canClose} maxLength={80} />
          <datalist id="day-close-staff">{staff.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label={diff ? "Why is it different?" : "Note"} required={!!diff}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[64px]" disabled={!canClose} maxLength={300} placeholder={diff ? "e.g. Change given short, expense not entered…" : "Optional"} />
        </Field>
        <Button className="w-full" disabled={!canClose || counted === "" || needNote} onClick={() => setConfirm(true)}>Close my day</Button>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Close your day?" size="sm"
        description="This records what you counted. Money you take in after this goes into your next closing."
        footer={<><Button variant="outline" onClick={() => setConfirm(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={submit}>Close my day</Button></>}>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Should have</dt><dd className="tabular">{money(expected)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Counted</dt><dd className="font-semibold tabular">{money(Number(counted || 0))}</dd></div>
          {!!diff && <div className="flex justify-between text-destructive"><dt>Difference</dt><dd className="font-semibold tabular">{diff > 0 ? "+" : "−"}{money(Math.abs(diff))}</dd></div>}
          {handedTo && <div className="flex justify-between"><dt className="text-muted-foreground">Handed to</dt><dd>{handedTo}</dd></div>}
        </dl>
      </Modal>
    </div>
  );
}
