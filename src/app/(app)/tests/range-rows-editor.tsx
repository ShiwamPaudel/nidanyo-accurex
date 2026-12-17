"use client";

import { Plus, Trash2 } from "lucide-react";
import { RangeText } from "@/components/range-text";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { RANGE_GROUPS, isMatchedGroup, rowsFromText, tableText, type RangeRow } from "@/lib/ref-ranges";

const OTHER = "other";

/** Reference ranges by gender and age, one row each. A single button until the first row is added. */
export function RangeRowsEditor({
  rows,
  showTable,
  text,
  onChange,
}: {
  rows: RangeRow[];
  showTable: boolean;
  /** The range typed as text, read into rows when it lists males and females. */
  text: string | null | undefined;
  onChange: (rows: RangeRow[], showTable: boolean) => void;
}) {
  const update = (i: number, patch: Partial<RangeRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)), showTable);

  if (rows.length === 0) {
    const start = () => onChange(rowsFromText(text) ?? [{ group: "Male", age: "", range: "" }, { group: "Female", age: "", range: "" }], showTable);
    return <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={start}><Plus className="size-4" /> Range by gender / age</Button>;
  }

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-border bg-card p-3">
      <p className="text-xs font-semibold uppercase text-muted-foreground">Range by gender / age</p>
      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_2rem] items-center gap-2 max-sm:grid-cols-[5.5rem_3.25rem_minmax(0,1fr)_1.75rem] max-sm:gap-1.5">
        {["Gender", "Age", "Ref. range", ""].map((h, i) => <span key={i} className="text-xs font-medium text-muted-foreground">{h}</span>)}
        {rows.map((r, i) => {
          const own = !isMatchedGroup(r.group);
          return (
            <div key={i} className="contents">
              <div className="flex min-w-0 gap-1.5 max-sm:flex-col">
                <Select aria-label="Gender" className="h-9 max-sm:pl-2 max-sm:pr-6" value={own ? OTHER : r.group} onChange={(e) => update(i, { group: e.target.value === OTHER ? "" : e.target.value })}>
                  {RANGE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                  <option value={OTHER}>Other…</option>
                </Select>
                {own && <Input aria-label="Group name" className="h-9 max-sm:px-2" value={r.group} onChange={(e) => update(i, { group: e.target.value })} placeholder="e.g. Luteal" />}
              </div>
              <Input aria-label="Age" className="h-9 max-sm:px-2" value={r.age} onChange={(e) => update(i, { age: e.target.value })} placeholder="Any" />
              <Input aria-label="Reference range" className="h-9 max-sm:px-2" value={r.range} onChange={(e) => update(i, { range: e.target.value })} placeholder="23-67" />
              <Button type="button" variant="ghost" size="icon-sm" className="text-destructive" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i), showTable)}><Trash2 className="size-4" /></Button>
            </div>
          );
        })}
      </div>
      <Button type="button" size="sm" variant="subtle" onClick={() => onChange([...rows, { group: "Male", age: "", range: "" }], showTable)}><Plus className="size-4" /> Add row</Button>
      <p className="text-xs text-muted-foreground">
        Age: &lt;20, 20-50, &gt;50 or &lt;6 months. Range: 23-67, &lt;5 or &gt;40. High and Low follow the patient&apos;s own row. &quot;Other&quot; rows are printed, not checked.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 rounded border-border accent-brand-700" checked={showTable} onChange={(e) => onChange(rows, e.target.checked)} />
        Print the whole table on the report
      </label>
      {showTable && <div className="rounded-lg border border-dashed border-border p-3 text-sm"><RangeText text={tableText(rows)} /></div>}
    </div>
  );
}
