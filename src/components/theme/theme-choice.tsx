"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Theme } from "./theme";
import { useTheme } from "./theme-provider";

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Device", icon: Monitor },
];

/** Light / Dark / Device, saved to the signed-in user at once. */
export function ThemeChoice({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("grid grid-cols-3 gap-0.5 rounded-lg border border-border bg-muted p-1", className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => setTheme(value)}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
            theme === value ? "bg-card font-semibold text-brand-700 shadow-soft ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" /> {label}
        </button>
      ))}
    </div>
  );
}

/** The Appearance settings: a small picture of each choice. */
export function ThemeCards() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3 sm:gap-4">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const on = theme === value;
        return (
          <button key={value} type="button" role="radio" aria-checked={on} onClick={() => setTheme(value)} className="group text-left">
            <span className={cn("flex h-20 overflow-hidden rounded-xl border-2 transition-colors sm:h-28", on ? "border-brand-600" : "border-border group-hover:border-input")}>
              {value !== "dark" && <Mini light />}
              {value !== "light" && <Mini />}
            </span>
            <span className={cn("mt-2 flex items-center justify-center gap-1.5 text-sm font-medium", on ? "text-brand-700" : "text-foreground")}>
              <Icon className="size-4" /> {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Mini({ light }: { light?: boolean }) {
  const c = light ? { page: "#f1f4f2", card: "#fff", line: "#d8dfdb" } : { page: "#0f1513", card: "#1a201d", line: "#333c38" };
  return (
    <span className="flex flex-1" style={{ background: c.page }} aria-hidden>
      <span className="w-1/4" style={{ background: c.card, borderRight: `1px solid ${c.line}` }} />
      <span className="flex flex-1 flex-col gap-1.5 p-2">
        <span className="h-2 w-1/2 rounded bg-[#1c8a4d]" />
        <span className="flex-1 rounded" style={{ background: c.card, border: `1px solid ${c.line}` }} />
      </span>
    </span>
  );
}
