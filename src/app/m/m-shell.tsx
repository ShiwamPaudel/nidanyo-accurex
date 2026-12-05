"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, CalendarDays, CheckCheck, Truck, LogOut, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/lib/actions/auth-actions";

export function MobileShell({ userName, labName, isDesk, children }: { userName: string; labName: string; isDesk: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener("online", up);
    window.addEventListener("offline", up);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", up);
    };
  }, []);

  // Keep the job list fresh: approvals from the front desk add tubes here.
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && navigator.onLine && router.refresh(), 30000);
    return () => clearInterval(id);
  }, [router]);

  const tab = pathname === "/m" ? sp.get("tab") ?? "today" : "";
  const tabs = [
    { key: "today", label: "Today", href: "/m", icon: CalendarClock },
    { key: "upcoming", label: "Upcoming", href: "/m?tab=upcoming", icon: CalendarDays },
    { key: "handover", label: "Hand over", href: "/m?tab=handover", icon: Truck },
    { key: "done", label: "Done", href: "/m?tab=done", icon: CheckCheck },
  ];

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col bg-surface">
      <header className="sticky top-0 z-20 bg-brand-700 px-4 pb-3 text-white" style={{ paddingTop: "max(env(safe-area-inset-top), 0.75rem)" }}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-white/70">{labName}</p>
            <p className="truncate text-base font-semibold">{userName}</p>
          </div>
          <button
            onClick={async () => {
              await logoutAction();
              router.replace("/login");
            }}
            className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium active:bg-white/20"
            aria-label="Sign out"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
        {isDesk && <p className="mt-2 rounded bg-white/10 px-2 py-1 text-xs">Front-desk preview — you see every collector&apos;s jobs.</p>}
      </header>

      {!online && (
        <div className="flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          <WifiOff className="size-4" /> Offline — showing the last loaded jobs. Actions need a connection.
        </div>
      )}

      <main className="flex-1 px-3 pb-28 pt-3">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-border bg-card" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid grid-cols-4">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <Link key={t.key} href={t.href} className={cn("flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium", active ? "text-brand-700" : "text-muted-foreground")}>
                <Icon className="size-5" />
                {t.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
