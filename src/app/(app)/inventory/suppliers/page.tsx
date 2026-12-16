import { Building2 } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listSuppliers } from "@/lib/queries/inventory";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { SupplierButton } from "../inventory-ui";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const rows = await listSuppliers(user.labId);
  return (
    <>
      {canManage && <div className="mb-4 flex justify-end"><SupplierButton /></div>}
      {rows.length === 0 ? (
        <EmptyState icon={Building2} title="No suppliers yet" />
      ) : (
        <TableWrap>
          <Table>
            <THead><TR><TH>Supplier</TH><TH>Contact person</TH><TH>Phone</TH><TH>Email</TH><TH>PAN / VAT no.</TH><TH>Address</TH>{canManage && <TH />}</TR></THead>
            <TBody>
              {rows.map((s) => (
                <TR key={s.id} className={s.isActive ? undefined : "opacity-60"}>
                  <TD className="font-medium">{s.name} {!s.isActive && <Badge>Inactive</Badge>}</TD>
                  <TD>{s.contactPerson ?? "—"}</TD>
                  <TD className="whitespace-nowrap">{s.phone ?? "—"}</TD>
                  <TD>{s.email ?? "—"}</TD>
                  <TD>{s.panNo ?? "—"}</TD>
                  <TD className="text-muted-foreground">{s.address ?? "—"}</TD>
                  {canManage && (
                    <TD className="text-right">
                      <SupplierButton supplier={{ id: s.id, name: s.name, contactPerson: s.contactPerson, phone: s.phone, email: s.email, address: s.address, panNo: s.panNo, isActive: s.isActive }} />
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
