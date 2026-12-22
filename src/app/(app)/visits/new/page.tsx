import { and, eq, asc } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getOrderableCatalog, getPaymentModes } from "@/lib/queries/catalog";
import { getPatient } from "@/lib/queries/patients";
import { getLab } from "@/lib/queries/lab";
import { clientOptions } from "@/lib/queries/clients";
import { listCollectors } from "@/lib/queries/home-collection";
import { getLabelConfig } from "@/lib/labels";
import { db } from "@/db/client";
import { referringDoctors } from "@/db/schema";
import { PageHeader } from "@/components/ui/page";
import { VisitBillingForm } from "./visit-billing-form";
import { discountLimitOf } from "@/lib/discount-limit";

export const metadata = { title: "New visit" };

export default async function NewVisitPage({ searchParams }: { searchParams: Promise<{ patient?: string }> }) {
  const user = await requirePermission(PERMISSIONS.VISIT_CREATE);
  const sp = await searchParams;
  const [catalog, modes, { lab, settings }, doctors, clientList, collectors, labelCfg] = await Promise.all([
    getOrderableCatalog(user.labId),
    getPaymentModes(user.labId),
    getLab(user.labId),
    db.select().from(referringDoctors).where(and(eq(referringDoctors.labId, user.labId), eq(referringDoctors.isActive, true))).orderBy(asc(referringDoctors.name)),
    clientOptions(user.labId),
    listCollectors(user.labId),
    getLabelConfig(user.labId),
  ]);
  const preselected = sp.patient ? await getPatient(user.labId, sp.patient) : null;
  const maxDiscountPercent = await discountLimitOf(user);

  return (
    <>
      <PageHeader title="New patient & visit" />
      <VisitBillingForm
        catalog={catalog}
        modes={modes.map((m) => ({ id: m.id, name: m.name, category: m.category }))}
        labName={lab?.name}
        maxDiscountPercent={maxDiscountPercent}
        doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
        clients={clientList.map((c) => ({ id: c.id, name: c.name, discountPercent: c.discountPercent, priceListName: c.priceListName }))}
        collectors={collectors.map((c) => ({ id: c.id, name: c.name }))}
        autoPrintLabels={labelCfg.autoPrintOnBill}
        currency={settings?.currency ?? "NPR"}
        taxPercent={settings?.taxEnabled ? settings.taxPercent : 0}
        preselectedPatient={
          preselected
            ? { id: preselected.id, code: preselected.code, fullName: preselected.fullName, phone: preselected.phone, gender: preselected.gender, ageValue: preselected.ageValue, ageUnit: preselected.ageUnit }
            : null
        }
      />
    </>
  );
}
