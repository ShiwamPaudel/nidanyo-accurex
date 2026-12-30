"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { choicesOf, isOtherOption, keptBold, keptDefault, splitResultNames } from "@/lib/result-choices";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

const NEW = "\u0000new";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The results a dropdown test offers, picked from the lab's list (Settings →
 * Result Master) in the order they should appear. A new one typed here joins
 * the list when the test is saved.
 */
export function ChoicesPicker({ options, value, onChange }: { options: string[]; value: string[] | null | undefined; onChange: (v: string[] | null) => void }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const picked = value ?? [];
  const left = options.filter((o) => !picked.includes(o));

  /** "Positive, Negative" adds both. */
  function add(typed: string) {
    const next = [...picked];
    for (const name of splitResultNames(typed)) {
      // "reactive" typed by hand is the listed "Reactive".
      const listed = options.find((o) => o === name) ?? options.find((o) => same(o, name)) ?? name;
      if (!next.some((p) => same(p, listed))) next.push(listed);
    }
    if (next.length > picked.length) onChange(next);
  }
  function addTyped() {
    add(text);
    setText("");
    setTyping(false);
  }

  return (
    <div className="space-y-2">
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <li key={p} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card py-1 pl-2.5 pr-1 text-sm">
              {p}
              <button type="button" onClick={() => onChange(picked.length > 1 ? picked.filter((x) => x !== p) : null)} aria-label={`Remove ${p}`} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      {typing ? (
        <div className="flex gap-2">
          <Input
            autoFocus
            aria-label="New result"
            className="h-9"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addTyped();
            }}
            // Leaving the box keeps what was typed, so Save never loses it.
            onBlur={addTyped}
            placeholder="New result"
            maxLength={120}
          />
          <Button type="button" size="sm" variant="outline" className="h-9" onClick={addTyped}><Plus className="size-4" /> Add</Button>
        </div>
      ) : (
        <Select aria-label="Add a result" className="h-9" value="" onChange={(e) => (e.target.value === NEW ? setTyping(true) : add(e.target.value))}>
          <option value="">Add a result…</option>
          {left.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={NEW}>+ Add new…</option>
        </Select>
      )}
    </div>
  );
}

interface ChoiceFields {
  resultType: string;
  selectOptions?: string[] | null;
  defaultValue?: string | null;
  boldOptions?: string[] | null;
}

/** For a dropdown: the result a new entry starts with, and which ones print bold. */
export function ChoiceSettings({ value, onChange }: { value: ChoiceFields; onChange: (patch: Pick<ChoiceFields, "defaultValue" | "boldOptions">) => void }) {
  const choices = choicesOf(value.resultType, value.selectOptions);
  if (!choices?.length) return null;
  const bold = keptBold(value) ?? [];
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
      <Field label="Default result" className="w-44">
        <Select aria-label="Default result" className="h-9" value={keptDefault(value) ?? ""} onChange={(e) => onChange({ defaultValue: e.target.value || null })}>
          <option value="">None</option>
          {choices.filter((o) => !isOtherOption(o)).map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      </Field>
      <Field label="Bold on the report" className="min-w-0 flex-1">
        <div className="flex flex-wrap gap-1.5">
          {choices.map((o) => {
            const on = bold.includes(o);
            return (
              <label key={o} className={cn("inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-sm", on ? "border-brand-600 bg-brand-50 font-bold" : "border-border bg-card")}>
                <input type="checkbox" checked={on} onChange={() => onChange({ boldOptions: on ? bold.filter((x) => x !== o) : [...bold, o] })} />
                {o}
              </label>
            );
          })}
        </div>
      </Field>
    </div>
  );
}
