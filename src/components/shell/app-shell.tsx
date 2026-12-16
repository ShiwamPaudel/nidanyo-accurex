"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ChevronDown, CircleUser, LayoutGrid, LogOut, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { BrandMark, Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { ThemeChoice } from "@/components/theme/theme-choice";
import { navItemFor, phoneTabs, visibleNav, type NavItem, type NavSection } from "@/lib/nav";
import { PERMISSIONS, type PermissionKey } from "@/lib/rbac/permissions";
import { signOutDevice } from "@/lib/push-client";
import { AddonAlerts } from "./addon-alerts";
import { NavigationLoader } from "./navigation-loader";
import { PageTitleContext } from "./page-title";

export interface ShellUser {
  name: string;
  email: string;
  roleName: string;
  permissions: PermissionKey[];
  isProvider: boolean;
}

/** Remembers the narrow menu on this computer; read by the (app) layout so the page arrives at the right width. */
const MENU_COOKIE = "nidanyo_menu";

export function AppShell({
  user,
  labName,
  badges,
  startCollapsed,
  children,
}: {
  user: ShellUser;
  labName: string;
  badges: Record<string, number>;
  startCollapsed: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(startCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const sections = visibleNav(user.permissions, user.isProvider);
  const current = navItemFor(pathname, sections);

  function toggleMenu() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${MENU_COOKIE}=${next ? "narrow" : "wide"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <PageTitleContext.Provider value={setTitle}>
      <div className="app-ui min-h-[100dvh] bg-surface" style={{ "--side": collapsed ? "4.25rem" : "15.5rem" } as React.CSSProperties}>
        <Suspense fallback={null}>
          <NavigationLoader />
        </Suspense>
        {user.permissions.includes(PERMISSIONS.HOME_COLLECTION_MANAGE) && <AddonAlerts />}

        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[var(--side)] flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex">
          <Sidebar sections={sections} badges={badges} current={current} collapsed={collapsed} onToggle={toggleMenu} />
        </aside>

        <div className="transition-[padding] duration-200 lg:pl-[var(--side)]">
          <PhoneBar title={title ?? current?.label ?? "Nidanyo"} pathname={pathname} current={current} user={user} />
          <Topbar user={user} labName={labName} />
          <main className="mx-auto w-full max-w-[1440px] px-3 pb-28 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10">{children}</main>
        </div>

        <PhoneTabs tabs={phoneTabs(sections)} badges={badges} current={current} menuOpen={menuOpen} onMenu={() => setMenuOpen((o) => !o)} onNavigate={() => setMenuOpen(false)} />
        {menuOpen && <PhoneMenu sections={sections} badges={badges} current={current} user={user} labName={labName} onClose={() => setMenuOpen(false)} />}
      </div>
    </PageTitleContext.Provider>
  );
}

const countLabel = (n: number) => (n > 99 ? "99+" : String(n));

/* ── Computer: left menu and top bar ─────────────────────────────────────── */

function Sidebar({ sections, badges, current, collapsed, onToggle }: { sections: NavSection[]; badges: Record<string, number>; current?: NavItem; collapsed: boolean; onToggle: () => void }) {
  return (
    <>
      <Link href="/" aria-label="Nidanyo home" className={cn("flex h-16 shrink-0 items-center border-b border-border", collapsed ? "justify-center" : "px-5")}>
        {collapsed ? <BrandMark size={36} /> : <Logo className="h-11" />}
      </Link>
      <nav aria-label="Main menu" className={cn("scroll-thin flex-1 overflow-y-auto overflow-x-hidden py-3", collapsed ? "space-y-2 px-2.5" : "space-y-4 px-3")}>
        {sections.map((section, i) => (
          <div key={i} className="space-y-0.5">
            {section.title &&
              (collapsed ? (
                <div className="mx-2 mb-2 border-t border-border" />
              ) : (
                <p className="px-3 pb-1 text-[11px] font-semibold text-muted-foreground">{section.title}</p>
              ))}
            {section.items.map((item) => {
              const active = item.href === current?.href;
              const count = item.badgeKey ? badges[item.badgeKey] : 0;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? (count ? `${item.label} (${count})` : item.label) : undefined}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center rounded-lg text-sm font-medium transition-colors",
                    collapsed ? "h-10 justify-center" : "h-9 gap-3 px-3",
                    active ? "bg-brand-700 font-semibold text-white" : "text-foreground/75 hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-[18px] shrink-0", active ? "text-white" : "text-muted-foreground")} />
                  {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                  {count > 0 &&
                    (collapsed ? (
                      <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-card" />
                    ) : (
                      <span className={cn("tabular rounded-full px-1.5 text-[11px] font-semibold leading-5", active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground")}>{countLabel(count)}</span>
                    ))}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        title={collapsed ? "Expand menu" : undefined}
        className={cn("flex h-12 shrink-0 items-center gap-3 border-t border-border text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground", collapsed ? "justify-center" : "px-6")}
      >
        {collapsed ? <PanelLeftOpen className="size-[18px]" aria-label="Expand menu" /> : <><PanelLeftClose className="size-[18px]" /> Collapse menu</>}
      </button>
    </>
  );
}

function Topbar({ user, labName }: { user: ShellUser; labName: string }) {
  return (
    <header className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-3 border-b border-border bg-card px-8 lg:flex">
      <p className="truncate text-sm font-semibold text-foreground">{labName}</p>
      <UserMenu user={user} />
    </header>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted">
        <Avatar name={user.name} />
        <span className="text-left">
          <span className="block text-sm font-semibold leading-tight">{user.name}</span>
          <span className="block text-xs text-muted-foreground">{user.roleName}</span>
        </span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-popover shadow-lift animate-fade-in">
            <div className="border-b border-border p-3">
              <p className="text-sm font-semibold">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
            <div className="border-b border-border p-3">
              <ThemeChoice />
            </div>
            <Link href="/profile" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-3 py-2.5 text-sm hover:bg-muted">
              <CircleUser className="size-4 text-muted-foreground" />
              Profile &amp; notifications
            </Link>
            <button onClick={() => signOutDevice()} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-destructive hover:bg-danger-50">
              <LogOut className="size-4" />
              Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Avatar({ name, onGreen }: { name: string; onGreen?: boolean }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white", onGreen ? "bg-white/15 ring-1 ring-white/30" : "bg-brand-700")}>
      {initials(name)}
    </span>
  );
}

/* ── Phone: app bar, bottom tabs and the menu sheet ──────────────────────── */

function PhoneBar({ title, pathname, current, user }: { title: string; pathname: string; current?: NavItem; user: ShellUser }) {
  const home = pathname === "/dashboard";
  // A screen opened from a list goes back to that list.
  const stockTab = /^\/inventory\/[a-z]+(?=\/|$)/.exec(pathname)?.[0];
  const base = stockTab ?? current?.href;
  const parent = base && pathname !== base ? base : null;
  return (
    <header className="sticky top-0 z-20 bg-[#075323] text-white lg:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-14 items-center gap-2 px-3">
        {home ? (
          <Logo onDark className="h-9" />
        ) : (
          <>
            {parent && (
              <Link href={parent} aria-label="Back" className="-ml-1 flex size-10 shrink-0 items-center justify-center rounded-full active:bg-white/15">
                <ArrowLeft className="size-5" />
              </Link>
            )}
            <p className={cn("min-w-0 flex-1 truncate text-lg font-semibold", !parent && "pl-1")}>{title}</p>
          </>
        )}
        <Link href="/profile" aria-label="Profile" className="ml-auto rounded-full active:opacity-70">
          <Avatar name={user.name} onGreen />
        </Link>
      </div>
    </header>
  );
}

function PhoneTabs({ tabs, badges, current, menuOpen, onMenu, onNavigate }: { tabs: NavItem[]; badges: Record<string, number>; current?: NavItem; menuOpen: boolean; onMenu: () => void; onNavigate: () => void }) {
  const inTabs = tabs.some((t) => t.href === current?.href);
  const cell = (active: boolean) => cn("relative flex flex-1 flex-col items-center gap-1 pb-1.5 pt-2 text-[11px] font-medium", active ? "font-semibold text-brand-700" : "text-muted-foreground");
  return (
    <nav aria-label="Main screens" className="fixed inset-x-0 bottom-0 z-[45] border-t border-border bg-card lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto flex max-w-xl">
        {tabs.map((t) => {
          const active = !menuOpen && t.href === current?.href;
          const count = t.badgeKey ? badges[t.badgeKey] : 0;
          const Icon = t.icon;
          return (
            <Link key={t.href} href={t.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cell(active)}>
              <span className={cn("relative rounded-full px-4 py-1", active && "bg-brand-50")}>
                <Icon className="size-5" />
                {count > 0 && <span className="tabular absolute -top-1 left-[60%] min-w-[17px] rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-[17px] text-white">{countLabel(count)}</span>}
              </span>
              {t.shortLabel ?? t.label}
            </Link>
          );
        })}
        <button type="button" onClick={onMenu} aria-expanded={menuOpen} className={cell(menuOpen || !inTabs)}>
          <span className={cn("rounded-full px-4 py-1", (menuOpen || !inTabs) && "bg-brand-50")}>{menuOpen ? <X className="size-5" /> : <LayoutGrid className="size-5" />}</span>
          Menu
        </button>
      </div>
    </nav>
  );
}

function PhoneMenu({ sections, badges, current, user, labName, onClose }: { sections: NavSection[]; badges: Record<string, number>; current?: NavItem; user: ShellUser; labName: string; onClose: () => void }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={onClose} />
      <div role="dialog" aria-label="Menu" className="absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl bg-surface px-3 pb-28 pt-2 animate-sheet-up">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-input" aria-hidden />
        <Link href="/profile" onClick={onClose} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
          <Avatar name={user.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.roleName} · {labName}</span>
          </span>
          <Badge tone="neutral">Profile</Badge>
        </Link>
        {sections.map((s, i) => (
          <section key={i} className="mt-4">
            <p className="mb-1.5 px-1 text-xs font-semibold text-muted-foreground">{s.title ?? "Overview"}</p>
            <div className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-card p-2">
              {s.items.map((item) => {
                const active = item.href === current?.href;
                const count = item.badgeKey ? badges[item.badgeKey] : 0;
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} onClick={onClose} className="flex flex-col items-center gap-1.5 rounded-lg px-0.5 py-2 text-center active:bg-muted">
                    <span className={cn("relative flex size-11 items-center justify-center rounded-xl", active ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-700")}>
                      <Icon className="size-5" />
                      {count > 0 && <span className="tabular absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-[18px] text-white">{countLabel(count)}</span>}
                    </span>
                    <span className="text-[11px] font-medium leading-tight">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
        <div className="mt-4 space-y-2">
          <ThemeChoice className="bg-card" />
          <button onClick={() => signOutDevice()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-destructive active:bg-danger-50">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
