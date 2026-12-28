"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2, ChevronRight, CreditCard, DatabaseBackup, FileText, Globe, Hash, History, Layers, ListChecks, Mail, MessageSquareText, Microscope, Palette, PenLine, Printer, Ruler, ShieldCheck, Stethoscope, TestTube, Type, Users, type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { cn } from "@/lib/utils";
import type { SettingsSection } from "./sections";

const ICONS: Record<string, LucideIcon> = {
  appearance: Palette, "lab-profile": Building2, departments: Layers, "sample-types": TestTube, "units-methods": Ruler, "result-master": ListChecks, microbiology: Microscope, doctors: Stethoscope, "payment-modes": CreditCard, "bill-numbering": Hash, backups: DatabaseBackup,
  "report-assets": FileText, "report-text": Type, "report-signatories": PenLine, labels: Printer, users: Users, roles: ShieldCheck, audit: History,
  sms: MessageSquareText, email: Mail, "patient-portal": Globe,
};

/** Computers list the settings screens on the left; phones open them from the Settings list and go back with the app bar. */
export function SettingsFrame({ sections, children }: { sections: SettingsSection[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const current = sections.flatMap((s) => s.items).find((i) => i.href === pathname);
  if (!current) return <><PageHeader title="Settings" />{children}</>;
  return (
    <div className="lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-8">
      <nav aria-label="Settings" className="hidden lg:block">
        <Link href="/settings" className="mb-4 block text-2xl font-bold tracking-tight">Settings</Link>
        <div className="space-y-4">
          {sections.map((s) => (
            <div key={s.title} className="space-y-0.5">
              <p className="px-3 pb-1 text-[11px] font-semibold text-muted-foreground">{s.title}</p>
              {s.items.map((i) => (
                <Link
                  key={i.href}
                  href={i.href}
                  aria-current={i === current ? "page" : undefined}
                  className={cn("block rounded-lg px-3 py-2 text-sm font-medium transition-colors", i === current ? "bg-brand-100 font-semibold text-brand-700" : "text-foreground/75 hover:bg-muted hover:text-foreground")}
                >
                  {i.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </nav>
      <div className="min-w-0">
        <PageHeader title={current.label} />
        {children}
      </div>
    </div>
  );
}

export function SettingsHome({ sections }: { sections: SettingsSection[] }) {
  return (
    <div className="space-y-5 sm:space-y-7">
      {sections.map((s) => (
        <section key={s.title}>
          <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{s.title}</h2>
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card max-sm:divide-y max-sm:divide-border sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:border-0 sm:bg-transparent sm:shadow-none xl:grid-cols-3">
            {s.items.map((i) => {
              const Icon = ICONS[i.icon];
              return (
                <Link key={i.href} href={i.href} className="flex items-center gap-3 p-3.5 transition-colors active:bg-muted sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-card sm:hover:border-brand-600/50">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{i.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{i.note}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
