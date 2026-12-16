import * as React from "react";
import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** A dashboard card: title, what it covers, and either its content or one quiet line when there's nothing yet. */
export function Panel({
  title,
  note,
  href,
  empty,
  className,
  children,
}: {
  title: string;
  note?: string;
  href?: string;
  /** Set when there is nothing to show. */
  empty?: string | false;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>{title}</CardTitle>
          {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
        </div>
        {href && (
          <Link href={href} className="inline-flex shrink-0 items-center text-xs font-medium text-brand-700 hover:underline">
            See all <ChevronRight className="size-3.5" />
          </Link>
        )}
      </CardHeader>
      <CardContent>{empty ? <p className="text-sm text-muted-foreground">{empty}</p> : children}</CardContent>
    </Card>
  );
}

/** Ranked bars: name and value on one line, the bar under them. */
export function RankBars({ rows, format = String }: { rows: { label: string; value: number }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate" title={r.label}>{r.label}</span>
            <span className="shrink-0 font-medium tabular">{format(r.value)}</span>
          </div>
          <div className="h-2 rounded bg-muted">
            <div className="h-2 rounded bg-[hsl(var(--chart-1))]" style={{ width: `${Math.max(0, (r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Things that need someone now. Renders nothing when all is well. */
export function Attention({ items }: { items: { icon: LucideIcon; text: string; href: string; urgent?: boolean }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Needs attention" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
      <span className="px-1 text-sm font-semibold text-amber-900">Needs attention</span>
      {items.map(({ icon: Icon, text, href, urgent }) => (
        <Link
          key={text}
          href={href}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-sm font-medium hover:border-current",
            urgent ? "border-red-200 text-red-700" : "border-amber-200 text-amber-900",
          )}
        >
          <Icon className="size-4 shrink-0" /> {text}
        </Link>
      ))}
    </section>
  );
}

/** The path a sample takes, with how much is waiting at each step. */
export function Pipeline({ steps }: { steps: { label: string; value: number; unit: string; href: string }[] }) {
  return (
    <Card className="mt-4 grid grid-cols-2 divide-border overflow-hidden lg:grid-cols-4 lg:divide-x">
      {steps.map((s, i) => (
        <Link key={s.label} href={s.href} className="flex items-center justify-between gap-2 p-4 hover:bg-surface">
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              {i + 1}. {s.label}
            </p>
            <p className="mt-0.5">
              <span className="text-xl font-bold">{s.value}</span> <span className="text-xs text-muted-foreground">{s.unit}</span>
            </p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      ))}
    </Card>
  );
}

/** A short list of visits to act on. */
export function WorkList({
  rows,
}: {
  rows: { key: string; href: string; title: string; detail: string; urgent?: boolean; badge?: React.ReactNode; time?: string }[];
}) {
  return (
    <ul className="-mx-2">
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={r.href} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-surface">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{r.title}</span>
                {r.urgent && <Badge tone="danger">Urgent</Badge>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{r.detail}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              {r.badge}
              {r.time && <span className="text-xs text-muted-foreground">{r.time}</span>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
