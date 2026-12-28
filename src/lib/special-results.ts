/**
 * Structured results for microbiology culture and histopathology. They are
 * stored as ordinary result_values rows (so versioning, approval and the
 * public link work unchanged) and rebuilt into a structured form for the
 * editor and the printed report.
 *
 * Culture: fixed fields by label, then one row per antibiotic — label = drug,
 * value = Sensitive / Intermediate / Resistant, unit = zone (mm), refText =
 * "sensitivity" marks the row as part of the sensitivity panel.
 */
import type { ResultFlag } from "@/lib/result-flags";

export type SpecialKind = "culture" | "histopathology";
export const isSpecialKind = (t: string | null | undefined): t is SpecialKind => t === "culture" || t === "histopathology";

export type Interp = "Sensitive" | "Intermediate" | "Resistant";
export interface CultureData {
  specimen: string;
  result: string; // No growth | Growth | Normal flora | Contaminated
  organism: string;
  colonyCount: string;
  incubation: string;
  comment: string;
  antibiotics: { name: string; zone: string; interp: Interp | "" }[];
}
export interface HistoData {
  specimen: string;
  clinicalHistory: string;
  gross: string;
  microscopic: string;
  diagnosis: string;
  comment: string;
}

export const CULTURE_RESULTS = ["No growth", "Growth", "Normal flora", "Contaminated — repeat sample"];
/*
 * Common lists, offered until the lab has its own (Settings → Microbiology).
 */
const COMMON_ORGANISMS = [
  "Escherichia coli", "Klebsiella pneumoniae", "Proteus mirabilis", "Pseudomonas aeruginosa", "Enterococcus faecalis",
  "Staphylococcus aureus", "Coagulase-negative Staphylococcus", "Streptococcus pyogenes", "Acinetobacter baumannii",
  "Citrobacter spp.", "Enterobacter spp.", "Salmonella Typhi", "Candida albicans",
];
const COMMON_PANELS: Record<string, string[]> = {
  "Urine (Gram-negative)": ["Nitrofurantoin", "Amikacin", "Ceftriaxone", "Meropenem", "Gentamicin", "Amoxicillin–clavulanate", "Ciprofloxacin", "Cotrimoxazole"],
  "Gram-positive": ["Penicillin", "Oxacillin (cefoxitin)", "Vancomycin", "Linezolid", "Erythromycin", "Clindamycin", "Gentamicin", "Ciprofloxacin", "Cotrimoxazole"],
  "Blood / sputum (Gram-negative)": ["Ampicillin", "Ceftriaxone", "Ceftazidime", "Cefepime", "Piperacillin–tazobactam", "Meropenem", "Amikacin", "Ciprofloxacin", "Colistin"],
};

export interface CultureLists {
  antibiotics: string[];
  organisms: string[];
  panels: { name: string; items: string[] }[];
}
export const COMMON_LISTS: CultureLists = {
  antibiotics: [...new Set(Object.values(COMMON_PANELS).flat())].sort((a, b) => a.localeCompare(b)),
  organisms: COMMON_ORGANISMS,
  panels: Object.entries(COMMON_PANELS).map(([name, items]) => ({ name, items })),
};

/** A start for the lab's Result Master. */
export const COMMON_RESULTS = [
  "Reactive", "Non Reactive", "Positive", "Negative", "Weakly Positive", "Detected", "Not Detected", "Present", "Absent",
  "Nil", "Trace", "+", "++", "+++", "++++", "Few", "Moderate", "Plenty", "Normal", "Abnormal",
  "Pale Yellow", "Yellow", "Amber", "Red", "Brown", "Clear", "Slightly Turbid", "Turbid", "Acidic", "Alkaline", "Neutral",
];

const SENS = "sensitivity";

const CULTURE_LABELS = { specimen: "Specimen", result: "Culture result", organism: "Organism isolated", colonyCount: "Colony count", incubation: "Incubation", comment: "Comment" } as const;
const HISTO_LABELS = { specimen: "Specimen", clinicalHistory: "Clinical history", gross: "Gross examination", microscopic: "Microscopic examination", diagnosis: "Diagnosis", comment: "Comment" } as const;

/** Label of the field that must be filled before a special test can be submitted. */
export const SPECIAL_KEY_FIELD: Record<SpecialKind, string> = { culture: CULTURE_LABELS.result, histopathology: HISTO_LABELS.diagnosis };

export type SpecialValue = { parameterId: null; label: string; value: string; unit?: string | null; refText?: string | null; flag?: ResultFlag };

export function emptyCulture(specimen = ""): CultureData {
  return { specimen, result: "", organism: "", colonyCount: "", incubation: "48 hrs, aerobic, 37 °C", comment: "", antibiotics: [] };
}
export function emptyHisto(specimen = ""): HistoData {
  return { specimen, clinicalHistory: "", gross: "", microscopic: "", diagnosis: "", comment: "" };
}

export function cultureToValues(d: CultureData): SpecialValue[] {
  const growth = d.result === "Growth";
  const out: SpecialValue[] = (Object.keys(CULTURE_LABELS) as (keyof typeof CULTURE_LABELS)[])
    .filter((k) => k !== "comment" || d.comment.trim())
    .filter((k) => growth || (k !== "organism" && k !== "colonyCount"))
    .map((k) => ({ parameterId: null, label: CULTURE_LABELS[k], value: String(d[k] ?? ""), flag: growth && (k === "result" || k === "organism") ? "abnormal" : "normal" }));
  if (growth) {
    for (const a of d.antibiotics.filter((x) => x.name.trim() && x.interp)) {
      out.push({ parameterId: null, label: a.name.trim(), value: a.interp, unit: a.zone.trim() || null, refText: SENS, flag: a.interp === "Resistant" ? "abnormal" : "normal" });
    }
  }
  return out;
}

export function histoToValues(d: HistoData): SpecialValue[] {
  return (Object.keys(HISTO_LABELS) as (keyof typeof HISTO_LABELS)[])
    .filter((k) => k !== "comment" || d.comment.trim())
    .map((k) => ({ parameterId: null, label: HISTO_LABELS[k], value: d[k] ?? "", flag: "normal" as ResultFlag }));
}

type StoredValue = { label: string; valueText: string | null; unit: string | null; refText: string | null };

export function valuesToCulture(values: StoredValue[], specimen = ""): CultureData {
  const d = emptyCulture(specimen);
  for (const v of values) {
    if (v.refText === SENS) {
      d.antibiotics.push({ name: v.label, zone: v.unit ?? "", interp: (v.valueText as Interp) ?? "" });
      continue;
    }
    const key = (Object.keys(CULTURE_LABELS) as (keyof typeof CULTURE_LABELS)[]).find((k) => CULTURE_LABELS[k] === v.label);
    if (key) d[key] = v.valueText ?? "";
  }
  return d;
}

export function valuesToHisto(values: StoredValue[], specimen = ""): HistoData {
  const d = emptyHisto(specimen);
  for (const v of values) {
    const key = (Object.keys(HISTO_LABELS) as (keyof typeof HISTO_LABELS)[]).find((k) => HISTO_LABELS[k] === v.label);
    if (key) d[key] = v.valueText ?? "";
  }
  return d;
}

/** Split stored culture rows into the key fields and the sensitivity panel (report rendering). */
export function splitCultureRows<T extends StoredValue>(values: T[]) {
  return { fields: values.filter((v) => v.refText !== SENS), sensitivity: values.filter((v) => v.refText === SENS) };
}
