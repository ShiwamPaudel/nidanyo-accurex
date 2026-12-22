import Link from "next/link";
import { Building2 } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getSupplierSummaries } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { StatCard } from "@/components/dashboard/stat-card";
import { money, formatMoney } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Supplier payments" };

export default async function SupplierPaymentsPage() {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const [rows, { settings }] = await Promise.all([getSupplierSummaries(user.labId), getLab(user.labId)]);
  const currency = settings?.currency ?? "NPR";
  const owed = rows.reduce((s, r) => s + r.owed, 0);
  const list = rows.filter((r) => r.isActive || r.bills > 0);

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-4">
        <StatCard label="Owed to suppliers" value={formatMoney(owed, currency)} sub="Purchase bills less credit notes and payments" tone="warning" />
        <StatCard label="Suppliers owed" value={rows.filter((r) => r.owed > 0).length} tone="neutral" />
      </div>
      {list.length === 0 ? (
        <EmptyState icon={Building2} title="No suppliers yet" description="Suppliers are added in Inventory → Suppliers." />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Supplier</TH>
                <TH className="text-right">Bills</TH>
                <TH className="text-right">Billed</TH>
                <TH className="text-right">Credit notes</TH>
                <TH className="text-right">Paid</TH>
                <TH className="text-right">Owed</TH>
                <TH>Last paid</TH>
              </TR>
            </THead>
            <TBody>
              {list.map((s) => (
                <TR key={s.id}>
                  <TD><Link href={`/accounts/suppliers/${s.id}`} className="font-medium text-info hover:underline">{s.name}</Link></TD>
                  <TD className="text-right tabular">{s.bills}</TD>
                  <TD className="text-right tabular">{money(s.billed)}</TD>
                  <TD className="text-right tabular text-muted-foreground">{s.credited > 0 ? money(s.credited) : "—"}</TD>
                  <TD className="text-right tabular">{money(s.paid)}</TD>
                  <TD className="text-right font-semibold tabular">{s.owed > 0 ? <span className="text-destructive">{money(s.owed)}</span> : <span className="text-brand-700">Settled</span>}</TD>
                  <TD className="text-muted-foreground">{s.lastPaidAt ? fmtDate(s.lastPaidAt) : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
