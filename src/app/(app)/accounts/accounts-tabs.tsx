"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/accounts", label: "Cash & Bank" },
  { href: "/accounts/doctors", label: "Doctor commissions" },
  { href: "/accounts/suppliers", label: "Supplier payments" },
  { href: "/accounts/closings", label: "Day closings" },
];

export function AccountsTabs() {
  const pathname = usePathname();
  return (
    <nav className="scroll-none relative mb-4 flex gap-1 overflow-x-auto border-b border-border pb-px sm:mb-5">
      {TABS.map((t) => {
        const active = t.href === "/accounts" ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn("whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors", active ? "border-brand-700 font-semibold text-brand-700" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
