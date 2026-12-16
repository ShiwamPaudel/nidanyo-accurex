"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/inventory", label: "Stock" },
  { href: "/inventory/purchases", label: "Purchases" },
  { href: "/inventory/notices", label: "GNR" },
  { href: "/inventory/movements", label: "Stock Movement" },
  { href: "/inventory/suppliers", label: "Suppliers" },
];

export function InventoryTabs() {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (el && nav.current) nav.current.scrollLeft = el.offsetLeft - nav.current.clientWidth / 2 + el.clientWidth / 2;
  }, [pathname]);
  return (
    <nav ref={nav} className="scroll-none relative mb-4 sm:mb-5 flex gap-1 overflow-x-auto border-b border-border pb-px">
      {TABS.map((t) => {
        const active = t.href === "/inventory" ? pathname === t.href : pathname.startsWith(t.href);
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
