import { and, asc, eq } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { departments, reportSignatories } from "@/db/schema";
import { getLab } from "@/lib/queries/lab";
import { SignatoriesManager } from "./signatories-manager";
import { SignatureSettings } from "./signature-settings";

export const metadata = { title: "Report Signatures" };

export default async function ReportSignatoriesPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [{ settings }, rows, depts] = await Promise.all([
    getLab(me.labId),
    db
      .select()
      .from(reportSignatories)
      .where(eq(reportSignatories.labId, me.labId))
      .orderBy(asc(reportSignatories.displayOrder), asc(reportSignatories.createdAt)),
    // Billing-only departments never appear on a report.
    db
      .select({ id: departments.id, name: departments.name })
      .from(departments)
      .where(and(eq(departments.labId, me.labId), eq(departments.isActive, true), eq(departments.billingOnly, false)))
      .orderBy(asc(departments.displayOrder), asc(departments.name)),
  ]);
  const mode = settings?.signatureMode ?? "approver";

  return (
    <div className="space-y-8">
      <SignatureSettings mode={mode} placement={settings?.signaturePlacement ?? "every_page"} />
      <SignatoriesManager
        mode={mode}
        departments={depts}
        items={rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          registrationNo: r.registrationNo,
          url: r.url,
          allReports: r.allReports,
          departmentIds: r.departmentIds ?? [],
        }))}
      />
    </div>
  );
}
