"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardPen, Pencil, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { enterQcRuns, saveCorrectiveAction, saveQcMaterial } from "@/lib/actions/qc-actions";

type Mat = { id: string; analyte: string; level: number; unit: string | null; mean: number; sd: number; analyzer: string | null };

export function EnterQcButton({ materials }: { materials: Mat[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [vals, setVals] = useState<Record<string, string>>({});
  function submit() {
    const values = Object.entries(vals).filter(([, v]) => v.trim() !== "").map(([materialId, v]) => ({ materialId, value: Number(v) }));
    start(async () => {
      const res = await enterQcRuns({ values });
      if (res.ok) {
        (res.data.rejected.length ? toast.error : res.data.warnings.length ? toast.warning : toast.success)(res.message ?? "Saved");
        setOpen(false);
        setVals({});
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={materials.length === 0}><ClipboardPen className="size-4" /> Enter today&apos;s QC</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Enter today's control values" size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Evaluate &amp; save</Button></>}>
        <p className="mb-3 text-sm text-muted-foreground">Each value is checked against its mean and SD and the Westgard rules. Leave a level blank if it was not run.</p>
        <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {materials.map((m) => {
            const v = vals[m.id];
            const z = v && v.trim() !== "" && m.sd > 0 ? (Number(v) - m.mean) / m.sd : null;
            return (
              <div key={m.id} className="grid grid-cols-[1fr_120px_70px] items-center gap-2 text-sm">
                <div><p className="font-medium">{m.analyte} · L{m.level}</p><p className="text-xs text-muted-foreground">{m.analyzer ?? "—"} · {m.mean} ± {m.sd} {m.unit ?? ""}</p></div>
                <Input inputMode="decimal" value={v ?? ""} onChange={(e) => setVals((s) => ({ ...s, [m.id]: e.target.value }))} placeholder={String(m.mean)} />
                <span className={`text-right text-xs font-semibold tabular ${z == null || Number.isNaN(z) ? "text-muted-foreground" : Math.abs(z) > 3 ? "text-destructive" : Math.abs(z) > 2 ? "text-amber-700" : "text-brand-700"}`}>
                  {z == null || Number.isNaN(z) ? "—" : `${z > 0 ? "+" : ""}${z.toFixed(1)} SD`}
                </span>
              </div>
            );
          })}
        </div>
      </Modal>
    </>
  );
}

export function CorrectiveActionButton({ runId, label }: { runId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [reviewer, setReviewer] = useState("");
  function submit() {
    start(async () => {
      const res = await saveCorrectiveAction({ runId, text, reviewedByName: reviewer || null });
      if (res.ok) { toast.success(res.message ?? "Saved"); setOpen(false); router.refresh(); } else toast.error(res.error);
    });
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Wrench className="size-3.5" /> Record action</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Corrective action · ${label}`} size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="What was done" required hint="e.g. Recalibrated, new reagent lot R-4471, control rerun in range">
            <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </Field>
          <Field label="Reviewed by"><Input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Pathologist / QA manager" /></Field>
        </div>
      </Modal>
    </>
  );
}

type MaterialForm = { id?: string; analyte: string; testId: string | null; analyzerId: string | null; level: number; lotNo: string; unit: string | null; mean: number; sd: number; expiry: string; isActive: boolean };

export function MaterialButton({ material, analyzers, tests }: { material?: MaterialForm; analyzers: { id: string; name: string }[]; tests: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const blank: MaterialForm = { analyte: "", testId: null, analyzerId: analyzers[0]?.id ?? null, level: 1, lotNo: "", unit: "", mean: 0, sd: 0, expiry: "", isActive: true };
  const [f, setF] = useState<MaterialForm>(material ?? blank);
  const set = <K extends keyof MaterialForm>(k: K, v: MaterialForm[K]) => setF((s) => ({ ...s, [k]: v }));
  function submit() {
    start(async () => {
      const res = await saveQcMaterial({ ...f, id: material?.id ?? null });
      if (res.ok) { toast.success(res.message ?? "Saved"); setOpen(false); if (!material) setF(blank); router.refresh(); } else toast.error(res.error);
    });
  }
  return (
    <>
      {material ? (
        <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit material"><Pencil className="size-3.5" /></Button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}><Plus className="size-4" /> Control material</Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={material ? "Edit control material" : "Add control material"} size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={submit} loading={pending}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Analyte" required><Input value={f.analyte} onChange={(e) => set("analyte", e.target.value)} placeholder="Glucose" /></Field>
          <Field label="Patient test held on failure" hint="Results of this test are held when QC fails">
            <Select value={f.testId ?? ""} onChange={(e) => set("testId", e.target.value || null)}>
              <option value="">— none —</option>
              {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Analyzer">
            <Select value={f.analyzerId ?? ""} onChange={(e) => set("analyzerId", e.target.value || null)}>
              <option value="">— manual —</option>
              {analyzers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Level"><Select value={f.level} onChange={(e) => set("level", Number(e.target.value))}><option value={1}>Level 1 (normal)</option><option value={2}>Level 2 (abnormal)</option><option value={3}>Level 3</option></Select></Field>
          <Field label="Lot number" required><Input value={f.lotNo} onChange={(e) => set("lotNo", e.target.value)} /></Field>
          <Field label="Unit"><Input value={f.unit ?? ""} onChange={(e) => set("unit", e.target.value)} placeholder="mg/dL" /></Field>
          <Field label="Target mean" required><Input inputMode="decimal" value={f.mean} onChange={(e) => set("mean", Number(e.target.value))} /></Field>
          <Field label="SD" required><Input inputMode="decimal" value={f.sd} onChange={(e) => set("sd", Number(e.target.value))} /></Field>
          <Field label="Lot expiry"><Input type="date" value={f.expiry} onChange={(e) => set("expiry", e.target.value)} /></Field>
          <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> In use</label>
        </div>
      </Modal>
    </>
  );
}
