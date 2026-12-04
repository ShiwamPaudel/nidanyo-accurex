"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Pencil, Plus, Save, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { saveHistoCase, setHistoStage, saveHistoTemplate } from "@/lib/actions/histo-actions";
import type { HistoStage } from "@/db/schema/operations";

const FLOW: HistoStage[] = ["received", "grossed", "processed", "slides_ready", "reporting", "signed_out"];
const NEXT_LABEL: Partial<Record<HistoStage, string>> = { received: "Mark grossed", grossed: "Mark processed & embedded", processed: "Mark slides ready", slides_ready: "Start reporting" };

export function StageButtons({ id, stage }: { id: string; stage: HistoStage }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const i = FLOW.indexOf(stage);
  const go = (s: HistoStage) =>
    start(async () => {
      const res = await setHistoStage({ id, stage: s });
      if (res.ok) { toast.success(res.message ?? "Updated"); router.refresh(); } else toast.error(res.error);
    });
  return (
    <div className="flex flex-wrap gap-2 pt-3">
      {NEXT_LABEL[stage] && <Button size="sm" onClick={() => go(FLOW[i + 1])} loading={pending}><ChevronRight className="size-4" /> {NEXT_LABEL[stage]}</Button>}
      {stage === "reporting" && <p className="text-xs text-muted-foreground">Sign-out happens when the pathologist approves the report.</p>}
      {i > 0 && <Button size="sm" variant="ghost" onClick={() => go(FLOW[i - 1])} disabled={pending}><Undo2 className="size-3.5" /> Back a step</Button>}
    </div>
  );
}

type CaseForm = { id: string; specimen: string; clinicalHistory: string; blocks: number; slides: number; stain: string; templateId: string };

export function CaseDetailsForm({ value, templates, disabled }: { value: CaseForm; templates: { id: string; name: string }[]; disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState(value);
  const set = <K extends keyof CaseForm>(k: K, v: CaseForm[K]) => setF((s) => ({ ...s, [k]: v }));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Specimen"><Input value={f.specimen} onChange={(e) => set("specimen", e.target.value)} disabled={disabled} placeholder="Endometrial biopsy" /></Field>
      <Field label="Report template"><Select value={f.templateId} onChange={(e) => set("templateId", e.target.value)} disabled={disabled}><option value="">— none —</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Clinical history"><Textarea rows={2} value={f.clinicalHistory} onChange={(e) => set("clinicalHistory", e.target.value)} disabled={disabled} /></Field></div>
      <div className="grid grid-cols-3 gap-3 sm:col-span-2">
        <Field label="Blocks"><Input inputMode="numeric" value={f.blocks} onChange={(e) => set("blocks", Number(e.target.value) || 0)} disabled={disabled} /></Field>
        <Field label="Slides"><Input inputMode="numeric" value={f.slides} onChange={(e) => set("slides", Number(e.target.value) || 0)} disabled={disabled} /></Field>
        <Field label="Stain"><Input value={f.stain} onChange={(e) => set("stain", e.target.value)} disabled={disabled} /></Field>
      </div>
      {!disabled && (
        <div className="sm:col-span-2">
          <Button variant="outline" loading={pending} onClick={() => start(async () => {
            const res = await saveHistoCase(f);
            if (res.ok) { toast.success(res.message ?? "Saved"); router.refresh(); } else toast.error(res.error);
          })}><Save className="size-4" /> Save details</Button>
        </div>
      )}
    </div>
  );
}

type TemplateForm = { id?: string; name: string; gross: string; microscopic: string; diagnosis: string; isActive: boolean };

export function TemplateButton({ template }: { template?: TemplateForm }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const blank: TemplateForm = { name: "", gross: "", microscopic: "", diagnosis: "", isActive: true };
  const [f, setF] = useState<TemplateForm>(template ?? blank);
  const set = <K extends keyof TemplateForm>(k: K, v: TemplateForm[K]) => setF((s) => ({ ...s, [k]: v }));
  return (
    <>
      {template ? <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit template"><Pencil className="size-3.5" /></Button> : <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus className="size-3.5" /> New</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={template ? "Edit report template" : "New report template"} size="lg"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => start(async () => {
          const res = await saveHistoTemplate({ ...f, id: template?.id ?? null });
          if (res.ok) { toast.success(res.message ?? "Saved"); setOpen(false); if (!template) setF(blank); router.refresh(); } else toast.error(res.error);
        })}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Name" required><Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Endometrial biopsy — proliferative" /></Field>
          <Field label="Gross examination"><Textarea rows={3} value={f.gross} onChange={(e) => set("gross", e.target.value)} /></Field>
          <Field label="Microscopic examination"><Textarea rows={4} value={f.microscopic} onChange={(e) => set("microscopic", e.target.value)} /></Field>
          <Field label="Diagnosis"><Textarea rows={2} value={f.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Active</label>
        </div>
      </Modal>
    </>
  );
}
