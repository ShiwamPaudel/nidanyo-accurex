import { eq } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { labSettings } from "@/db/schema";
import { previewNextBillCode } from "@/lib/numbering";
import { fiscalYearOf } from "@/lib/fiscal-year";
import { BillNumberingForm } from "./numbering-form";

export const metadata = { title: "Bill Numbering" };

export default async function BillNumberingPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const settings = (await db.select({ mode: labSettings.billNumbering }).from(labSettings).where(eq(labSettings.labId, me.labId))).at(0);
  const [continuous, fiscal] = await Promise.all([previewNextBillCode(me.labId, "continuous"), previewNextBillCode(me.labId, "fiscal_year")]);
  const fy = fiscalYearOf();
  return (
    <BillNumberingForm
      current={settings?.mode ?? "continuous"}
      canChange={me.roleKey === "super_admin" || me.roleKey === "lab_admin"}
      nextContinuous={continuous}
      nextFiscal={fiscal}
      fiscalYear={`20${fy.label}`}
    />
  );
}
