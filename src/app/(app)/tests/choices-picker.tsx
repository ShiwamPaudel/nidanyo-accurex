"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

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

  function add(name: string) {
    const clean = name.trim();
    if (!clean) return;
    // "reactive" typed by hand is the listed "Reactive".
    const listed = options.find((o) => o === clean) ?? options.find((o) => same(o, clean)) ?? clean;
    if (!picked.some((p) => same(p, listed))) onChange([...picked, listed]);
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
