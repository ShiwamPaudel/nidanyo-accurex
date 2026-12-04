"use client";

import { Pill, Plus, Trash2, Microscope, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ANTIBIOTIC_PANELS, CULTURE_RESULTS, ORGANISMS, type CultureData, type HistoData, type Interp } from "@/lib/special-results";

const INTERP: Interp[] = ["Sensitive", "Intermediate", "Resistant"];

export function CultureEditor({ value, onChange, disabled }: { value: CultureData; onChange: (v: CultureData) => void; disabled: boolean }) {
  const set = <K extends keyof CultureData>(k: K, v: CultureData[K]) => onChange({ ...value, [k]: v });
  const growth = value.result === "Growth";
  const setAb = (i: number, patch: Partial<CultureData["antibiotics"][number]>) => set("antibiotics", value.antibiotics.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
      <div className="space-y-3">
        <div><Label>Specimen</Label><Input value={value.specimen} onChange={(e) => set("specimen", e.target.value)} disabled={disabled} placeholder="Mid-stream urine" /></div>
        <div>
          <Label>Culture result</Label>
          <Select value={value.result} onChange={(e) => set("result", e.target.value)} disabled={disabled}>
            <option value="">— select —</option>
            {CULTURE_RESULTS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        {growth && (
          <>
            <div>
              <Label>Organism isolated</Label>
              <Input list="organisms" value={value.organism} onChange={(e) => set("organism", e.target.value)} disabled={disabled} className="font-semibold italic" />
              <datalist id="organisms">{ORGANISMS.map((o) => <option key={o} value={o} />)}</datalist>
            </div>
            <div><Label>Colony count</Label><Input value={value.colonyCount} onChange={(e) => set("colonyCount", e.target.value)} disabled={disabled} placeholder="> 10^5 CFU/mL" /></div>
          </>
        )}
        <div><Label>Incubation</Label><Input value={value.incubation} onChange={(e) => set("incubation", e.target.value)} disabled={disabled} /></div>
        <div><Label>Comment</Label><Textarea rows={2} value={value.comment} onChange={(e) => set("comment", e.target.value)} disabled={disabled} /></div>
      </div>
      <div className={cn("rounded-lg border border-border p-3", !growth && "opacity-60")}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-semibold"><Pill className="size-4" /> Antibiotic sensitivity (Kirby-Bauer)</p>
          {growth && !disabled && (
            <Select className="h-8 w-auto text-xs" value="" onChange={(e) => {
              const panel = ANTIBIOTIC_PANELS[e.target.value];
              if (panel) set("antibiotics", [...value.antibiotics, ...panel.filter((n) => !value.antibiotics.some((a) => a.name === n)).map((name) => ({ name, zone: "", interp: "" as const }))]);
            }}>
              <option value="">Load panel…</option>
              {Object.keys(ANTIBIOTIC_PANELS).map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          )}
        </div>
        {!growth ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Sensitivity is reported when there is significant growth.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th className="py-1.5">Antibiotic</th><th className="py-1.5">Zone (mm)</th><th className="py-1.5">Interpretation</th><th /></tr></thead>
            <tbody>
              {value.antibiotics.map((a, i) => (
                <tr key={i} className="border-b border-border/60">
                  <td className="py-1 pr-2"><Input className="h-8" value={a.name} onChange={(e) => setAb(i, { name: e.target.value })} disabled={disabled} /></td>
                  <td className="py-1 pr-2"><Input className="h-8 w-20" inputMode="decimal" value={a.zone} onChange={(e) => setAb(i, { zone: e.target.value })} disabled={disabled} /></td>
                  <td className="py-1 pr-2">
                    <div className="flex gap-1">
                      {INTERP.map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={disabled}
                          onClick={() => setAb(i, { interp: a.interp === t ? "" : t })}
                          className={cn(
                            "rounded-md border px-2 py-1 text-xs font-medium",
                            a.interp === t
                              ? t === "Sensitive" ? "border-brand-600 bg-brand-50 text-brand-700" : t === "Intermediate" ? "border-amber-500 bg-amber-50 text-amber-800" : "border-red-500 bg-red-50 text-destructive"
                              : "border-border text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {t[0]}<span className="hidden sm:inline">{t.slice(1)}</span>
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="py-1 text-right">{!disabled && <Button size="icon-sm" variant="ghost" onClick={() => set("antibiotics", value.antibiotics.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="size-3.5" /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {growth && !disabled && (
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => set("antibiotics", [...value.antibiotics, { name: "", zone: "", interp: "" }])}><Plus className="size-3.5" /> Add antibiotic</Button>
        )}
      </div>
    </div>
  );
}

export type HistoTemplate = { id: string; name: string; gross: string | null; microscopic: string | null; diagnosis: string | null };

export function HistoEditor({ value, onChange, disabled, templates, caseNo }: { value: HistoData; onChange: (v: HistoData) => void; disabled: boolean; templates: HistoTemplate[]; caseNo: string | null }) {
  const set = <K extends keyof HistoData>(k: K, v: HistoData[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Microscope className="size-4" /> {caseNo ? `Case ${caseNo}` : "Histopathology"}</p>
        {!disabled && templates.length > 0 && (
          <Select className="h-8 w-auto text-xs" value="" onChange={(e) => {
            const t = templates.find((x) => x.id === e.target.value);
            if (t) onChange({ ...value, gross: t.gross ?? value.gross, microscopic: t.microscopic ?? value.microscopic, diagnosis: t.diagnosis ?? value.diagnosis });
          }}>
            <option value="">Apply report template…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Specimen</Label><Input value={value.specimen} onChange={(e) => set("specimen", e.target.value)} disabled={disabled} placeholder="Endometrial biopsy" /></div>
        <div><Label>Clinical history</Label><Input value={value.clinicalHistory} onChange={(e) => set("clinicalHistory", e.target.value)} disabled={disabled} /></div>
      </div>
      <div><Label>Gross examination</Label><Textarea rows={3} value={value.gross} onChange={(e) => set("gross", e.target.value)} disabled={disabled} /></div>
      <div><Label>Microscopic examination</Label><Textarea rows={5} value={value.microscopic} onChange={(e) => set("microscopic", e.target.value)} disabled={disabled} /></div>
      <div><Label className="flex items-center gap-1"><FileText className="size-3.5" /> Diagnosis</Label><Textarea rows={2} value={value.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} disabled={disabled} className="font-semibold" /></div>
      <div><Label>Comment</Label><Textarea rows={2} value={value.comment} onChange={(e) => set("comment", e.target.value)} disabled={disabled} /></div>
    </div>
  );
}
