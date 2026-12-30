"use client";

import { Fragment, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Send, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RangeText } from "@/components/range-text";
import { cn } from "@/lib/utils";
import { isOtherOption } from "@/lib/result-choices";
import { computeFlag, flagSymbol, type ResultFlag } from "@/lib/result-flags";
import { saveResults, type ResultEntryInput } from "@/lib/actions/result-actions";
import { cultureToValues, histoToValues, type CultureData, type CultureLists, type HistoData } from "@/lib/special-results";
import { CultureEditor, HistoEditor, type HistoTemplate } from "./special-editors";

export interface RowDef {
  parameterId: string | null;
  label: string;
  unit: string | null;
  refText: string;
  refLow: number | null;
  refHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  resultType: "numeric" | "text" | "select" | "pos_neg";
  options: string[] | null;
  value: string;
  /** The patient's last approved value of this test or parameter, e.g. "120 H · 3 Mangsir 2083". */
  previous?: string | null;
}
export interface EntryDef {
  entryId: string;
  testName: string;
  /** Department this test belongs to; entries are shown grouped under it. */
  department: string | null;
  status: string;
  locked: boolean;
  correctionNote: string | null;
  technicianRemarks: string;
  rows: RowDef[];
  /** Holds only the default results nobody has looked at yet. */
  untouchedDefault?: boolean;
  /** Microbiology culture / histopathology: a structured editor instead of rows. */
  special?: { kind: "culture"; culture: CultureData } | { kind: "histopathology"; histo: HistoData; caseNo: string | null };
}

// Result-entry status → dot colour + hover label. Replaces the old text chip:
// the workflow state is now a small coloured dot beside the test name (grey =
// draft, amber = pending/awaiting approval, red = correction, green = approved).
const STATUS_DOT: Record<string, { color: string; label: string }> = {
  pending: { color: "bg-amber-500", label: "Pending result" },
  draft: { color: "bg-gray-400", label: "Draft" },
  submitted: { color: "bg-amber-500", label: "Awaiting approval" },
  correction_required: { color: "bg-red-500", label: "Correction required" },
  approved: { color: "bg-green-500", label: "Approved" },
  dispatched: { color: "bg-brand-600", label: "Dispatched" },
};

function StatusDot({ status }: { status: string }) {
  const s = STATUS_DOT[status] ?? { color: "bg-gray-400", label: status.replace(/_/g, " ") };
  return <span title={s.label} aria-label={s.label} className={cn("inline-block size-2 shrink-0 rounded-full", s.color)} />;
}

export function ResultEntryForm({ visitId, initialEntries, histoTemplates = [], cultureLists }: { visitId: string; initialEntries: EntryDef[]; histoTemplates?: HistoTemplate[]; cultureLists?: CultureLists }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [entries, setEntries] = useState<EntryDef[]>(initialEntries);
  // Tests to ask about before submitting, because only their defaults are filled in.
  const [asking, setAsking] = useState<EntryDef[] | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  // Pressing Enter in a result field jumps to the next field, just like Tab —
  // technicians type a value and hit Enter to move down the list without
  // reaching for the mouse. Only fires from text inputs so it never hijacks a
  // dropdown's own Enter (select an option). The next field's text is selected
  // so an existing value can be typed straight over.
  function handleEnterAdvance(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Enter") return;
    const target = e.target as HTMLElement;
    if (target.tagName !== "INPUT") return;
    e.preventDefault();
    const root = formRef.current;
    if (!root) return;
    const fields = Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input:not([disabled]), select:not([disabled])"));
    const next = fields[fields.indexOf(target as HTMLInputElement) + 1];
    if (next) {
      next.focus();
      if (next instanceof HTMLInputElement) next.select();
    }
  }

  function setValue(ei: number, ri: number, value: string) {
    setEntries((prev) => {
      const next = structuredClone(prev);
      next[ei].rows[ri].value = value;
      next[ei].untouchedDefault = false;
      return next;
    });
  }
  function payload(withDefaults: boolean): { visitId: string; entries: ResultEntryInput[] } {
    return {
      visitId,
      entries: entries
        .filter((e) => !e.locked && (withDefaults || !e.untouchedDefault))
        // technicianRemarks is no longer entered by technicians (the input was
        // removed). Any value already stored is passed straight back through so a
        // re-save never wipes an existing remark; no new one can be added.
        .map((e) => ({
          entryId: e.entryId,
          technicianRemarks: e.technicianRemarks || null,
          values: e.special
            ? e.special.kind === "culture" ? cultureToValues(e.special.culture) : histoToValues(e.special.histo)
            : e.rows.map((r) => ({ parameterId: r.parameterId, label: r.label, value: r.value })),
        })),
    };
  }

  /**
   * A test showing only its default is not a result yet: a draft leaves it out,
   * and a submit with other tests on the visit asks first, so a "Negative"
   * nobody read is never sent along with them.
   */
  function save(mode: "draft" | "submit", defaults?: "send" | "leave") {
    const unread = entries.filter((e) => !e.locked && e.untouchedDefault);
    const alone = entries.filter((e) => !e.locked).length === 1;
    if (mode === "submit" && !defaults && unread.length > 0 && !alone) return setAsking(unread);
    setAsking(null);
    const withDefaults = mode === "submit" && defaults !== "leave";
    if (mode === "submit") {
      // Only the tests that have a value are submitted; the rest stay draft. So
      // we just need at least one test filled in overall — not every test.
      const anyFilled = entries.some(
        (e) =>
          !e.locked &&
          (withDefaults || !e.untouchedDefault) &&
          (e.special
            ? e.special.kind === "culture" ? !!e.special.culture.result : !!e.special.histo.diagnosis.trim()
            : e.rows.some((r) => r.value.trim())),
      );
      if (!anyFilled) return toast.error("Enter values for at least one test before submitting.");
    }
    start(async () => {
      const res = await saveResults({ ...payload(withDefaults), mode });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        // A full submit returns to the queue; a partial submit (some tests left
        // as draft) keeps you on the visit to finish the remaining tests.
        if (mode === "submit" && res.data.drafted === 0 && (withDefaults || unread.length === 0)) router.push("/results");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  // Group for display only — each entry keeps its index into `entries`, because
  // setValue addresses rows by position. Reordering the state array here would
  // write values into the wrong test.
  function setSpecial(ei: number, patch: CultureData | HistoData) {
    setEntries((prev) => {
      const next = structuredClone(prev);
      const sp = next[ei].special;
      if (sp?.kind === "culture") sp.culture = patch as CultureData;
      else if (sp?.kind === "histopathology") sp.histo = patch as HistoData;
      return next;
    });
  }

  const byDept: { dept: string; items: { entry: EntryDef; ei: number }[] }[] = [];
  entries.forEach((entry, ei) => {
    const dept = entry.department ?? "Other";
    const last = byDept[byDept.length - 1];
    // The server already sorts entries by department, so equal neighbours group.
    if (last && last.dept === dept) last.items.push({ entry, ei });
    else byDept.push({ dept, items: [{ entry, ei }] });
  });

  return (
    <div ref={formRef} className="space-y-4" onKeyDown={handleEnterAdvance}>
      {byDept.map(({ dept, items }) => (
        <div key={dept} className="space-y-2">
          <p className="rounded bg-muted px-2 py-1 text-[13px] font-extrabold uppercase tracking-wide text-brand-700">{dept}</p>
          {items.filter(({ entry }) => entry.special).map(({ entry, ei }) => (
            <Card key={entry.entryId}>
              <CardContent className="space-y-3 p-5">
                <p className="inline-flex items-center gap-2 font-semibold"><StatusDot status={entry.status} />{entry.testName}</p>
                {entry.correctionNote && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span><span className="font-medium">Correction requested:</span> {entry.correctionNote}</span>
                  </div>
                )}
                {entry.special?.kind === "culture" && <CultureEditor value={entry.special.culture} onChange={(v) => setSpecial(ei, v)} disabled={entry.locked} lists={cultureLists} />}
                {entry.special?.kind === "histopathology" && <HistoEditor value={entry.special.histo} onChange={(v) => setSpecial(ei, v)} disabled={entry.locked} templates={histoTemplates} caseNo={entry.special.caseNo} />}
              </CardContent>
            </Card>
          ))}
          {/* One table per department — the column headings are printed once at
              the top of the department, not repeated for every test. */}
          {items.some(({ entry }) => !entry.special) && (
          <Card>
            <CardContent className="overflow-x-auto p-5 max-sm:px-4 max-sm:py-2">
              <table className="result-rows w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 font-semibold">Parameter</th>
                    <th className="py-2 font-semibold">Result</th>
                    <th className="py-2 font-semibold">Unit</th>
                    <th className="py-2 font-semibold">Reference</th>
                    <th className="py-2 font-semibold">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {items.filter(({ entry }) => !entry.special).map(({ entry, ei }) => {
                    // A "one-liner" test (single value named after the test itself)
                    // is one row: the status dot + name sit beside its result box.
                    // A multi-parameter test gets a name row (dot + name) above its
                    // indented parameter rows.
                    const oneLiner =
                      entry.rows.length === 1 &&
                      entry.rows[0].label.trim().toLowerCase() === entry.testName.trim().toLowerCase();
                    return (
                      <Fragment key={entry.entryId}>
                        {!oneLiner && (
                          <tr className="border-b border-border/60">
                            <td colSpan={5} className="pt-3 pb-1">
                              <span className="inline-flex items-center gap-2 font-semibold">
                                <StatusDot status={entry.status} />
                                {entry.testName}
                              </span>
                            </td>
                          </tr>
                        )}
                        {entry.correctionNote && (
                          <tr>
                            <td colSpan={5} className="pb-2 pt-1">
                              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                                <span><span className="font-medium">Correction requested:</span> {entry.correctionNote}</span>
                              </div>
                            </td>
                          </tr>
                        )}
                        {entry.rows.map((row, ri) => (
                          <ParamRow
                            key={ri}
                            row={row}
                            disabled={entry.locked}
                            onChange={(v) => setValue(ei, ri, v)}
                            indent={!oneLiner}
                            label={
                              oneLiner ? (
                                <span className="inline-flex items-center gap-2">
                                  <StatusDot status={entry.status} />
                                  {row.label}
                                </span>
                              ) : (
                                row.label
                              )
                            }
                          />
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
          )}
        </div>
      ))}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] lg:bottom-4 z-10 flex items-center justify-end gap-2 rounded-xl border border-border bg-card p-3 shadow-lift max-sm:[&>button]:flex-1 max-sm:[&>button]:px-2">
        <Button variant="outline" onClick={() => save("draft")} loading={pending}>
          <Save className="size-4" /> Save draft
        </Button>
        <Button onClick={() => save("submit")} loading={pending}>
          <Send className="size-4" /> Submit for approval
        </Button>
      </div>
      {asking && (
        <Modal
          open
          onClose={() => setAsking(null)}
          size="sm"
          title="Send the default results too?"
          footer={
            <>
              <Button variant="outline" onClick={() => save("submit", "leave")}>Leave them out</Button>
              <Button onClick={() => save("submit", "send")}>Send all</Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">Nothing was changed in these tests:</p>
          <ul className="mt-2 space-y-1 text-sm">
            {asking.map((e) => (
              <li key={e.entryId}>
                <span className="font-medium">{e.testName}</span>: {e.rows.filter((r) => r.value).map((r) => (e.rows.length > 1 ? `${r.label} ${r.value}` : r.value)).join(", ")}
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

/** One editable result row: Parameter | Result input | Unit | Reference | Flag. */
function ParamRow({
  row,
  disabled,
  onChange,
  label,
  indent,
}: {
  row: RowDef;
  disabled: boolean;
  onChange: (value: string) => void;
  label: React.ReactNode;
  indent?: boolean;
}) {
  const num = row.value.trim() === "" ? null : Number(row.value);
  const flag: ResultFlag =
    num != null && !Number.isNaN(num)
      ? computeFlag(num, { refLow: row.refLow, refHigh: row.refHigh, criticalLow: row.criticalLow, criticalHigh: row.criticalHigh })
      : "normal";
  const critical = flag === "critical_low" || flag === "critical_high";
  return (
    <tr className="border-b border-border/60">
      <td className={cn("py-2 pr-3", indent ? "pl-6 text-muted-foreground" : "font-medium")}>{label}</td>
      <td className="py-2 pr-3">
        {row.options ? (
          <ChoiceInput label={row.label} options={row.options} value={row.value} onChange={onChange} disabled={disabled} />
        ) : (
          <Input
            value={row.value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            inputMode={row.resultType === "numeric" ? "decimal" : "text"}
            className={cn(
              "h-9 w-36",
              // Out-of-range values make the box itself glow (kept while focused), matching the flag badge tone.
              critical &&
                "border-destructive bg-red-50 text-destructive font-semibold ring-2 ring-destructive/40 shadow-[0_0_12px_rgba(255,51,51,0.55)] focus-visible:border-destructive focus-visible:ring-destructive/50",
              flag !== "normal" && !critical &&
                "border-amber-500 bg-amber-50 text-amber-900 font-semibold ring-2 ring-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.55)] focus-visible:border-amber-500 focus-visible:ring-amber-400/60",
            )}
            placeholder="Enter"
          />
        )}
        {row.previous && <p className="mt-0.5 text-xs text-muted-foreground" title="Last approved result for this patient">Before: {row.previous}</p>}
      </td>
      <td className={cn("py-2 pr-3 text-muted-foreground", !row.unit && "max-sm:invisible")}>{row.unit ?? "—"}</td>
      <td className={cn("py-2 pr-3 text-muted-foreground", (!row.refText || row.refText === "—") && "max-sm:hidden")}><RangeText text={row.refText} /></td>
      <td className="py-2">
        {flag !== "normal" && (
          <Badge tone={critical ? "danger" : "warning"}>
            {critical && <AlertTriangle className="size-3" />} {flagSymbol(flag)}
          </Badge>
        )}
      </td>
    </tr>
  );
}

/** A dropdown result. Choosing "Others" opens a box beside it to type the result in. */
function ChoiceInput({ label, options, value, onChange, disabled }: { label: string; options: string[]; value: string; onChange: (value: string) => void; disabled: boolean }) {
  const [picked, setPicked] = useState(false); // "Others" chosen here
  const other = options.find(isOtherOption);
  const unlisted = value !== "" && (!options.includes(value) || isOtherOption(value));
  // A result that is not in the list was typed under "Others".
  const typing = !!other && (picked || unlisted);
  return (
    <div className="flex items-center gap-2 max-sm:!h-auto max-sm:flex-col">
      <Select
        aria-label={label}
        value={typing ? other : value}
        onChange={(e) => {
          const isOther = isOtherOption(e.target.value);
          setPicked(isOther);
          onChange(isOther ? "" : e.target.value);
        }}
        disabled={disabled}
        className="h-9 w-36 shrink-0 max-sm:h-11 max-sm:w-full"
      >
        <option value="">—</option>
        {/* A saved result stays visible after its choice was renamed or taken off the test. */}
        {(unlisted && !other ? [value, ...options] : options).map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
      {typing && <Input autoFocus={picked} aria-label={`${label}, other`} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder="Type the result" className="h-9 w-44 max-sm:w-full" />}
    </div>
  );
}
