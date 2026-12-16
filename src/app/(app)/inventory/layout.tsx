import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { PageHeader } from "@/components/ui/page";
import { InventoryTabs } from "./inventory-tabs";

export default async function InventoryLayout({ children }: { children: React.ReactNode }) {
  await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  return (
    <>
      <PageHeader title="Inventory" className="mb-3" />
      <InventoryTabs />
      {children}
    </>
  );
}
