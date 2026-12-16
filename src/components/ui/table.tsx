"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export function TableWrap({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("scroll-thin w-full overflow-x-auto rounded-xl border border-border bg-card shadow-soft", className)}
      {...props}
    />
  );
}

const BLANK = new Set(["", "—", "-"]);
const NAME = /^(patient|name|client|supplier|item)$/i;
const CONTROLS = "button, a, input, select, textarea";

/**
 * Marks each cell for the phone layout (.list-cards in globals.css): its column
 * heading, and its part in the card. A row is titled by the patient, client or
 * item name when that is near the front, else by its first column; its status
 * sits beside the title. A row whose only button is a link opens when tapped.
 */
function markCells(table: HTMLTableElement) {
  const heads = [...(table.tHead?.rows[0]?.cells ?? [])];
  const labels = heads.map((h) => h.textContent?.trim() ?? "");
  const first = labels.findIndex((l) => l !== "");
  const named = labels.findIndex((l, i) => i <= first + 2 && NAME.test(l));
  const titleAt = named >= 0 ? named : first;
  const statusAt = labels.findIndex((l) => /^status$/i.test(l));
  const set = (c: Element, role: string | null) => (role ? c.getAttribute("data-role") !== role && c.setAttribute("data-role", role) : c.removeAttribute("data-role"));
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      const cells = [...row.cells];
      if (cells.length !== heads.length) {
        cells.forEach((c) => set(c, "wide"));
        continue;
      }
      cells.forEach((c, i) => {
        const label = labels[i];
        const controls = c.querySelectorAll(CONTROLS);
        const blank = BLANK.has(c.textContent?.trim() ?? "") && !controls.length && !c.querySelector("img, svg");
        if (label) c.setAttribute("data-label", label);
        if (i === titleAt) return set(c, "title");
        if (i < first) return set(c, "tick");
        if (blank) return set(c, "empty");
        if (i === statusAt) return set(c, "status");
        if (controls.length && (label === "" || /^actions?$/i.test(label))) return set(c, controls.length === 1 && controls[0].tagName === "A" && !controls[0].textContent?.trim() ? "open" : "actions");
        set(c, null);
      });
    }
  }
}

/** `plain` keeps rows and columns on phones too, for grids that people type into. */
export function Table({ className, plain, ...props }: React.TableHTMLAttributes<HTMLTableElement> & { plain?: boolean }) {
  const ref = React.useRef<HTMLTableElement>(null);
  React.useEffect(() => {
    const table = ref.current;
    if (!table || plain) return;
    markCells(table);
    const watch = new MutationObserver(() => markCells(table));
    watch.observe(table, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [plain]);
  return <table ref={ref} className={cn("w-full caption-bottom text-sm", !plain && "list-cards", className)} {...props} />;
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("bg-muted/60 [&_tr]:border-b [&_tr]:border-border", className)} {...props} />;
}

export function TBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

export function TR({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn("border-b border-border transition-colors hover:bg-muted/40 data-[state=selected]:bg-muted", className)}
      {...props}
    />
  );
}

export function TH({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn("h-10 whitespace-nowrap px-3 text-left first:pl-4 last:pr-4 align-middle text-xs font-semibold text-muted-foreground", className)}
      {...props}
    />
  );
}

export function TD({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-3 py-3 align-middle first:pl-4 last:pr-4", className)} {...props} />;
}
