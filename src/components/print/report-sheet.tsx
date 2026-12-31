import { Fragment } from "react";
import { PrintedOn } from "./printed-on";
import { PrintHeader, PrintFooter, type LabInfo } from "./letterhead";
import { RangeText } from "@/components/range-text";
import { flagSymbol, type ResultFlag } from "@/lib/result-flags";
import { isRangeTable } from "@/lib/ref-ranges";
import { ageLabel, genderLabel } from "@/lib/utils";
import { fmtPrintDateTime, type CalendarSystem } from "@/lib/datetime";
import { splitCultureRows } from "@/lib/special-results";
import { cn } from "@/lib/utils";
import type { ReportLayout } from "@/lib/report-layout";

export interface ReportValue {
  id: string;
  label: string;
  valueText: string | null;
  unit: string | null;
  refText: string | null;
  flag: string;
  /** A dropdown result the lab ticked to print bold. */
  bold?: boolean;
}
export interface ReportEntry {
  entry: {
    id: string;
    testName: string;
    interpretation: string | null;
    approvedByName: string | null;
    approvedByDesignation: string | null;
    approvedAt: Date | number | null;
  };
  values: ReportValue[];
  department: string | null;
  note?: string | null;
  method?: string | null;
  /** Profile/panel the test was ordered under (e.g. "Complete Blood Count (CBC)"). */
  groupName?: string | null;
  /** That profile's own note. */
  groupNote?: string | null;
  /**
   * Report columns this test's department prints (Settings → Departments).
   * A department like Parasitology, whose results are pure text, switches the
   * Unit and/or Reference Range column off so the report does not carry a
   * blank strip down every line. Undefined means show — anything that does
   * not supply these keeps the original four-column layout.
   */
  showUnit?: boolean;
  showRefRange?: boolean;
  /** Microbiology culture / histopathology — printed as a narrative block, not value rows. */
  kind?: "culture" | "histopathology" | null;
}

/** Admin-managed signature block. */
export interface ReportSignatory {
  id: string;
  name: string;
  /** Designation. */
  description: string | null;
  /** NHPC / NMC number, as typed. */
  registrationNo?: string | null;
  url: string;
}

/** A graph or photo printed after the report. */
export interface ReportImage {
  id: string;
  url: string;
  /** The test it belongs to. */
  label: string;
}

export interface ReportSheetProps {
  lab: LabInfo;
  headerUrl: string | null;
  footerUrl: string | null;
  /** Blank band reserved at the top of EVERY page when the header is hidden — set it to the height of your pre-printed letterhead. */
  marginTopMm?: number;
  /** Blank band reserved at the bottom of EVERY page when the footer is hidden. */
  marginBottomMm?: number;
  marginXMm?: number;
  /** When false, the digital header band is hidden but its blank space is still reserved on every page (for printing on pre-printed letterpads). */
  showHeader?: boolean;
  /** When false, the digital footer band is hidden but its blank space is still reserved on every page. */
  showFooter?: boolean;
  /** Display calendar (AD/BS). Passed explicitly since this component renders client-side. */
  cal?: CalendarSystem;
  patient: {
    fullName: string;
    code: string;
    gender: string;
    ageValue: number | null;
    ageUnit: string | null;
    phone: string | null;
    address?: string | null;
    referredBy?: string | null;
  };
  visit: {
    code: string;
    referredBy: string | null;
    visitDate: Date | number;
    /** When the samples were drawn: one time, or first and last. Empty prints no line. */
    collectedOn?: (Date | number)[];
  };
  entries: ReportEntry[];
  /** Printed after the results, starting on a new page. */
  images?: ReportImage[];
  /** Notes of the packages ordered, printed after the results. */
  packageNotes?: { id: string; name: string; note: string }[];
  signatories?: ReportSignatory[];
  /** The admin's own text, and whether signatures print on every page or at the end. */
  layout?: ReportLayout;
  /**
   * Code 128 barcode of the patient ID (PNG data URL), shown top-right of the
   * report — the same symbology the sample labels carry, so one scanner pulls
   * up the patient from either a tube or a printed report. Generated server-side
   * (`@/lib/barcode` is server-only) and passed in, like `qrDataUrl`.
   */
  idBarcodeUrl?: string;
  qrDataUrl?: string;
  publicUrl?: string | null;
  watermark?: string;
  /**
   * Shown just above the end-of-report line when the visit still has tests in
   * progress, so a partial report can never be mistaken for the final one.
   * Only the patient's public page passes it — in-lab prints are unaffected.
   */
  pendingNote?: string | null;
}

const DEFAULT_LAYOUT: ReportLayout = { signaturePlacement: "every_page" };

/** A4 final report. Header/footer come from uploaded assets; nothing is hard-coded. */
export function ReportSheet({
  lab,
  headerUrl,
  footerUrl,
  marginTopMm = 14,
  marginBottomMm = 14,
  marginXMm = 12,
  showHeader = true,
  showFooter = true,
  cal,
  patient,
  visit,
  entries,
  images = [],
  packageNotes,
  signatories = [],
  layout = DEFAULT_LAYOUT,
  idBarcodeUrl,
  qrDataUrl,
  publicUrl,
  watermark,
  pendingNote,
}: ReportSheetProps) {
  // Signatures (when on every page), bottom text and the footer band.
  const bottomBand = (
    <>
      <div style={{ padding: `0 ${marginXMm}mm` }}>
        <ReportPageBottom layout={layout} signatories={signatories} />
      </div>
      {/* Reserve the BOTTOM margin here — this used to reuse marginTopMm,
          so the configured bottom margin never had any effect. */}
      <div style={{ minHeight: `${marginBottomMm}mm` }}>
        {showFooter ? <PrintFooter footerUrl={footerUrl} lab={lab} /> : null}
      </div>
    </>
  );

  return (
    <div className="a4-sheet relative shadow-card print-sheet print-fit" style={{ padding: 0 }}>
      {watermark && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rotate-[-30deg] text-[80px] font-bold uppercase tracking-widest text-[#0E1B14] opacity-[0.04]">{watermark}</span>
        </div>
      )}

      {/*
        A <table> is used so the browser repeats the letterhead header (thead) and
        footer (tfoot) on every printed page. When the digital band is toggled off,
        an empty spacer of the same reserved height keeps the blank margin on each
        page so content never overprints a pre-printed physical letterpad.
      */}
      <table className="w-full border-collapse">
        <thead className="table-header-group">
          <tr>
            <td style={{ padding: 0 }}>
              {/* minHeight, not height: the configured margin is a floor. With the
                  header on, a taller letterhead still wins; with it off, this is
                  the blank reserve for a pre-printed pad. Repeated on every page
                  because a thead is a table-header-group. */}
              <div style={{ minHeight: `${marginTopMm}mm` }}>
                {showHeader ? <PrintHeader headerUrl={headerUrl} lab={lab} /> : null}
              </div>
              <div style={{ padding: `0 ${marginXMm}mm` }}>
                <ReportPageTop layout={layout} />
              </div>
            </td>
          </tr>
        </thead>
        {/*
          The tfoot is only a spacer: an invisible copy of the bottom band, so
          every page keeps room for it. The visible band is the copy below the
          table, pinned to the bottom edge — of the sheet on screen, and of
          every page in print (position: fixed repeats on each printed page).
          A tfoot on its own sits right under the last row, so a report that
          ended mid-page printed its footer mid-page too.
        */}
        <tfoot className="table-footer-group">
          <tr>
            <td style={{ padding: 0 }}>
              <div className="invisible" aria-hidden>
                {bottomBand}
              </div>
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td style={{ padding: `3mm ${marginXMm}mm` }}>
              <ReportBody cal={cal} patient={patient} visit={visit} entries={entries} images={images} packageNotes={packageNotes} signatories={signatories} layout={layout} idBarcodeUrl={idBarcodeUrl} qrDataUrl={qrDataUrl} publicUrl={publicUrl} pendingNote={pendingNote} />
            </td>
          </tr>
          {images.map((img, i) => (
            <tr key={img.id} style={{ breakBefore: i === 0 ? "page" : undefined, breakInside: "avoid" }}>
              <td style={{ padding: `3mm ${marginXMm}mm` }}>
                <ReportImageBlock image={img} patient={patient} visit={visit} />
                {i === images.length - 1 && <PrintedOn cal={cal} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="absolute inset-x-0 bottom-0 print:fixed">{bottomBand}</div>
    </div>
  );
}

export type ReportBodyProps = Pick<ReportSheetProps, "cal" | "patient" | "visit" | "entries" | "images" | "packageNotes" | "signatories" | "layout" | "idBarcodeUrl" | "qrDataUrl" | "publicUrl" | "pendingNote">;

/**
 * The printable content of a report (everything between the letterhead header
 * and footer). Shared by the table-based ReportSheet and the paged.js print
 * view so both render identical content.
 */
export function ReportBody({ cal, patient, visit, entries, images = [], packageNotes = [], signatories = [], layout = DEFAULT_LAYOUT, idBarcodeUrl, qrDataUrl, publicUrl, pendingNote }: ReportBodyProps) {
  // Group entries by department for clean sectioning.
  const byDept = new Map<string, ReportEntry[]>();
  for (const e of entries) {
    const key = e.department ?? "Investigations";
    const arr = byDept.get(key) ?? [];
    arr.push(e);
    byDept.set(key, arr);
  }

  // A profile's tests can sit in several departments; its note prints once,
  // after the last of them.
  const lastDeptOfGroup = new Map(entries.filter((e) => e.groupName).map((e) => [e.groupName!, e.department ?? "Investigations"]));

  // Report date is taken from the (first) approved entry. Signatures no longer
  // depend on the approver — they come from the admin-managed signatory list.
  const reportMeta = entries[0]?.entry;
  const interpretations = entries.filter((e) => e.entry.interpretation).map((e) => ({ test: e.entry.testName, text: e.entry.interpretation! }));

  return (
    <>
      {/*
        Title row. The patient-ID barcode sits at the top-right; an equal-width
        spacer on the left keeps "Laboratory Report" optically centred whether or
        not a barcode was generated.
      */}
      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="w-[45mm] shrink-0" aria-hidden />
        <h2 className="inline-block rounded bg-brand-50 px-4 py-0.5 text-[13px] font-bold uppercase tracking-wider text-brand-700">Laboratory Report</h2>
        <div className="w-[45mm] shrink-0">
          {idBarcodeUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={idBarcodeUrl} alt={patient.code} className="ml-auto block h-[13mm] w-full object-contain object-right" />
          )}
        </div>
      </div>

      {/* Patient + meta */}
      <div className="mt-3 grid grid-cols-2 gap-3 border-y border-[#0E1B14]/12 py-2 text-[15px]">
        <div className="space-y-0.5">
          <Line label="Patient" value={patient.fullName} bold />
          <Line label="Patient ID" value={patient.code} />
          <Line label="Age / Sex" value={`${ageLabel(patient.ageValue, patient.ageUnit)} / ${genderLabel(patient.gender)}`} />
          <Line label="Address" value={patient.address ?? "—"} />
        </div>
        <div className="space-y-0.5 text-right">
          <Line label="Visit No" value={visit.code} align="right" bold />
          <Line label="Referred by" value={visit.referredBy ?? patient.referredBy ?? "—"} align="right" />
          {!!visit.collectedOn?.length && (
            <Line label="Sample Collected" value={visit.collectedOn.map((d) => fmtPrintDateTime(d, cal)).join(" to ")} align="right" />
          )}
          <Line label="Report date" value={fmtPrintDateTime(reportMeta?.approvedAt ?? visit.visitDate, cal)} align="right" />
        </div>
      </div>

      {/*
        Results by department — ONE table per department, so the column header is
        printed once instead of once per test. A single-value test (Dengue IgG →
        "Negative") is then just one row: repeating its name as both a heading and
        the row label wasted three lines each. Multi-parameter tests (Stool R/E)
        still get a name row above their parameters.
      */}
      {[...byDept.entries()].map(([dept, list]) => {
        // Unit / Reference Range are dropped for the whole section when this
        // department's tests never carry them. `some`, not `every`: a column
        // only disappears when nothing in the section wants it, so a mixed
        // section still prints every value it holds — on a medical document,
        // hiding a populated column is the worse failure.
        const showUnit = list.some((e) => e.showUnit !== false);
        const showRef = list.some((e) => e.showRefRange !== false);
        const cols = 2 + (showUnit ? 1 : 0) + (showRef ? 1 : 0);
        // Short ranges get a column just wide enough for them, so it ends at the
        // right edge of the page instead of leaving a blank strip there.
        const fitRef = list.every((e) => e.kind || e.values.every((v) => longestLine(v.refText) <= FIT_REF_CHARS));
        const notes = [
          ...list.map((e) => ({ key: e.entry.id, name: e.entry.testName, text: e.note?.trim() })),
          ...profileSections(list)
            .filter((s) => s.groupName && lastDeptOfGroup.get(s.items[0].groupName!) === dept)
            .map((s) => ({ key: s.key, name: s.groupName!, text: s.items[0].groupNote?.trim() })),
        ].filter((n) => n.text);
        const w = columnWidths(showUnit, showRef, list.some((e) => e.values.some((v) => isRangeTable(v.refText))), fitRef);
        return (
        // Departments FLOW: a section starts right after the previous one and
        // splits across the page boundary when it has to. It used to carry
        // break-inside-avoid, which pushed a whole department to the next page
        // whenever it did not fit in the space left — leaving a band of blank
        // paper mid-report. Only the heading is protected now (below), so it
        // can never be stranded as the last thing on a page.
        <div key={dept} className="mt-3">
          <p className="mb-1 break-after-avoid bg-[#F1F5F2] px-2 py-1 text-[14px] font-extrabold uppercase tracking-wide text-brand-700">{dept}</p>
          <table className="w-full border-collapse text-[12px]">
            <thead className={list.every((e) => e.kind) ? "hidden" : undefined}>
              <tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]">
                <th className="py-1" style={{ width: w.name }}>Investigation</th>
                <th className="py-1" style={{ width: w.result }}>Result</th>
                {showUnit && <th className="py-1" style={{ width: w.unit }}>Unit</th>}
                {showRef && <th className="whitespace-nowrap py-1" style={{ width: w.ref }}>Reference Range</th>}
              </tr>
            </thead>
            <tbody>
              {profileSections(list).map((sec) => (
                <Fragment key={sec.key}>
                  {/* Profile/panel heading — the tests below belong to it. */}
                  {sec.groupName && (
                    <tr className="break-inside-avoid break-after-avoid">
                      <td colSpan={cols} className="pt-1.5 text-[14.5px] font-bold text-brand-700">{sec.groupName}</td>
                    </tr>
                  )}
                  {sec.items.map((e) => {
                    const inGroup = sec.groupName != null;
                    const only = e.values.length === 1 ? e.values[0] : null;
                    // Collapse to one line only when the single value is the test
                    // itself — a lone parameter under a different name still needs
                    // both names shown, so it keeps the grouped form.
                    const oneLiner =
                      only != null && only.label.trim().toLowerCase() === e.entry.testName.trim().toLowerCase();

                    if (e.kind) {
                      return (
                        <tr key={e.entry.id}>
                          <td colSpan={cols} className="pb-2 pt-1">
                            <SpecialBlock entry={e} />
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <Fragment key={e.entry.id}>
                        {oneLiner ? (
                          <ValueRow value={only!} label={e.entry.testName} method={e.method} indent={inGroup ? 1 : 0} showUnit={showUnit} showRef={showRef} fitRef={fitRef} />
                        ) : (
                          <>
                            <tr className="break-inside-avoid">
                              <td colSpan={cols} className={`pt-0.5 text-[12px] font-semibold underline${inGroup ? " pl-3" : ""}`}>
                                {e.entry.testName}
                              </td>
                            </tr>
                            {e.values.map((v) => (
                              <ValueRow key={v.id} value={v} label={v.label} indent={inGroup ? 2 : 1} showUnit={showUnit} showRef={showRef} fitRef={fitRef} />
                            ))}
                            {e.method && (
                              <tr>
                                <td colSpan={cols} className={`pb-1 text-[10.5px] italic text-[#647067]${inGroup ? " pl-3" : ""}`}>Method: {e.method}</td>
                              </tr>
                            )}
                          </>
                        )}
                      </Fragment>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>

          {/* "Report note / description" of the tests and profiles of THIS department —
              printed right after the department's tests (before the next department),
              not pooled at the end of the report. A blank-line gap separates
              notes when there is more than one. */}
          {notes.length > 0 && (
            <div className="mt-1.5 text-[10.5px] italic leading-snug text-[#647067]">
              {notes.map((n, idx) => (
                <p key={n.key} className={idx > 0 ? "mt-2" : ""}>
                  <span className="font-medium not-italic text-[#0E1B14]">{n.name}: </span>
                  {n.text}
                </p>
              ))}
            </div>
          )}
        </div>
        );
      })}

      {packageNotes.length > 0 && (
        <div className="mt-3 text-[10.5px] italic leading-snug text-[#647067]">
          {packageNotes.map((p, idx) => (
            <p key={p.id} className={idx > 0 ? "mt-2" : ""}>
              <span className="font-medium not-italic text-[#0E1B14]">{p.name}: </span>
              {p.note}
            </p>
          ))}
        </div>
      )}

      {/* Interpretation */}
      {interpretations.length > 0 && (
        <div className="mt-4 break-inside-avoid rounded border border-[#DFE2E2] bg-[#F8FAF8] p-2 text-[12px]">
          <p className="mb-1 font-semibold text-brand-700">Interpretation / Comments</p>
          {interpretations.map((i, idx) => (
            <p key={idx} className="mb-0.5"><span className="font-medium">{i.test}: </span>{i.text}</p>
          ))}
        </div>
      )}

      {/* Partial report — some tests on this visit are still in the lab. */}
      {pendingNote && (
        <div className="mt-4 break-inside-avoid rounded border border-amber-300 bg-amber-50 p-2 text-[11.5px] text-[#7a4b00]">
          <span className="font-semibold">Interim report · </span>
          {pendingNote}
        </div>
      )}

      {layout.signaturePlacement === "end" && <ReportSignatures signatories={signatories} textAfter={layout.textAfterSignature} className="mt-10" />}

      <p className="mt-3 text-center text-[10px] italic text-[#647067]">
        ** {images.length > 0 ? `End of results · ${images.length} image${images.length === 1 ? "" : "s"} on the next page` : "End of report"} ** · Flags: L Low · H High · LL/HH Critical. Please correlate clinically.
      </p>
      {/* On the last page: after the images when there are any. */}
      {images.length === 0 && <PrintedOn cal={cal} />}

      <ReportText text={layout.textEnd} className="mt-3 text-[11.5px] leading-snug" />

      {/* Verification QR */}
      {qrDataUrl && (
        <div className="mt-6 break-inside-avoid text-[11px]">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="Verify" className="size-16" />
            <div>
              <p className="font-semibold text-brand-700">Scan to verify</p>
              {publicUrl && <p className="break-all text-info">{publicUrl}</p>}
            </div>
          </div>
        </div>
      )}

    </>
  );
}

/**
 * One image, under a line saying whose it is: loose pages get separated, and
 * the letterhead carries no patient details.
 */
export function ReportImageBlock({ image, patient, visit }: { image: ReportImage } & Pick<ReportSheetProps, "patient" | "visit">) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 border-b border-[#0E1B14]/12 pb-1 text-[12px]">
        <p className="text-[14px] font-bold text-brand-700">{image.label}</p>
        <p className="text-right">
          <span className="font-semibold">{patient.fullName}</span> · {patient.code} · Visit {visit.code}
        </p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={`Image for ${image.label}`} className="mx-auto mt-3 block max-w-full object-contain" style={{ maxHeight: "var(--report-image-height, 150mm)" }} />
    </div>
  );
}

/** Text the admin wrote, with its line breaks. Nothing when there is none. */
function ReportText({ text, className }: { text?: string | null; className?: string }) {
  if (!text?.trim()) return null;
  return <div className={cn("whitespace-pre-line break-words", className)}>{text.trim()}</div>;
}

/*
 * Top and bottom of every page. They live in the letterhead table's thead and
 * tfoot (and the paged.js running header and footer), because those are what
 * the browser repeats on each printed page.
 */
export function ReportPageTop({ layout = DEFAULT_LAYOUT }: Pick<ReportSheetProps, "layout">) {
  return <ReportText text={layout.textTop} className="pt-1.5 text-center text-[11px] leading-snug" />;
}

export function ReportPageBottom({ layout = DEFAULT_LAYOUT, signatories = [] }: Pick<ReportSheetProps, "layout" | "signatories">) {
  return (
    <>
      {layout.signaturePlacement === "every_page" && <ReportSignatures signatories={signatories} textAfter={layout.textAfterSignature} className="mt-4" />}
      <ReportText text={layout.textBottom} className="py-1 text-center text-[10.5px] leading-snug" />
    </>
  );
}

/**
 * The signatures, with the admin's "after the signature" text under them.
 * Which blocks appear is decided by `pickReportSignatories`. Two are pushed to
 * opposite edges so they read as "performed by | approved by"; three or more
 * space out evenly, and wrap when several departments sign.
 */
function ReportSignatures({ signatories, textAfter, className }: { signatories: ReportSignatory[]; textAfter?: string | null; className?: string }) {
  if (signatories.length === 0) return null;
  return (
    <div className={cn("break-inside-avoid", className)}>
      <div className={cn("flex flex-wrap items-end gap-x-4 gap-y-2", signatories.length <= 2 ? "justify-between px-4" : "justify-around")}>
        {signatories.map((s) => (
          <div key={s.id} className="min-w-[42mm] max-w-[58mm] text-center text-[12px] leading-tight">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.url} alt="" className="mx-auto mb-1 h-12 object-contain" />
            <div className="border-t border-[#0E1B14] px-2 pt-1">
              <p className="font-semibold">{s.name}</p>
              {s.description && <p className="whitespace-pre-line text-[11px] text-[#475467]">{s.description}</p>}
              {s.registrationNo && <p className="text-[11px] text-[#475467]">{s.registrationNo}</p>}
            </div>
          </div>
        ))}
      </div>
      <ReportText text={textAfter} className="pt-1.5 text-[10.5px] leading-snug" />
    </div>
  );
}

/**
 * A department's entries split into profile sections: tests ordered as part of
 * a group (CBC, Lipid Profile…) sit together under the group's name; standalone
 * tests get a heading-less section of their own. Entries arrive already sorted
 * (see `report-order.ts`), so keying by group name preserves that order.
 */
function profileSections(list: ReportEntry[]) {
  type Section = { key: string; groupName: string | null; items: ReportEntry[] };
  const sections: Section[] = [];
  const byKey = new Map<string, Section>();
  for (const e of list) {
    const name = e.groupName?.trim() ? e.groupName.trim() : null;
    // Standalone tests never merge with each other — each keeps its own slot.
    const key = name ?? `solo:${e.entry.id}`;
    let sec = byKey.get(key);
    if (!sec) {
      sec = { key, groupName: name, items: [] };
      byKey.set(key, sec);
      sections.push(sec);
    }
    sec.items.push(e);
  }
  return sections;
}

/** Ranges up to this long print on one line. */
const FIT_REF_CHARS = 34;
const longestLine = (text: string | null) => Math.max(0, ...(text ?? "").split("\n").map((l) => l.replace(/\t/g, "   ").length));

/**
 * Column widths for a department's result table. Whatever a hidden Unit or
 * Reference Range column gives up is handed back to the columns that remain,
 * so a two-column section fills the page instead of huddling on the left.
 */
function columnWidths(showUnit: boolean, showRef: boolean, rangeTable: boolean, fitRef: boolean) {
  // 1% with unwrapped text = as wide as the longest range, and no wider.
  if (showRef && fitRef) return showUnit ? { name: "46%", result: "25%", unit: "28%", ref: "1%" } : { name: "58%", result: "41%", unit: "0", ref: "1%" };
  // A range printed as a table (gender, age, range) needs the room.
  if (showRef && rangeTable) return showUnit ? { name: "32%", result: "17%", unit: "13%", ref: "38%" } : { name: "38%", result: "21%", unit: "0", ref: "41%" };
  if (showUnit && showRef) return { name: "38%", result: "20%", unit: "14%", ref: "28%" };
  if (showRef) return { name: "44%", result: "22%", unit: "0", ref: "34%" };
  if (showUnit) return { name: "52%", result: "28%", unit: "20%", ref: "0" };
  return { name: "62%", result: "38%", unit: "0", ref: "0" };
}

/**
 * One result line: Investigation | Result | Unit | Reference Range.
 * Shared by the collapsed single-value form and the parameter rows of a
 * multi-parameter test, so both stay visually identical.
 * `indent` is the nesting level (0 = flush, 1 = under a test/profile, 2 = a
 * parameter of a test that itself sits under a profile).
 * `showUnit` / `showRef` mirror the section header — a row must never emit a
 * cell for a column its table does not have, or the whole table skews.
 */
function ValueRow({
  value: v,
  label,
  indent = 0,
  method,
  showUnit = true,
  showRef = true,
  fitRef = false,
}: {
  value: ReportValue;
  label: string;
  indent?: 0 | 1 | 2;
  method?: string | null;
  showUnit?: boolean;
  showRef?: boolean;
  fitRef?: boolean;
}) {
  const flag = v.flag as ResultFlag;
  const critical = flag === "critical_low" || flag === "critical_high";
  const abnormal = flag !== "normal";
  const pad = indent === 2 ? " pl-6" : indent === 1 ? " pl-3" : "";
  return (
    <tr className="break-inside-avoid border-b border-[#F0F2F0]">
      <td className={`py-0.5 align-top${pad}`}>
        {label}
        {method && (
          <span className="block text-[10.5px] italic text-[#647067]">Method: {method}</span>
        )}
      </td>
      <td
        // Every value is semibold; High/Low go extra-bold so they still stand
        // out when the report is printed in black and white. So do dropdown
        // results the lab ticked.
        className={`py-0.5 align-top tabular ${abnormal || v.bold ? "font-extrabold" : "font-semibold"}`}
        style={{ color: critical ? "#FF3131" : abnormal ? "#B45309" : "#0E1B14" }}
      >
        {v.valueText ?? "—"} {abnormal && <span className="text-[10px]">{flagSymbol(flag)}</span>}
      </td>
      {showUnit && <td className="py-0.5 align-top text-[#475467]">{v.unit ?? ""}</td>}
      {showRef && <td className={cn("py-0.5 align-top text-[#475467]", fitRef && "whitespace-nowrap")}><RangeText text={v.refText} className={isRangeTable(v.refText) ? "text-[11px]" : fitRef ? "whitespace-pre" : undefined} /></td>}
    </tr>
  );
}

function Line({ label, value, bold, align }: { label: string; value?: string | null; bold?: boolean; align?: "right" }) {
  return (
    <p className={align === "right" ? "text-right" : ""}>
      <span className="text-[#647067]">{label}: </span>
      <span className={bold ? "font-semibold" : ""}>{value || "—"}</span>
    </p>
  );
}

/** Culture & sensitivity, or a histopathology report, printed as one block. */
function SpecialBlock({ entry: e }: { entry: ReportEntry }) {
  if (e.kind === "culture") {
    const { fields, sensitivity } = splitCultureRows(e.values);
    const zones = sensitivity.some((v) => v.unit);
    const cell = "border border-[#0E1B14]/25 px-2 py-0.5";
    return (
      <div>
        <p className="text-[12px] font-semibold underline">{e.entry.testName}</p>
        <table className="mt-0.5 w-full border-collapse text-[12px]">
          <tbody>
            {fields.map((v) => (
              <tr key={v.id}>
                <td className="w-[38%] py-0.5 pl-3 text-[#3d4a42]">{v.label}</td>
                <td className={`py-0.5 ${v.label === "Organism isolated" ? "font-bold italic" : v.flag === "abnormal" ? "font-semibold" : ""}`}>{v.valueText ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sensitivity.length > 0 && (
          <>
            <p className="mt-1.5 break-after-avoid pl-3 text-[12px] font-semibold">Antibiotic sensitivity{zones && " (Kirby-Bauer disc diffusion)"}</p>
            <table className="ml-3 mt-0.5 w-[calc(100%-0.75rem)] border-collapse text-[12px]">
              <thead>
                <tr className="text-left text-[#647067]">
                  <th className={`${cell} w-[12%]`}>S. No.</th>
                  <th className={cell}>Antibiotic</th>
                  {/* Only when the lab measured zones. */}
                  {zones && <th className={`${cell} w-[16%]`}>Zone (mm)</th>}
                  <th className={`${cell} w-[24%]`}>Sensitivity</th>
                </tr>
              </thead>
              <tbody>
                {sensitivity.map((v, i) => (
                  <tr key={v.id} className="break-inside-avoid">
                    <td className={cell}>{i + 1}</td>
                    <td className={cell}>{v.label}</td>
                    {zones && <td className={cell}>{v.unit ?? "—"}</td>}
                    <td className={cn(cell, v.valueText === "Resistant" && "font-bold")}>{v.valueText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {zones && <p className="mt-0.5 pl-3 text-[10px] italic text-[#647067]">Interpreted per CLSI breakpoints.</p>}
          </>
        )}
        {e.method && <p className="pl-3 text-[10.5px] italic text-[#647067]">Method: {e.method}</p>}
      </div>
    );
  }
  return (
    <div>
      <p className="text-[12px] font-semibold underline">{e.entry.testName}</p>
      {e.values.map((v) => (
        <div key={v.id} className="mt-1 break-inside-avoid pl-3 text-[12px]">
          <p className="text-[11px] font-bold uppercase tracking-wide text-brand-700">{v.label}</p>
          <p className={`whitespace-pre-line leading-snug ${v.label === "Diagnosis" ? "font-bold" : ""}`}>{v.valueText ?? "—"}</p>
        </div>
      ))}
    </div>
  );
}
