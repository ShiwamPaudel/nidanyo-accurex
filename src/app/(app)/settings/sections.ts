import { hasPermission, isProvider } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { SHOW_PATIENT_PORTAL } from "@/lib/features";
import { PERMISSIONS as P } from "@/lib/rbac/permissions";

export interface SettingsItem {
  href: string;
  label: string;
  note: string;
  icon: string;
}
export interface SettingsSection {
  title: string;
  items: SettingsItem[];
}

/** The settings screens this user can open, grouped as they are listed. */
export function settingsSections(user: SessionUser): SettingsSection[] {
  const item = (allowed: boolean, slug: string, label: string, note: string, icon = slug) => (allowed ? [{ href: `/settings/${slug}`, label, note, icon }] : []);
  const can = (p: (typeof P)[keyof typeof P]) => hasPermission(user, p);
  return [
    { title: "Personal", items: item(true, "appearance", "Appearance", "Light or dark screens, for you only") },
    {
      title: "Laboratory",
      items: [
        ...item(can(P.SETTINGS_VIEW), "lab-profile", "Lab Profile", "Name, address, phone and calendar"),
        ...item(can(P.SETTINGS_MANAGE), "departments", "Departments", "Departments and how they print"),
        ...item(can(P.SETTINGS_MANAGE), "sample-types", "Sample Types", "Tubes and containers"),
        ...item(can(P.SETTINGS_MANAGE), "units-methods", "Units & Methods", "Choices for units and test methods"),
        ...item(can(P.SETTINGS_MANAGE), "result-master", "Result Master", "Results to pick from, such as Reactive"),
        ...item(can(P.SETTINGS_MANAGE), "microbiology", "Microbiology", "Antibiotics, organisms and panels"),
        ...item(can(P.SETTINGS_MANAGE), "doctors", "Referring Doctors", "Doctors who refer patients"),
        ...item(can(P.SETTINGS_MANAGE), "payment-modes", "Payment Modes", "Ways patients can pay"),
        ...item(can(P.SETTINGS_MANAGE), "bill-numbering", "Bill Numbering", "Running series or by fiscal year"),
      ],
    },
    {
      title: "Reports & printing",
      items: [
        ...item(can(P.SETTINGS_MANAGE), "report-assets", "Report Letterhead", "Header, footer and logo"),
        ...item(can(P.SETTINGS_MANAGE), "report-text", "Report Text", "Notes printed on reports"),
        ...item(can(P.SETTINGS_MANAGE), "report-signatories", "Report Signatures", "Who signs, and where"),
        ...item(can(P.SETTINGS_VIEW), "labels", "Labels & Printing", "Tube labels and printers"),
      ],
    },
    {
      title: "Users & access",
      items: [
        ...item(can(P.USERS_MANAGE), "users", "Users", "Staff accounts"),
        ...item(can(P.ROLES_MANAGE), "roles", "Roles", "What each role can use"),
        ...item(can(P.AUDIT_VIEW), "audit", "Audit Log", "Who did what, and when"),
      ],
    },
    {
      title: "Data",
      items: [...item(can(P.SETTINGS_MANAGE), "backups", "Backups", "Daily copies of all data")],
    },
    {
      title: "Messages",
      items: [
        ...item(can(P.SETTINGS_MANAGE), "sms", "SMS", "Text messages to patients"),
        ...item(can(P.SETTINGS_MANAGE), "email", "Email", "Reports by email"),
        ...item(SHOW_PATIENT_PORTAL && isProvider(user), "patient-portal", "Patient Portal", "Online report link"),
      ],
    },
  ].filter((s) => s.items.length > 0);
}
