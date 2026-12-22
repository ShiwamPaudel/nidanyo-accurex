import Link from "next/link";
import { PackagePlus, ReceiptText } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listPurchases, machineOptions } from "@/lib/queries/inventory";
import { GENERAL_USE } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { SearchBar } from "@/components/ui/search-bar";
import { UrlSelect } from "@/components/ui/url-select";
import { DateRangeFilter } from "@/components/ui/date-range";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/lib/datetime";
import { money } from "@/lib/utils";
import { PurchaseStatus } from "./purchase-status";

export const metadata = { title: "Purchases" };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ q?: string; from?: string; to?: string; machine?: string; status?: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const sp = await searchParams;
  const [rows, machines, { settings }] = await Promise.all([listPurchases(user.labId, sp), machineOptions(user.labId), getLab(user.labId)]);
  const filtered = !!(sp.q || sp.from || sp.to || sp.machine || sp.status);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBar placeholder="Search bill no. or supplier" className="sm:max-w-[240px]" />
        <UrlSelect param="machine" label="Machine" options={[{ value: "all", label: "All machines" }, ...machines.map((m) => ({ value: m.id, label: m.name })), { value: "general", label: GENERAL_USE }]} />
        <UrlSelect param="status" label="Status" className="min-w-[140px]" options={[{ value: "all", label: "All statuses" }, { value: "complete", label: "Complete" }, { value: "short", label: "Goods missing" }, { value: "cancelled", label: "Cancelled" }]} />
        <DateRangeFilter cal={(settings?.calendarSystem as "AD" | "BS") ?? "AD"} />
        {canManage && <Link href="/inventory/purchases/new" className={buttonVariants({ className: "ml-auto" })}><PackagePlus className="size-4" /> New purchase</Link>}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={ReceiptText} title={filtered ? "No purchases found" : "No purchases in the last 90 days"} />
      ) : (
        <TableWrap>
          <Table>
            <THead><TR><TH>Purchase</TH><TH>Received</TH><TH>Supplier</TH><TH>Bill no.</TH><TH>Machine</TH><TH className="text-right">Items</TH><TH className="text-right">Bill amount</TH><TH>Payment</TH><TH>Status</TH></TR></THead>
            <TBody>
              {rows.map((p) => (
                <TR key={p.id}>
                  <TD className="whitespace-nowrap"><Link href={`/inventory/purchases/${p.id}`} className="font-medium text-brand-700 hover:underline">{p.code}</Link></TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(p.receivedAt)}</TD>
                  <TD className="font-medium">{p.supplierName}</TD>
                  <TD>{p.billNo}</TD>
                  <TD className="text-muted-foreground">{p.machines.map((m) => m ?? GENERAL_USE).join(", ")}</TD>
                  <TD className="text-right tabular">{p.itemCount}</TD>
                  <TD className="text-right font-medium tabular">{money(p.total)}</TD>
                  <TD>{p.status === "cancelled" ? <span className="text-muted-foreground">—</span> : p.owed <= 0 ? <Badge tone="success">Paid</Badge> : p.paidAmount > 0 ? <Badge tone="warning">Owed {money(p.owed)}</Badge> : <Badge tone="danger">Unpaid</Badge>}</TD>
                  <TD><PurchaseStatus status={p.status} notice={p.notice} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
