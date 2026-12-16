import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

const TONES = {
  brand: "bg-brand-50 text-brand-700",
  info: "bg-info-50 text-info",
  danger: "bg-danger-50 text-destructive",
  warning: "bg-amber-50 text-amber-700",
  neutral: "bg-muted text-muted-foreground",
} as const;

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "brand",
  href,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: LucideIcon;
  tone?: keyof typeof TONES;
  href?: string;
}) {
  const inner = (
    <div className={cn("flex h-full items-start justify-between gap-2 rounded-xl border border-border bg-card p-3.5 shadow-card sm:gap-3 sm:p-4", href && "transition-colors hover:border-brand-600/50")}>
      <div className="min-w-0 space-y-1">
        <p className="text-[13px] font-medium leading-snug text-muted-foreground sm:text-sm">{label}</p>
        <p className="tabular text-lg font-bold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-2xl">{value}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      {Icon && (
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg sm:size-10", TONES[tone])}>
          <Icon className="size-4 sm:size-5" />
        </span>
      )}
    </div>
  );
  if (href) return <Link href={href} className="block h-full">{inner}</Link>;
  return inner;
}
