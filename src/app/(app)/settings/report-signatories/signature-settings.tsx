"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { saveSignatureSettings } from "@/lib/actions/settings-actions";
import type { SignatureMode, SignaturePlacement } from "@/lib/report-signatories";

const MODES: { value: SignatureMode; label: string; hint: string }[] = [
  { value: "department", label: "By department", hint: "Each report carries its department's signature, plus those set to every report." },
  { value: "fixed", label: "Same on every report", hint: "The same signatures print on all reports." },
  { value: "approver", label: "Chosen at approval", hint: "The approver picks up to three signatures." },
];

const PLACEMENTS: { value: SignaturePlacement; label: string; hint: string }[] = [
  { value: "every_page", label: "Every page", hint: "At the foot of each page." },
  { value: "end", label: "End of the report only", hint: "Once, after the last result." },
];

export function SignatureSettings(initial: { mode: SignatureMode; placement: SignaturePlacement }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState(initial.mode);
  const [placement, setPlacement] = useState(initial.placement);
  const changed = mode !== initial.mode || placement !== initial.placement;

  function save() {
    start(async () => {
      const res = await saveSignatureSettings({ mode, placement });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <Card>
      <CardContent className="space-y-5 pt-5">
        <Choices legend="How reports are signed" name="mode" options={MODES} value={mode} onChange={setMode} className="lg:grid-cols-3" />
        <Choices legend="Where signatures print" name="placement" options={PLACEMENTS} value={placement} onChange={setPlacement} className="lg:grid-cols-3" />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} loading={pending} disabled={!changed}>
            <Save className="size-4" /> Save
          </Button>
          <p className="text-xs text-muted-foreground">Signing changes apply to results approved from now on.</p>
        </div>
      </CardContent>
    </Card>
  );
}

function Choices<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  className,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string; hint: string }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer gap-2.5 rounded-lg border p-3",
              value === o.value ? "border-brand-700 bg-brand-50" : "border-border hover:bg-surface",
            )}
          >
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-0.5 size-4 shrink-0 accent-[#075323]" />
            <span>
              <span className="block text-sm font-medium">{o.label}</span>
              <span className="block text-xs text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
