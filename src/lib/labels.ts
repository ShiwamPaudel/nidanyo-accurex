import "server-only";
import { and, eq, inArray, ne, asc } from "drizzle-orm";
import { db } from "@/db/client";
import { samples, visits, patients, visitTests, tests, labSettings } from "@/db/schema";
import { resolveLabelConfig, type LabelConfig, type LabelData } from "@/lib/label-config";
import { ageLabel } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export async function getLabelConfig(labId: string): Promise<LabelConfig> {
  const s = (await db.select({ c: labSettings.labelConfig }).from(labSettings).where(eq(labSettings.labId, labId))).at(0);
  return resolveLabelConfig(s?.c);
}

/**
 * Label data for a visit's tubes (or chosen tubes). Each tube lists the short
 * codes of the tests drawn into it, so the bench can see at a glance what the
 * tube is for. Rejected tubes are skipped.
 */
export async function loadLabels(labId: string, sel: { visitId?: string | null; sampleIds?: string[] | null }): Promise<LabelData[]> {
  const conds = [eq(samples.labId, labId), ne(samples.status, "rejected")];
  if (sel.sampleIds?.length) conds.push(inArray(samples.id, sel.sampleIds));
  else if (sel.visitId) conds.push(eq(samples.visitId, sel.visitId));
  else return [];
  const rows = await db
    .select({
      id: samples.id,
      code: samples.code,
      visitId: samples.visitId,
      sampleTypeId: samples.sampleTypeId,
      sampleTypeName: samples.sampleTypeName,
      collectedAt: samples.collectedAt,
      createdAt: samples.createdAt,
      visitCode: visits.code,
      priority: visits.priority,
      patientName: patients.fullName,
      gender: patients.gender,
      ageValue: patients.ageValue,
      ageUnit: patients.ageUnit,
    })
    .from(samples)
    .innerJoin(visits, eq(samples.visitId, visits.id))
    .innerJoin(patients, eq(visits.patientId, patients.id))
    .where(and(...conds))
    .orderBy(asc(samples.createdAt));
  if (rows.length === 0) return [];
  const vt = await db
    .select({ visitId: visitTests.visitId, sampleTypeId: visitTests.sampleTypeId, groupName: visitTests.groupName, shortCode: tests.shortCode, name: visitTests.testName })
    .from(visitTests)
    .leftJoin(tests, eq(visitTests.testId, tests.id))
    .where(and(inArray(visitTests.visitId, [...new Set(rows.map((r) => r.visitId))]), ne(visitTests.status, "cancelled")));
  return rows.map((r) => {
    const forTube = vt.filter((t) => t.visitId === r.visitId && t.sampleTypeId === r.sampleTypeId);
    const codes = [...new Set(forTube.map((t) => t.groupName ?? (t.shortCode || t.name)))];
    return {
      code: r.code,
      patientName: r.patientName,
      ageSex: `${ageLabel(r.ageValue, r.ageUnit)}/${(r.gender ?? "").charAt(0).toUpperCase()}`,
      visitCode: r.visitCode,
      sampleType: r.sampleTypeName ?? "Sample",
      tests: codes.join(", "),
      date: fmtDate(r.collectedAt ?? r.createdAt),
      urgent: r.priority === "urgent",
    };
  });
}

/** The extra per-visit label (request form / transport bag). */
export function visitLabel(first: LabelData): LabelData {
  return { ...first, code: first.visitCode, sampleType: "REQUEST FORM", tests: "" };
}

// ── Printer languages ─────────────────────────────────────────────────────

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 2))}..` : s); // ASCII only: thermal fonts lack "…"
/** Thermal printer fonts are ASCII; strip anything else (Devanagari prints via browser mode). */
const ascii = (s: string) => s.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").trim();

/** Approximate Code 128 (set B) width in modules: start + data + check + stop. */
const code128Modules = (s: string) => 11 * (s.length + 2) + 13;

function lineFields(l: LabelData, c: LabelConfig) {
  const top = c.showPatient ? ascii(l.patientName) : "";
  const second = [c.showAgeSex ? l.ageSex : "", c.showVisit ? l.visitCode : ""].filter(Boolean).join("  ");
  const bottom = [l.sampleType, c.showTests ? l.tests : "", c.showDate ? l.date : ""].filter(Boolean).map(ascii).join(" | ");
  return { top, second: ascii(second), bottom };
}

/** Zebra ZPL II — one ^XA…^XZ block per label. */
export function toZpl(labels: LabelData[], c: LabelConfig): string {
  const dpmm = c.dpi === 300 ? 12 : 8;
  const W = Math.round(c.widthMm * dpmm);
  const H = Math.round(c.heightMm * dpmm);
  const m = Math.round(1.5 * dpmm); // margin
  const fontH = Math.max(18, Math.round(H * 0.11));
  const small = Math.max(16, Math.round(H * 0.095));
  const chars = Math.floor((W - 2 * m) / (fontH * 0.55));
  const esc = (s: string) => s.replace(/[\^~\\]/g, " ");
  return labels
    .map((l) => {
      const f = lineFields(l, c);
      const narrow = Math.max(1, Math.min(3, Math.floor((W - 2 * m) / code128Modules(l.code))));
      const bw = code128Modules(l.code) * narrow;
      const bx = Math.max(m, Math.round((W - bw) / 2));
      let y = m;
      const out = [`^XA^CI28^PW${W}^LL${H}^LH0,0`];
      if (f.top) {
        out.push(`^FO${m},${y}^A0N,${fontH},${fontH}^FD${esc(clip(f.top, chars - (l.urgent ? 5 : 0)))}^FS`);
        if (l.urgent) out.push(`^FO${W - m - fontH * 3},${y}^A0N,${fontH},${fontH}^FR^FDSTAT^FS`);
        y += fontH + 4;
      }
      if (f.second) {
        out.push(`^FO${m},${y}^A0N,${small},${small}^FD${esc(clip(f.second, chars + 4))}^FS`);
        y += small + 4;
      }
      const bottomH = f.bottom ? small + 4 : 0;
      const textUnder = small + 4;
      const bh = Math.max(dpmm * 5, H - y - bottomH - textUnder - m);
      out.push(`^BY${narrow},3,${bh}^FO${bx},${y}^BCN,${bh},Y,N,N^FD${esc(l.code)}^FS`);
      if (f.bottom) out.push(`^FO${m},${H - m - small}^A0N,${small},${small}^FD${esc(clip(f.bottom, chars + 6))}^FS`);
      out.push(`^PQ${c.copies},0,1,N^XZ`);
      return out.join("\n");
    })
    .join("\n");
}

/** TSC TSPL / TSPL2 (also Xprinter, Gprinter, most Chinese thermal printers). */
export function toTspl(labels: LabelData[], c: LabelConfig): string {
  const dpmm = c.dpi === 300 ? 12 : 8;
  const W = Math.round(c.widthMm * dpmm);
  const H = Math.round(c.heightMm * dpmm);
  const m = Math.round(1.5 * dpmm);
  const q = (s: string) => s.replace(/"/g, "'");
  // Font "2" is 12x20 dots at 203 dpi; "1" is 8x12.
  const big = c.dpi === 300 ? "3" : "2";
  const sm = c.dpi === 300 ? "2" : "1";
  const bigH = c.dpi === 300 ? 24 : 20;
  const smH = c.dpi === 300 ? 20 : 12;
  const chars = Math.floor((W - 2 * m) / (c.dpi === 300 ? 16 : 12));
  const head = [`SIZE ${c.widthMm} mm,${c.heightMm} mm`, `GAP ${c.gapMm} mm,0 mm`, "DIRECTION 1", "REFERENCE 0,0", "CODEPAGE UTF-8"];
  const body = labels.map((l) => {
    const f = lineFields(l, c);
    const narrow = Math.max(1, Math.min(3, Math.floor((W - 2 * m) / code128Modules(l.code))));
    const bw = code128Modules(l.code) * narrow;
    const bx = Math.max(m, Math.round((W - bw) / 2));
    let y = m;
    const out = ["CLS"];
    if (f.top) {
      out.push(`TEXT ${m},${y},"${big}",0,1,1,"${q(clip(f.top, chars - (l.urgent ? 5 : 0)))}"`);
      if (l.urgent) out.push(`TEXT ${W - m - 60},${y},"${big}",0,1,1,"STAT"`);
      y += bigH + 4;
    }
    if (f.second) {
      out.push(`TEXT ${m},${y},"${sm}",0,1,1,"${q(clip(f.second, chars + 8))}"`);
      y += smH + 4;
    }
    const bottomH = f.bottom ? smH + 4 : 0;
    const bh = Math.max(dpmm * 5, H - y - bottomH - (smH + 6) - m);
    out.push(`BARCODE ${bx},${y},"128",${bh},1,0,${narrow},${narrow * 2},"${q(l.code)}"`);
    if (f.bottom) out.push(`TEXT ${m},${H - m - smH},"${sm}",0,1,1,"${q(clip(f.bottom, chars + 12))}"`);
    out.push(`PRINT 1,${c.copies}`);
    return out.join("\n");
  });
  return [...head, ...body].join("\n") + "\n";
}

export function toPrinterLanguage(labels: LabelData[], c: LabelConfig) {
  return c.language === "tspl" ? toTspl(labels, c) : toZpl(labels, c);
}
