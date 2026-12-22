"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarRange, Hash, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { setBillNumbering } from "@/lib/actions/numbering-actions";

type Mode = "continuous" | "fiscal_year";

export function BillNumberingForm({ current, canChange, nextContinuous, nextFiscal, fiscalYear }: { current: Mode; canChange: boolean; nextContinuous: string; nextFiscal: string; fiscalYear: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(current);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();

  const options: { value: Mode; icon: typeof Hash; title: string; text: string; example: string }[] = [
    { value: "continuous", icon: Hash, title: "One running series", text: "Bill numbers keep counting up and never restart.", example: nextContinuous },
    { value: "fiscal_year", icon: CalendarRange, title: "Restart every fiscal year", text: `Numbers start again from 1 on 1 Shrawan. The year is part of the number (now ${fiscalYear}).`, example: nextFiscal },
  ];

  function save() {
    start(async () => {
      const res = await setBillNumbering({ mode, password });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        setOpen(false);
        setPassword("");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>How bills are numbered</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div role="radiogroup" aria-label="Bill numbering" className="grid gap-3 sm:grid-cols-2">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={mode === o.value}
              disabled={!canChange}
              onClick={() => setMode(o.value)}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors disabled:cursor-not-allowed",
                mode === o.value ? "border-brand-600 bg-brand-50" : "border-border hover:bg-muted/50",
              )}
            >
              <span className="flex items-center gap-2 font-medium"><o.icon className="size-4 text-brand-700" /> {o.title}{current === o.value && <span className="ml-auto text-xs font-normal text-muted-foreground">In use</span>}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{o.text}</span>
              <span className="mt-3 block text-sm">Next bill: <span className="font-mono font-medium">{o.example}</span></span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Bills already issued keep their numbers. Receipts, visits and patients are not affected.</p>
        {canChange ? (
          <div className="flex justify-end">
            <Button disabled={mode === current} onClick={() => setOpen(true)}><Lock className="size-4" /> Save</Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only an admin can change this.</p>
        )}
      </CardContent>
      <Modal open={open} onClose={() => setOpen(false)} title="Confirm with your password" size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button onClick={save} loading={pending} disabled={!password}>Change numbering</Button></>}>
        <div className="space-y-3">
          <p className="text-sm">From the next bill, numbers will be <span className="font-medium">{mode === "fiscal_year" ? "restarted every fiscal year" : "one running series"}</span>. The next bill will be <span className="font-mono font-medium">{mode === "fiscal_year" ? nextFiscal : nextContinuous}</span>.</p>
          <Field label="Your password" required>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && password) save(); }} autoComplete="current-password" autoFocus />
          </Field>
        </div>
      </Modal>
    </Card>
  );
}
