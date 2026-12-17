"use client";

import { useState } from "react";
import { Input } from "./input";

/** Pick several from a list, with a search box. Keeps the order they were ticked in. */
export function TickList({ options, value, onChange }: { options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const shown = options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const allOn = shown.length > 0 && shown.every((o) => value.includes(o.id));
  return (
    // On the result screen Enter moves between boxes; not from in here.
    <div className="space-y-2" onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}>
      <div className="flex items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search" className="h-9" />
        <button
          type="button"
          className="shrink-0 px-2 text-sm font-medium text-brand-700 hover:underline"
          onClick={() => onChange(allOn ? value.filter((v) => !shown.some((o) => o.id === v)) : [...value, ...shown.map((o) => o.id).filter((id) => !value.includes(id))])}
        >
          {allOn ? "Clear all" : "Select all"}
        </button>
      </div>
      <div className="grid gap-x-3 sm:grid-cols-2">
        {shown.map((o) => (
          <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
            <input
              type="checkbox"
              className="size-4 rounded border-border accent-brand-700"
              checked={value.includes(o.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))}
            />
            {o.name}
          </label>
        ))}
      </div>
      {shown.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nothing found</p>}
    </div>
  );
}
