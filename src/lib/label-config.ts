/**
 * Sample-label settings (client-safe). Stored as JSON on lab_settings.label_config.
 *
 * printMode
 *  - "browser": a print page sized exactly to one label per page. Works with
 *    any label printer that has a Windows/macOS driver (Zebra, TSC, Godex,
 *    Xprinter…) — choose the label size in the driver once.
 *  - "bridge": raw printer commands (ZPL for Zebra, TSPL for TSC and most
 *    Chinese thermal printers) sent through the Nidanyo Bridge on the lab PC.
 *    Fastest, exact placement, no print dialog.
 */
export interface LabelConfig {
  widthMm: number;
  heightMm: number;
  gapMm: number;
  dpi: 203 | 300;
  copies: number;
  printMode: "browser" | "bridge";
  language: "zpl" | "tspl";
  bridgeUrl: string;
  printerName: string;
  showPatient: boolean;
  showAgeSex: boolean;
  showVisit: boolean;
  showTests: boolean;
  showDate: boolean;
  autoPrintOnBill: boolean;
  /** Print one extra label per visit (for the request form / home-collection bag). */
  extraVisitLabel: boolean;
}

export const DEFAULT_LABEL_CONFIG: LabelConfig = {
  widthMm: 50,
  heightMm: 25,
  gapMm: 2,
  dpi: 203,
  copies: 1,
  printMode: "browser",
  language: "zpl",
  bridgeUrl: "http://127.0.0.1:9750",
  printerName: "labels",
  showPatient: true,
  showAgeSex: true,
  showVisit: true,
  showTests: true,
  showDate: true,
  autoPrintOnBill: false,
  extraVisitLabel: false,
};

export const LABEL_SIZES = [
  { w: 50, h: 25, label: "50 × 25 mm (most common)" },
  { w: 38, h: 25, label: "38 × 25 mm" },
  { w: 50, h: 30, label: "50 × 30 mm" },
  { w: 60, h: 40, label: "60 × 40 mm" },
  { w: 40, h: 20, label: "40 × 20 mm (small tubes)" },
];

export function resolveLabelConfig(raw: unknown): LabelConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LabelConfig>;
  const c = { ...DEFAULT_LABEL_CONFIG, ...r };
  c.widthMm = clamp(Number(c.widthMm) || 50, 20, 110);
  c.heightMm = clamp(Number(c.heightMm) || 25, 10, 80);
  c.gapMm = clamp(Number(c.gapMm) || 0, 0, 10);
  c.copies = clamp(Math.round(Number(c.copies) || 1), 1, 5);
  c.dpi = Number(c.dpi) === 300 ? 300 : 203;
  c.printMode = c.printMode === "bridge" ? "bridge" : "browser";
  c.language = c.language === "tspl" ? "tspl" : "zpl";
  return c;
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

/** What one label carries. */
export interface LabelData {
  code: string;
  patientName: string;
  ageSex: string;
  visitCode: string;
  sampleType: string;
  tests: string;
  date: string;
  urgent: boolean;
}
