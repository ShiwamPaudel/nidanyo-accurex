import {
  LayoutDashboard,
  Users,
  ReceiptText,
  Wallet,
  HandCoins,
  TestTube,
  FlaskConical,
  CheckCircle2,
  FileText,
  Send,
  Banknote,
  BarChart3,
  Beaker,
  Layers,
  Settings,
  Building2,
  ScanBarcode,
  ListChecks,
  Truck,
  Activity,
  Timer,
  Package,
  Microscope,
  Bike,
  Cpu,
  Cable,
  Landmark,
  type LucideIcon,
} from "lucide-react";
import { PERMISSIONS, type PermissionKey } from "@/lib/rbac/permissions";

export interface NavItem {
  label: string;
  /** For the phone's bottom tabs, where space is short. */
  shortLabel?: string;
  href: string;
  icon: LucideIcon;
  /** Any of these permissions grants visibility. */
  permissions: PermissionKey[];
  /** Open to every signed-in user (the permission list is then not checked). */
  everyone?: boolean;
  /** Screens outside `href` that belong to this item. */
  also?: string[];
  /** Infobytes (super_admin) only; hidden from every lab role. */
  providerOnly?: boolean;
  /** Optional badge counter key resolved server-side. */
  badgeKey?: string;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export const NAV: NavSection[] = [
  {
    items: [
      {
        label: "Dashboard",
        shortLabel: "Home",
        href: "/dashboard",
        icon: LayoutDashboard,
        permissions: [PERMISSIONS.DASHBOARD_VIEW],
      },
    ],
  },
  {
    title: "Front Desk",
    items: [
      { label: "Patients", href: "/patients", icon: Users, permissions: [PERMISSIONS.PATIENT_VIEW] },
      { label: "Visits & Billing", shortLabel: "Billing", also: ["/visits"], href: "/billing", icon: ReceiptText, permissions: [PERMISSIONS.BILL_VIEW, PERMISSIONS.VISIT_VIEW] },
      { label: "Due Collection", href: "/dues", icon: Wallet, permissions: [PERMISSIONS.DUE_VIEW], badgeKey: "dues" },
      { label: "Close My Day", shortLabel: "Day close", href: "/day-close", icon: HandCoins, permissions: [PERMISSIONS.PAYMENT_RECEIVE] },
      { label: "Home Collection", href: "/home-collection", icon: Bike, permissions: [PERMISSIONS.HOME_COLLECTION_MANAGE], badgeKey: "homeCollection" },
      { label: "Client Accounts", href: "/clients", icon: Building2, permissions: [PERMISSIONS.CLIENT_VIEW] },
    ],
  },
  {
    title: "Laboratory",
    items: [
      { label: "Sample Collection", shortLabel: "Samples", href: "/sample-collection", icon: TestTube, permissions: [PERMISSIONS.SAMPLE_VIEW], badgeKey: "samples" },
      { label: "Sample Receiving", shortLabel: "Receiving", href: "/receiving", icon: ScanBarcode, permissions: [PERMISSIONS.SAMPLE_RECEIVE], badgeKey: "receiving" },
      { label: "Worklists", href: "/worklists", icon: ListChecks, permissions: [PERMISSIONS.WORKLIST_VIEW] },
      { label: "Result Entry", shortLabel: "Results", href: "/results", icon: FlaskConical, permissions: [PERMISSIONS.RESULT_VIEW], badgeKey: "results" },
      { label: "Approval", href: "/approval", icon: CheckCircle2, permissions: [PERMISSIONS.APPROVAL_VIEW], badgeKey: "approval" },
      { label: "Reports", href: "/reports", icon: FileText, permissions: [PERMISSIONS.REPORT_VIEW] },
      { label: "Histopathology", href: "/histopathology", icon: Microscope, permissions: [PERMISSIONS.HISTO_VIEW], badgeKey: "histo" },
      { label: "Dispatch", href: "/dispatch", icon: Send, permissions: [PERMISSIONS.DISPATCH_VIEW], badgeKey: "dispatch" },
      { label: "Send-outs", href: "/sendouts", icon: Truck, permissions: [PERMISSIONS.SENDOUT_VIEW], badgeKey: "sendouts" },
    ],
  },
  {
    title: "Quality & Stock",
    items: [
      { label: "Quality Control", href: "/qc", icon: Activity, permissions: [PERMISSIONS.QC_VIEW], badgeKey: "qc" },
      { label: "TAT & Criticals", href: "/tat", icon: Timer, permissions: [PERMISSIONS.TAT_VIEW], badgeKey: "criticals" },
      { label: "Machines", href: "/machines", icon: Cpu, permissions: [PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.ANALYZER_MANAGE] },
      { label: "Inventory", href: "/inventory", icon: Package, permissions: [PERMISSIONS.INVENTORY_VIEW], badgeKey: "inventory" },
    ],
  },
  {
    title: "Finance",
    items: [
      { label: "Transactions", href: "/transactions", icon: Banknote, permissions: [PERMISSIONS.TRANSACTIONS_VIEW] },
      { label: "Financial Reports", href: "/financial-reports", icon: BarChart3, permissions: [PERMISSIONS.FINANCE_REPORTS_VIEW] },
      { label: "Accounts", href: "/accounts", icon: Landmark, permissions: [PERMISSIONS.ACCOUNTS_VIEW] },
    ],
  },
  {
    title: "Catalog",
    items: [
      { label: "Tests", href: "/tests", icon: Beaker, permissions: [PERMISSIONS.CATALOG_VIEW] },
      { label: "Profiles & Packages", href: "/test-groups", icon: Layers, permissions: [PERMISSIONS.CATALOG_VIEW] },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "Interfacing", href: "/analyzers", icon: Cable, permissions: [PERMISSIONS.ANALYZER_MANAGE], providerOnly: true },
      { label: "Settings", href: "/settings", icon: Settings, permissions: [], everyone: true },
    ],
  },
];

/** Flattened items visible to a user given their permission set. */
export function visibleNav(permissions: PermissionKey[], provider = false): NavSection[] {
  const has = (i: NavItem) => i.everyone || i.permissions.some((p) => permissions.includes(p));
  return NAV.map((section) => ({
    ...section,
    items: section.items.filter((i) => has(i) && (provider || !i.providerOnly)),
  })).filter((section) => section.items.length > 0);
}

/** The menu item a screen belongs to. */
export function navItemFor(pathname: string, sections: NavSection[]): NavItem | undefined {
  const under = (base: string) => pathname === base || pathname.startsWith(base + "/");
  return sections.flatMap((s) => s.items).find((i) => [i.href, ...(i.also ?? [])].some(under));
}

/** Screens for the phone's bottom tabs, most used first; each user gets the first four they can open. */
const PHONE_TABS = ["/dashboard", "/billing", "/sample-collection", "/results", "/approval", "/reports", "/receiving", "/patients", "/dispatch", "/worklists", "/inventory"];

export function phoneTabs(sections: NavSection[]): NavItem[] {
  const items = sections.flatMap((s) => s.items);
  return PHONE_TABS.map((href) => items.find((i) => i.href === href)).filter((i) => i !== undefined).slice(0, 4);
}
