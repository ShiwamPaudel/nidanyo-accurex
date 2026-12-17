import { refRangeText } from "@/lib/result-flags";

/**
 * Reference ranges that depend on the patient's gender and age.
 *
 * A test (or parameter) may carry rows such as Male / <20 / 23-67. Each row is
 * kept as it was typed, so it prints that way, and is read here to work out
 * which one applies to a patient and whether a result is High or Low.
 */
export interface RangeRow {
  /** "Male", "Female", "All", or the lab's own words ("Follicular phase"). */
  group: string;
  /** "<20", "20-50", ">50", "<6 months"; empty for any age. */
  age: string;
  /** "23-67", "<5", ">40". */
  range: string;
}

export interface RangeSource {
  refLow?: number | null;
  refHigh?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  refRangeText?: string | null;
  refOverrides?: RangeRow[] | null;
  /** Print every row as a table instead of only the patient's own range. */
  refShowTable?: boolean | null;
}

export interface RangePatient {
  gender?: string | null;
  ageValue?: number | null;
  ageUnit?: string | null;
}

export const RANGE_GROUPS = ["Male", "Female", "All"] as const;
/** Rows with the lab's own words are printed, never matched to a patient. */
export const isMatchedGroup = (group: string) => (RANGE_GROUPS as readonly string[]).includes(group);

const NUM = String.raw`[-+]?\d[\d,]*(?:\.\d+)?|[-+]?\.\d+`;
const BETWEEN = new RegExp(String.raw`^(${NUM})\s*(?:-|–|—|to)\s*(${NUM})$`, "i");
const BELOW = new RegExp(String.raw`^(?:<=?|≤|below|under|up\s*to)\s*(${NUM})$`, "i");
const ABOVE = new RegExp(String.raw`^(?:>=?|≥|above|over)\s*(${NUM})$`, "i");
const toNum = (s: string) => Number(s.replace(/,/g, ""));

/** "23-67" → 23 and 67; "<5" → up to 5; null when it cannot be read safely. */
export function parseRange(text: string | null | undefined): { low: number | null; high: number | null } | null {
  const t = (text ?? "").trim();
  let m = BETWEEN.exec(t);
  if (m) {
    const low = toNum(m[1]);
    const high = toNum(m[2]);
    return low <= high ? { low, high } : null;
  }
  if ((m = BELOW.exec(t))) return { low: null, high: toNum(m[1]) };
  if ((m = ABOVE.exec(t))) return { low: toNum(m[1]), high: null };
  return null;
}

const DAYS = { days: 1, weeks: 7, months: 30.4375, years: 365.25 } as const;
type AgeUnit = keyof typeof DAYS;
const AGE_UNITS: [RegExp, AgeUnit][] = [
  [/\s*(?:years?|yrs?|y)\.?$/i, "years"],
  [/\s*(?:months?|mos?|m)\.?$/i, "months"],
  [/\s*(?:weeks?|wks?|w)\.?$/i, "weeks"],
  [/\s*(?:days?|d)\.?$/i, "days"],
];

/** Reads an age box. Null when it cannot be read. Years unless it says otherwise. */
export function parseAge(text: string): { unit: AgeUnit; test: (age: number) => boolean } | null {
  let t = text.trim();
  let unit: AgeUnit = "years";
  for (const [re, u] of AGE_UNITS) {
    if (re.test(t)) {
      unit = u;
      t = t.replace(re, "").trim();
      break;
    }
  }
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)\s*(?:-|–|—|to)\s*(\d+)$/i.exec(t))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a <= b ? { unit, test: (n) => n >= a && n <= b } : null;
  }
  if ((m = /^(<=|≤|<|>=|≥|>)\s*(\d+)$/.exec(t))) {
    const n = Number(m[2]);
    const op = m[1];
    return {
      unit,
      test: (age) => (op === "<" ? age < n : op === ">" ? age > n : op === "<=" || op === "≤" ? age <= n : age >= n),
    };
  }
  if ((m = /^(\d+)\s*\+$/.exec(t))) {
    const n = Number(m[1]);
    return { unit, test: (age) => age >= n };
  }
  return null;
}

/** Completed years, months... as a birthday counts them, so 20-50 includes all of age 50. */
function ageIn(unit: AgeUnit, p: RangePatient): number | null {
  if (p.ageValue == null) return null;
  const from = DAYS[(p.ageUnit ?? "years") as AgeUnit] ?? DAYS.years;
  return Math.floor((p.ageValue * from) / DAYS[unit] + 1e-9);
}

/**
 * The row for this patient. A row for their age beats one for any age, and a
 * row for their gender beats "All"; between equals, the first one listed.
 */
export function matchRow(rows: RangeRow[], p: RangePatient): RangeRow | null {
  let best: RangeRow | null = null;
  let bestScore = -1;
  for (const r of rows) {
    if (!r.range.trim() || !isMatchedGroup(r.group)) continue;
    if (r.group !== "All" && r.group.toLowerCase() !== p.gender) continue;
    if (r.age.trim()) {
      const age = parseAge(r.age);
      const n = age && ageIn(age.unit, p);
      if (!age || n == null || !age.test(n)) continue;
    }
    const score = (r.age.trim() ? 2 : 0) + (r.group !== "All" ? 1 : 0);
    if (score > bestScore) [best, bestScore] = [r, score];
  }
  return best;
}

/**
 * The rows as one text: a line per row, tabs between columns, headings first.
 * This is what a result stores, and `RangeText` draws it as a table. A column
 * nobody filled is left out.
 */
export function tableText(rows: RangeRow[]): string {
  const cols = [
    { head: "Gender", of: (r: RangeRow) => r.group },
    { head: "Age", of: (r: RangeRow) => r.age },
    { head: "Ref. Range", of: (r: RangeRow) => r.range },
  ].filter((c) => rows.some((r) => c.of(r).trim()));
  return [cols.map((c) => c.head), ...rows.map((r) => cols.map((c) => c.of(r).trim()))].map((l) => l.join("\t")).join("\n");
}

export const isRangeTable = (text: string | null | undefined) => !!text && text.includes("\t");

/**
 * The range that applies to one patient, ready for `computeFlag`.
 * `refText` is what prints; `ownText` is the patient's own range, for screens
 * where a result is typed.
 */
export function resolveRange(src: RangeSource | null | undefined, patient: RangePatient | null | undefined) {
  const base = {
    refLow: src?.refLow ?? null,
    refHigh: src?.refHigh ?? null,
    criticalLow: src?.criticalLow ?? null,
    criticalHigh: src?.criticalHigh ?? null,
  };
  const general = refRangeText({ ...base, refRangeText: src?.refRangeText });
  const rows = src?.refOverrides ?? [];
  if (rows.length === 0) return { ...base, refText: general, ownText: general };

  const table = tableText(rows);
  const row = matchRow(rows, patient ?? {});
  if (row) {
    const parsed = parseRange(row.range);
    const own = row.range.trim();
    return { ...base, refLow: parsed?.low ?? null, refHigh: parsed?.high ?? null, refText: src?.refShowTable ? table : own, ownText: own };
  }
  // No row fits (or the lab's own words, e.g. cycle phases): the general range
  // if there is one, otherwise every row, so a range is never hidden.
  const own = general === "—" ? table : general;
  return { ...base, refText: src?.refShowTable ? table : own, ownText: own };
}

/** What is wrong with the rows, in words for the form; null when they are fine. */
export function rangeRowsProblem(rows: RangeRow[], numeric: boolean): string | null {
  for (const [i, r] of rows.entries()) {
    const at = `Reference range row ${i + 1}`;
    if (!r.group.trim()) return `${at}: type a name for the group.`;
    if (!isMatchedGroup(r.group)) continue; // printed as typed
    if (r.age.trim() && !parseAge(r.age)) return `${at}: write the age like <20, 20-50 or >50.`;
    if (numeric && r.range.trim() && !parseRange(r.range)) return `${at}: write the range like 23-67, <5 or >40, lowest number first.`;
  }
  return null;
}

/**
 * Rows read from a range typed as text ("Male: 10-40" on one line, "Female:
 * 7-35" on the next), so it need not be typed twice. Null unless every line is
 * understood and at least one is for males or females.
 */
export function rowsFromText(text: string | null | undefined): RangeRow[] | null {
  const lines = (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const rows: RangeRow[] = [];
  for (const line of lines) {
    if (/\bage\b/i.test(line) && /\bref/i.test(line)) continue; // typed headings
    const m = /^([A-Za-z][^\d<>≤≥:]*?)\s*:?\s*([\d<>≤≥].*)?$/.exec(line);
    if (!m) return null;
    const cells = (m[2] ?? "").split(/\s+/).filter(Boolean);
    if (cells.length > 2) return null;
    const range = cells.pop() ?? "";
    const age = cells.pop() ?? "";
    if ((range && !parseRange(range) && !/^[\d.,<>≤≥–-]+$/.test(range)) || (age && !parseAge(age))) return null;
    const name = m[1].trim();
    const group = /^males?$/i.test(name) ? "Male" : /^females?$/i.test(name) ? "Female" : name[0].toUpperCase() + name.slice(1);
    rows.push({ group, age, range });
  }
  return rows.some((r) => r.group === "Male" || r.group === "Female") ? rows : null;
}
