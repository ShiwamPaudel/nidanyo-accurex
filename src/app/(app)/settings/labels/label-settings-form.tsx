"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Plug, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LabelFace } from "@/components/labels/label-face";
import { LABEL_SIZES, type LabelConfig } from "@/lib/label-config";
import { saveLabelConfig } from "@/lib/actions/settings-actions";

const SAMPLE = { code: "S-000123", patientName: "Ram Bahadur Thapa", ageSex: "45Y/M", visitCode: "V-000456", sampleType: "Serum", tests: "LFT, RFT, TSH", date: "2083-08-20", urgent: false };

export function LabelSettingsForm({ initial, canManage, sampleBarcode }: { initial: LabelConfig; canManage: boolean; sampleBarcode: string }) {
  const router = useRouter();
  const [c, setC] = useState<LabelConfig>(initial);
  const [pending, start] = useTransition();
  const [bridge, setBridge] = useState<null | { ok: boolean; text: string }>(null);
  const set = <K extends keyof LabelConfig>(k: K, v: LabelConfig[K]) => setC((x) => ({ ...x, [k]: v }));
  const sizeKey = `${c.widthMm}x${c.heightMm}`;

  async function testBridge() {
    setBridge(null);
    try {
      const r = await fetch(`${c.bridgeUrl.replace(/\/$/, "")}/status`, { cache: "no-store" });
      const s = await r.json();
      const printers = Object.keys(s.printers ?? {});
      setBridge({ ok: true, text: `Bridge ${s.version ?? ""} on ${s.hostname ?? "this PC"} · printers: ${printers.length ? printers.join(", ") : "none configured"}${printers.length && !printers.includes(c.printerName) ? ` — “${c.printerName}” not found` : ""}` });
    } catch {
      setBridge({ ok: false, text: "No bridge answering at that address on this computer. Is Nidanyo Bridge running?" });
    }
  }

  async function testPrint() {
    try {
      const data =
        c.language === "tspl"
          ? `SIZE ${c.widthMm} mm,${c.heightMm} mm\nGAP ${c.gapMm} mm,0 mm\nCLS\nTEXT 16,16,"2",0,1,1,"Nidanyo test label"\nBARCODE 16,48,"128",60,1,0,2,4,"S-000123"\nPRINT 1,1\n`
          : `^XA^PW${Math.round(c.widthMm * (c.dpi === 300 ? 12 : 8))}^FO16,16^A0N,24,24^FDNidanyo test label^FS^BY2,3,60^FO16,50^BCN,60,Y,N,N^FDS-000123^FS^XZ`;
      const r = await fetch(`${c.bridgeUrl.replace(/\/$/, "")}/print`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ printer: c.printerName, language: c.language, data }) });
      const out = await r.json();
      if (!r.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${r.status}`);
      toast.success(`Test label sent to ${out.printer ?? c.printerName}`);
    } catch (e) {
      toast.error(`Test print failed: ${e instanceof Error ? e.message : "bridge offline"}`);
    }
  }

  function save() {
    start(async () => {
      const r = await saveLabelConfig(c as unknown as Record<string, unknown>);
      if (r.ok) {
        toast.success(r.message ?? "Saved");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  const Toggle = ({ k, label }: { k: "showPatient" | "showAgeSex" | "showVisit" | "showTests" | "showDate" | "autoPrintOnBill" | "extraVisitLabel"; label: string }) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={c[k]} onChange={(e) => set(k, e.target.checked)} disabled={!canManage} className="size-4 accent-[#075323]" /> {label}
    </label>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Label stock</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Size">
                <Select
                  value={LABEL_SIZES.some((s) => `${s.w}x${s.h}` === sizeKey) ? sizeKey : "custom"}
                  onChange={(e) => {
                    const s = LABEL_SIZES.find((x) => `${x.w}x${x.h}` === e.target.value);
                    if (s) setC((x) => ({ ...x, widthMm: s.w, heightMm: s.h }));
                  }}
                  disabled={!canManage}
                >
                  {LABEL_SIZES.map((s) => <option key={`${s.w}x${s.h}`} value={`${s.w}x${s.h}`}>{s.label}</option>)}
                  <option value="custom">Custom…</option>
                </Select>
              </Field>
              <Field label="Width (mm)"><Input type="number" value={c.widthMm} onChange={(e) => set("widthMm", Number(e.target.value))} disabled={!canManage} /></Field>
              <Field label="Height (mm)"><Input type="number" value={c.heightMm} onChange={(e) => set("heightMm", Number(e.target.value))} disabled={!canManage} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Gap between labels (mm)"><Input type="number" value={c.gapMm} onChange={(e) => set("gapMm", Number(e.target.value))} disabled={!canManage} /></Field>
              <Field label="Printer resolution">
                <Select value={c.dpi} onChange={(e) => set("dpi", Number(e.target.value) as 203 | 300)} disabled={!canManage}>
                  <option value={203}>203 dpi (8 dots/mm)</option>
                  <option value={300}>300 dpi (12 dots/mm)</option>
                </Select>
              </Field>
              <Field label="Copies per tube"><Input type="number" min={1} max={5} value={c.copies} onChange={(e) => set("copies", Number(e.target.value))} disabled={!canManage} /></Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Toggle k="showPatient" label="Patient name" />
              <Toggle k="showAgeSex" label="Age / sex" />
              <Toggle k="showVisit" label="Visit number" />
              <Toggle k="showTests" label="Tests in the tube" />
              <Toggle k="showDate" label="Collection date" />
              <Toggle k="extraVisitLabel" label="Extra label for the request form" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>How labels print</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" disabled={!canManage} onClick={() => set("printMode", "browser")} className={`rounded-xl border p-3 text-left ${c.printMode === "browser" ? "border-brand-600 bg-brand-50" : "border-border"}`}>
                <p className="font-semibold">Browser print</p>
                <p className="text-xs text-muted-foreground">Any label printer with a Windows/Mac driver. Set the same label size in the driver, margins “None”.</p>
              </button>
              <button type="button" disabled={!canManage} onClick={() => set("printMode", "bridge")} className={`rounded-xl border p-3 text-left ${c.printMode === "bridge" ? "border-brand-600 bg-brand-50" : "border-border"}`}>
                <p className="font-semibold">Direct (Nidanyo Bridge) <Badge tone="brand">recommended</Badge></p>
                <p className="text-xs text-muted-foreground">One click, no dialog. Sends ZPL / TSPL to the printer through the bridge running on this PC.</p>
              </button>
            </div>
            {c.printMode === "bridge" && (
              <div className="space-y-3 rounded-xl border border-border p-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Printer language">
                    <Select value={c.language} onChange={(e) => set("language", e.target.value as "zpl" | "tspl")} disabled={!canManage}>
                      <option value="zpl">ZPL — Zebra (GK420, ZD220, ZD421…)</option>
                      <option value="tspl">TSPL — TSC, Xprinter, Gprinter…</option>
                    </Select>
                  </Field>
                  <Field label="Bridge address" hint="On the PC at the counter"><Input value={c.bridgeUrl} onChange={(e) => set("bridgeUrl", e.target.value)} disabled={!canManage} /></Field>
                  <Field label="Printer name in bridge"><Input value={c.printerName} onChange={(e) => set("printerName", e.target.value)} disabled={!canManage} /></Field>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={testBridge}><Plug className="size-4" /> Test bridge</Button>
                  <Button variant="outline" size="sm" onClick={testPrint}><Printer className="size-4" /> Print test label</Button>
                </div>
                {bridge && <p className={`text-sm ${bridge.ok ? "text-brand-700" : "text-destructive"}`}>{bridge.text}</p>}
                <p className="text-xs text-muted-foreground">Thermal printer fonts can&apos;t print Devanagari; names are printed in Latin letters in this mode. Use browser print if names are entered in Nepali.</p>
              </div>
            )}
            <Toggle k="autoPrintOnBill" label="Print tube labels automatically after “Create visit & bill”" />
          </CardContent>
        </Card>

        {canManage && <Button onClick={save} loading={pending}><Save className="size-4" /> Save label settings</Button>}
      </div>

      <div>
        <Card className="lg:sticky lg:top-20">
          <CardHeader><CardTitle>Preview (actual size)</CardTitle></CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            <div className="rounded border border-dashed border-border p-2">
              <LabelFace label={SAMPLE} cfg={c} barcode={sampleBarcode} />
            </div>
            <p className="text-center text-xs text-muted-foreground">Code 128 — reads on every handheld scanner and analyzer barcode reader.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
