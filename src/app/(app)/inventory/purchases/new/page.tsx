import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { inventoryItems } from "@/db/schema";
import { listSuppliers, machineOptions } from "@/lib/queries/inventory";
import { getLab } from "@/lib/queries/lab";
import { labYmd } from "@/lib/datetime";
import { PageTitle } from "@/components/shell/page-title";
import { PurchaseForm } from "./purchase-form";

export const metadata = { title: "New purchase" };

export default async function NewPurchasePage() {
  const user = await requirePermission(PERMISSIONS.INVENTORY_MANAGE);
  const [machines, suppliers, items, { settings }] = await Promise.all([
    machineOptions(user.labId),
    listSuppliers(user.labId),
    db
      .select({ id: inventoryItems.id, name: inventoryItems.name, unit: inventoryItems.unit, packSize: inventoryItems.packSize, machineId: inventoryItems.machineId, rate: inventoryItems.unitCost })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.labId, user.labId), eq(inventoryItems.isActive, true)))
      .orderBy(asc(inventoryItems.name)),
    getLab(user.labId),
  ]);
  const t = labYmd(new Date());
  return (
    <>
    <PageTitle title="New purchase" />
    <PurchaseForm
      machines={machines.filter((m) => m.isActive).map(({ id, name }) => ({ id, name }))}
      suppliers={suppliers.filter((s) => s.isActive).map(({ id, name }) => ({ id, name }))}
      items={items}
      today={`${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`}
      cal={(settings?.calendarSystem as "AD" | "BS") ?? "AD"}
      currency={settings?.currency ?? "NPR"}
      canPay={hasPermission(user, PERMISSIONS.ACCOUNTS_MANAGE)}
    />
    </>
  );
}
