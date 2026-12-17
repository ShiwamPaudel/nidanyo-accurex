"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Beaker } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { saveTest, setTestActive, loadTestForEdit } from "@/lib/actions/catalog-actions";
import { cn } from "@/lib/utils";
import { parseRange } from "@/lib/ref-ranges";
import type { TestInput } from "@/lib/validators/catalog";
import { NameSelect } from "./name-select";
import { RangeRowsEditor } from "./range-rows-editor";

type Option = { id: string; name: string };
type Lists = { units: string[]; methods: string[] };
type Param = NonNullable<TestInput["parameters"]>[number];

const blank = (): TestInput & { id?: string } => ({
  name: "",
  shortCode: "",
  departmentId: null,
  sampleTypeId: null,
  price: 0,
  method: null,
  unit: null,
  description: null,
  resultType: "numeric",
  selectOptions: null,
  refLow: null,
  refHigh: null,
  refRangeText: null,
  criticalLow: null,
  criticalHigh: null,
  refOverrides: null,
  refShowTable: false,
  tatHours: null,
  parameters: [],
});

export function NewTestButton({ departments, sampleTypes, lists }: { departments: Option[]; sampleTypes: Option[]; lists: Lists }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus className="size-4" /> Add test</Button>
      {open && <TestFormModal departments={departments} sampleTypes={sampleTypes} lists={lists} initial={blank()} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EditTestButton({ testId, departments, sampleTypes, lists }: { testId: string; departments: Option[]; sampleTypes: Option[]; lists: Lists }) {
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<(TestInput & { id?: string }) | null>(null);
  const [loading, setLoading] = useState(false);

  async function openEdit() {
    setLoading(true);
    const res = await loadTestForEdit(testId);
    setLoading(false);
    if (res.ok) {
      setInitial(res.data);
      setOpen(true);
    } else toast.error(res.error);
  }

  return (
    <>
      <Button variant="ghost" size="icon-sm" onClick={openEdit} loading={loading} aria-label="Edit"><Pencil className="size-4" /></Button>
      {open && initial && <TestFormModal departments={departments} sampleTypes={sampleTypes} lists={lists} initial={initial} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ToggleTestButton({ testId, active }: { testId: string; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => start(async () => { const r = await setTestActive(testId, !active); r.ok ? toast.success(r.message ?? "") : toast.error(r.error); if (r.ok) router.refresh(); })}
      loading={pending}
    >
      {active ? "Deactivate" : "Activate"}
    </Button>
  );
}

/** Dropdown choices are edited as one comma-separated line. */
const optionsToText = (o: string[] | null | undefined) => (o ?? []).join(", ");
const textToOptions = (t: string) => {
  const parts = t.split(",").map((x) => x.trim()).filter(Boolean);
  return parts.length ? parts : null;
};

/**
 * The Choices box. It keeps the text exactly as typed: rebuilding it from the
 * parsed list on each key would eat every space and comma before the next word.
 */
function ChoicesInput({ value, onChange, ...props }: { value: string[] | null | undefined; onChange: (v: string[] | null) => void; placeholder?: string; className?: string }) {
  const [text, setText] = useState(optionsToText(value));
  // The list changed from outside (e.g. the row above was removed): show the new one.
  const stale = optionsToText(textToOptions(text)) !== optionsToText(value);
  if (stale) setText(optionsToText(value));
  return (
    <Input
      {...props}
      value={stale ? optionsToText(value) : text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(textToOptions(e.target.value));
      }}
    />
  );
}

/** The display range box. `onDone` gets the text from before and after the edit. */
function RangeTextarea({ value, onChange, onDone, ...props }: { value: string; onChange: (v: string) => void; onDone: (before: string, after: string) => void; rows: number; placeholder: string; className: string }) {
  const before = useRef(value);
  return <Textarea {...props} value={value} onFocus={() => (before.current = value)} onChange={(e) => onChange(e.target.value)} onBlur={() => before.current !== value && onDone(before.current, value)} />;
}

/**
 * Numeric bounds are meaningless on a text / dropdown / positive-negative
 * result, and dropdown choices are meaningless on anything else. Clearing them
 * on switch keeps a parameter from carrying settings its type cannot use — and
 * stops a stale "5 – 10" from printing as the reference range of a colour.
 */
function paramTypePatch(next: Param["resultType"]): Partial<Param> {
  if (next === "numeric") return { resultType: next, selectOptions: null };
  const cleared = { refLow: null, refHigh: null, criticalLow: null, criticalHigh: null };
  // Leave existing choices alone when staying on / moving to a dropdown.
  return next === "select"
    ? { resultType: next, ...cleared }
    : { resultType: next, selectOptions: null, ...cleared };
}

function TestFormModal({ departments, sampleTypes, lists, initial, onClose }: { departments: Option[]; sampleTypes: Option[]; lists: Lists; initial: TestInput & { id?: string }; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState<TestInput & { id?: string }>(initial);
  const set = <K extends keyof TestInput>(k: K, v: (TestInput & { id?: string })[K]) => setForm((f) => ({ ...f, [k]: v }));
  const multi = (form.parameters?.length ?? 0) > 0;

  function addParam() {
    set("parameters", [...(form.parameters ?? []), { name: "", unit: null, resultType: "numeric", selectOptions: null, refLow: null, refHigh: null, refRangeText: null, criticalLow: null, criticalHigh: null, refOverrides: null, refShowTable: false }] as Param[]);
  }
  function updateParam(i: number, patch: Partial<Param>) {
    const next = [...(form.parameters ?? [])];
    next[i] = { ...next[i], ...patch };
    set("parameters", next as Param[]);
  }
  function removeParam(i: number) {
    set("parameters", (form.parameters ?? []).filter((_, idx) => idx !== i) as Param[]);
  }

  function submit() {
    start(async () => {
      const res = await saveTest(form);
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        onClose();
        router.refresh();
      } else toast.error(res.error);
    });
  }

  const num = (v: number | null | undefined) => (v == null ? "" : v);

  // Auto-derived "N – M" range string from low/high (mirrors report rendering).
  const autoRange = (low: number | null | undefined, high: number | null | undefined) => {
    if (low != null && high != null) return `${low} – ${high}`;
    if (low != null) return `> ${low}`;
    if (high != null) return `< ${high}`;
    return "";
  };

  // Update ref low/high AND auto-fill the display range — unless the user has
  // manually customised the range (i.e. it no longer matches the auto value).
  function setRefBound(field: "refLow" | "refHigh", val: number | null) {
    setForm((f) => {
      const keepAuto = !f.refRangeText || f.refRangeText === autoRange(f.refLow, f.refHigh);
      const nextLow = field === "refLow" ? val : f.refLow ?? null;
      const nextHigh = field === "refHigh" ? val : f.refHigh ?? null;
      return { ...f, [field]: val, refRangeText: keepAuto ? autoRange(nextLow, nextHigh) || null : f.refRangeText };
    });
  }
  function setParamRefBound(i: number, field: "refLow" | "refHigh", val: number | null) {
    const p = form.parameters![i];
    const keepAuto = !p.refRangeText || p.refRangeText === autoRange(p.refLow, p.refHigh);
    const nextLow = field === "refLow" ? val : p.refLow ?? null;
    const nextHigh = field === "refHigh" ? val : p.refHigh ?? null;
    const patch: Partial<Param> = { [field]: val };
    if (keepAuto) patch.refRangeText = autoRange(nextLow, nextHigh) || null;
    updateParam(i, patch);
  }

  // A range typed as text ("<200") also fills low and high, which decide the
  // High/Low mark. Boxes holding a different number are left alone.
  const boundsFromText = (p: Pick<Param, "refLow" | "refHigh">, before: string, after: string): Partial<Pick<Param, "refLow" | "refHigh">> | null => {
    const next = parseRange(after);
    const old = parseRange(before);
    const empty = p.refLow == null && p.refHigh == null;
    const followed = !!old && old.low === (p.refLow ?? null) && old.high === (p.refHigh ?? null);
    return next && (empty || followed) ? { refLow: next.low, refHigh: next.high } : null;
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={form.id ? "Edit test" : "Add test"}
      size="lg"
      footer={<><Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button><Button onClick={submit} loading={pending}>Save test</Button></>}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Test name" required><Input value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
          <Field label="Short code" hint="Printed on tube labels. Empty prints the test name."><Input value={form.shortCode} onChange={(e) => set("shortCode", e.target.value.toUpperCase())} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Department"><Select value={form.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)}><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
          <Field label="Sample type"><Select value={form.sampleTypeId ?? ""} onChange={(e) => set("sampleTypeId", e.target.value || null)}><option value="">—</option>{sampleTypes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Price" required><Input type="number" min={0} value={form.price} onChange={(e) => set("price", Number(e.target.value))} /></Field>
        </div>

        <Field label="Method"><NameSelect noun="method" options={lists.methods} value={form.method} onChange={(v) => set("method", v)} /></Field>

        <Field label="Report note / description" hint="Printed under this test on the report">
          <Textarea value={form.description ?? ""} onChange={(e) => set("description", e.target.value || null)} placeholder="e.g. This test is performed on an automated analyzer. Correlate clinically." className="min-h-[60px]" />
        </Field>

        {!multi && (
          <div className="rounded-lg border border-border bg-surface p-3">
            <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Reference range</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Result type"><Select value={form.resultType} onChange={(e) => set("resultType", e.target.value as TestInput["resultType"])}><option value="numeric">Numeric</option><option value="text">Text</option><option value="select">Dropdown</option><option value="pos_neg">Positive/Negative</option><option value="culture">Culture &amp; sensitivity</option><option value="histopathology">Histopathology report</option></Select></Field>
              {form.resultType === "select" && (
                <Field label="Choices" hint="Separate with commas">
                  <ChoicesInput value={form.selectOptions} onChange={(v) => set("selectOptions", v)} placeholder="e.g. Reactive, Non-reactive" />
                </Field>
              )}
              <Field label="Unit"><NameSelect noun="unit" options={lists.units} value={form.unit} onChange={(v) => set("unit", v)} /></Field>
              <Field label="Critical high"><Input type="number" value={num(form.criticalHigh)} onChange={(e) => set("criticalHigh", e.target.value === "" ? null : Number(e.target.value))} /></Field>
              <Field label="Ref low"><Input type="number" value={num(form.refLow)} onChange={(e) => setRefBound("refLow", e.target.value === "" ? null : Number(e.target.value))} /></Field>
              <Field label="Ref high"><Input type="number" value={num(form.refHigh)} onChange={(e) => setRefBound("refHigh", e.target.value === "" ? null : Number(e.target.value))} /></Field>
              <Field label="Display reference range" hint="Printed on reports. Filled from low and high unless you edit it."><RangeTextarea rows={2} value={form.refRangeText ?? ""} onChange={(v) => set("refRangeText", v || null)} onDone={(before, after) => { const b = form.resultType === "numeric" ? boundsFromText(form, before, after) : null; if (b) setForm((f) => ({ ...f, ...b })); }} placeholder="e.g. 40 – 80" className="min-h-[38px] resize-y" /></Field>
            </div>
            {form.resultType !== "culture" && form.resultType !== "histopathology" && (
              <RangeRowsEditor
                rows={form.refOverrides ?? []}
                showTable={!!form.refShowTable}
                text={form.refRangeText}
                onChange={(refOverrides, refShowTable) => setForm((f) => ({ ...f, refOverrides, refShowTable }))}
              />
            )}
          </div>
        )}

        {/* Parameters */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Parameters {multi && <Badge tone="info" className="ml-1">Multi-parameter</Badge>}</p>
            <Button size="sm" variant="subtle" onClick={addParam}><Plus className="size-4" /> Add parameter</Button>
          </div>
          {multi ? (
            <div className="space-y-2">
              {form.parameters!.map((p, i) => (
                // Every row is labelled, because rows no longer share a layout:
                // a numeric parameter shows ranges, a dropdown shows its choices.
                <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-lg border border-border p-2">
                  <div className={cn("col-span-12", p.resultType === "numeric" ? "sm:col-span-2" : "sm:col-span-3")}><Field label="Name"><Input value={p.name} onChange={(e) => updateParam(i, { name: e.target.value })} placeholder="e.g. Hemoglobin" className="h-9" /></Field></div>
                  <div className="col-span-6 sm:col-span-2">
                    <Field label="Result type">
                      <Select value={p.resultType} onChange={(e) => updateParam(i, paramTypePatch(e.target.value as Param["resultType"]))} className="h-9">
                        <option value="numeric">Numeric</option>
                        <option value="text">Text</option>
                        <option value="select">Dropdown</option>
                        <option value="pos_neg">Positive/Negative</option>
                      </Select>
                    </Field>
                  </div>

                  {p.resultType === "numeric" && (
                    <>
                      <div className="col-span-6 sm:col-span-2"><Field label="Unit"><NameSelect noun="unit" options={lists.units} value={p.unit} onChange={(v) => updateParam(i, { unit: v })} className="h-9" /></Field></div>
                      <div className="col-span-4 sm:col-span-1"><Field label="Low"><Input type="number" value={num(p.refLow)} onChange={(e) => setParamRefBound(i, "refLow", e.target.value === "" ? null : Number(e.target.value))} className="h-9" /></Field></div>
                      <div className="col-span-4 sm:col-span-1"><Field label="High"><Input type="number" value={num(p.refHigh)} onChange={(e) => setParamRefBound(i, "refHigh", e.target.value === "" ? null : Number(e.target.value))} className="h-9" /></Field></div>
                      <div className="col-span-4 sm:col-span-1"><Field label="Crit. high"><Input type="number" value={num(p.criticalHigh)} onChange={(e) => updateParam(i, { criticalHigh: e.target.value === "" ? null : Number(e.target.value) })} className="h-9" /></Field></div>
                      <div className="col-span-11 sm:col-span-2"><Field label="Reference range"><RangeTextarea rows={1} value={p.refRangeText ?? ""} onChange={(v) => updateParam(i, { refRangeText: v || null })} onDone={(before, after) => { const b = boundsFromText(p, before, after); if (b) updateParam(i, b); }} placeholder={autoRange(p.refLow, p.refHigh) || "e.g. 40 – 80"} className="min-h-9 resize-y py-1.5 leading-tight" /></Field></div>
                    </>
                  )}

                  {p.resultType === "select" && (
                    <>
                      <div className="col-span-12 sm:col-span-4">
                        <Field label="Choices" hint="Separate with commas">
                          <ChoicesInput value={p.selectOptions} onChange={(v) => updateParam(i, { selectOptions: v })} placeholder="e.g. Pale yellow, Yellow, Amber, Red" className="h-9" />
                        </Field>
                      </div>
                      <div className="col-span-11 sm:col-span-2"><Field label="Reference range"><Textarea rows={1} value={p.refRangeText ?? ""} onChange={(e) => updateParam(i, { refRangeText: e.target.value || null })} placeholder="e.g. Pale yellow" className="min-h-9 resize-y py-1.5 leading-tight" /></Field></div>
                    </>
                  )}

                  {(p.resultType === "text" || p.resultType === "pos_neg") && (
                    <div className="col-span-11 sm:col-span-6"><Field label="Reference range"><Textarea rows={1} value={p.refRangeText ?? ""} onChange={(e) => updateParam(i, { refRangeText: e.target.value || null })} placeholder={p.resultType === "pos_neg" ? "e.g. Negative" : "e.g. Clear"} className="min-h-9 resize-y py-1.5 leading-tight" /></Field></div>
                  )}

                  <div className="col-span-1"><Button variant="ghost" size="icon-sm" onClick={() => removeParam(i)} className="text-destructive" aria-label="Remove"><Trash2 className="size-4" /></Button></div>
                  <div className="col-span-12">
                    <RangeRowsEditor
                      rows={p.refOverrides ?? []}
                      showTable={!!p.refShowTable}
                      text={p.refRangeText}
                      onChange={(refOverrides, refShowTable) => updateParam(i, { refOverrides, refShowTable })}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
              <Beaker className="mr-1 inline size-4" /> Add parameters for tests with several values, e.g. CBC.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
