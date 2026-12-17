"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui/input";

const NEW = "\u0000new";

/**
 * Pick a unit or method from the lab's list (Settings → Units & Methods).
 * "Add new" turns it into a box to type in; the name joins the list when the
 * test is saved.
 */
export function NameSelect({ noun, options, value, onChange, className }: { noun: "unit" | "method"; options: string[]; value: string | null | undefined; onChange: (v: string | null) => void; className?: string }) {
  const [typing, setTyping] = useState(false);
  if (typing) {
    return (
      <Input
        autoFocus
        aria-label={`New ${noun}`}
        className={className}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={() => !value?.trim() && setTyping(false)}
        placeholder={`New ${noun}`}
      />
    );
  }
  // A test can still hold a name that is no longer in the list.
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <Select
      aria-label={noun === "unit" ? "Unit" : "Method"}
      className={className}
      value={value ?? ""}
      onChange={(e) => {
        if (e.target.value === NEW) {
          setTyping(true);
          onChange(null);
        } else onChange(e.target.value || null);
      }}
    >
      <option value="">—</option>
      {all.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value={NEW}>+ Add new…</option>
    </Select>
  );
}
