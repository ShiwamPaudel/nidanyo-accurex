import Link from "next/link";
import { FileWarning, Printer } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listNotices } from "@/lib/queries/inventory";
import { NOTICE_STATUS } from "@/lib/inventory";
import { SearchBar } from "@/components/ui/search-bar";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDate } from "@/lib/datetime";
import { money } from "@/lib/utils";

export const metadata = { title: "GNR" };

export default async function NoticesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const sp = await searchParams;
  const rows = await listNotices(user.labId, sp);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">Goods Not Received notices</h2>
        <SearchBar placeholder="Search GNR, bill no. or supplier" className="sm:max-w-[280px]" />
        <FilterTabs param="status" options={[{ value: "all", label: "All" }, { value: "open", label: "Pending" }, { value: "closed", label: "Closed" }, { value: "cancelled", label: "Cancelled" }]} />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={FileWarning} title={sp.q || sp.status ? "No notices found" : "No notices issued"} description={sp.q || sp.status ? undefined : "A notice is issued from a purchase when billed goods are missing."} />
      ) : (
        <TableWrap>
          <Table>
            <THead><TR><TH>GNR no.</TH><TH>Date</TH><TH>Supplier</TH><TH>Bill no.</TH><TH className="text-right">Items</TH><TH className="text-right">Amount</TH><TH>Status</TH><TH /></TR></THead>
            <TBody>
              {rows.map(({ n, supplierName, billNo }) => (
                <TR key={n.id}>
                  <TD className="whitespace-nowrap"><Link href={`/inventory/purchases/${n.purchaseId}`} className="font-medium text-brand-700 hover:underline">{n.code}</Link></TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(n.issuedAt)}</TD>
                  <TD className="font-medium">{supplierName}</TD>
                  <TD>{billNo}</TD>
                  <TD className="text-right tabular">{n.lines.length}</TD>
                  <TD className="text-right font-medium tabular">{money(n.amount)}</TD>
                  <TD><Badge tone={NOTICE_STATUS[n.status].tone}>{NOTICE_STATUS[n.status].label}</Badge></TD>
                  <TD className="text-right"><a href={`/print/gnr/${n.id}`} target="_blank" rel="noreferrer" aria-label={`Print ${n.code}`} title="Print" className={buttonVariants({ variant: "ghost", size: "icon-sm" })}><Printer className="size-4" /></a></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
