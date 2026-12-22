import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getBalances } from "@/lib/accounts";
import { getSupplierAccount, ymdOf } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { money, formatMoney, cn } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";
import { SupplierPayButton, CancelSupplierPaymentButton } from "../../accounts-ui";

export const metadata = { title: "Supplier account" };

export default async function SupplierAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const canPay = hasPermission(user, PERMISSIONS.ACCOUNTS_MANAGE);
  const { id } = await params;
  const [acc, balances, { settings }] = await Promise.all([getSupplierAccount(user.labId, id), getBalances(user.labId), getLab(user.labId)]);
  if (!acc) notFound();
  const currency = settings?.currency ?? "NPR";
  const cal = (settings?.calendarSystem as "AD" | "BS") ?? "AD";
  const today = ymdOf(new Date());
  const owedBills = acc.purchases.filter((p) => p.owed > 0).map((p) => ({ id: p.id, label: `Bill ${p.billNo} (${fmtDate(p.billDate)})`, owed: p.owed }));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/accounts/suppliers" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All suppliers</Link>
          <h2 className="text-lg font-semibold">{acc.supplier.name}</h2>
          <p className="text-sm text-muted-foreground">Owed: <span className={cn("font-semibold tabular", acc.owed > 0 ? "text-destructive" : "text-brand-700")}>{formatMoney(acc.owed, currency)}</span></p>
        </div>
        {canPay && <SupplierPayButton supplierId={acc.supplier.id} supplierName={acc.supplier.name} bills={owedBills} balances={balances} cal={cal} today={today} />}
      </div>

      <Card className="mb-4">
        <CardHeader><CardTitle>Purchase bills</CardTitle></CardHeader>
        <CardContent>
          {acc.purchases.length === 0 ? (
            <EmptyState title="No purchases" description="Purchases are entered in Inventory → Purchases." />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Bill date</TH><TH>Bill no.</TH><TH className="text-right">Total</TH><TH className="text-right">Credit notes</TH><TH className="text-right">Paid</TH><TH className="text-right">Owed</TH>{canPay && <TH />}</TR></THead>
                <TBody>
                  {acc.purchases.map((p) => (
                    <TR key={p.id} className={cn(p.status === "cancelled" && "opacity-60")}>
                      <TD className="whitespace-nowrap">{fmtDate(p.billDate)}</TD>
                      <TD><Link href={`/inventory/purchases/${p.id}`} className="text-info hover:underline">{p.billNo}</Link><span className="block text-xs text-muted-foreground">{p.code}</span>{p.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}</TD>
                      <TD className="text-right tabular">{money(p.total)}</TD>
                      <TD className="text-right tabular text-muted-foreground">{p.credited > 0 ? money(p.credited) : "—"}</TD>
                      <TD className="text-right tabular">{money(p.paidAmount)}</TD>
                      <TD className="text-right font-semibold tabular">{p.status === "cancelled" ? "—" : p.owed > 0 ? <span className="text-destructive">{money(p.owed)}</span> : <Badge tone="success">Paid</Badge>}</TD>
                      {canPay && <TD className="text-right">{p.owed > 0 && <SupplierPayButton small supplierId={acc.supplier.id} supplierName={acc.supplier.name} bills={owedBills} balances={balances} cal={cal} today={today} presetId={p.id} />}</TD>}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Payments made</CardTitle></CardHeader>
        <CardContent>
          {acc.payments.length === 0 ? (
            <EmptyState title="No payments yet" />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Paid on</TH><TH>Payment</TH><TH>Bills</TH><TH>From</TH><TH className="text-right">Amount</TH>{canPay && <TH />}</TR></THead>
                <TBody>
                  {acc.payments.map((p) => (
                    <TR key={p.code} className={cn(p.status === "cancelled" && "opacity-60")}>
                      <TD className="whitespace-nowrap">{fmtDate(p.paidAt)}<span className="block text-xs text-muted-foreground">{p.paidByName}</span></TD>
                      <TD>{p.code}{p.reference && <span className="block text-xs text-muted-foreground">Ref {p.reference}</span>}{p.status === "cancelled" && <><Badge tone="danger" className="ml-1.5">Cancelled</Badge><span className="block text-xs text-muted-foreground">{p.cancelReason}</span></>}</TD>
                      <TD className="text-sm">{p.parts.map((x) => `${x.billNo}${p.parts.length > 1 ? ` (${money(x.amount)})` : ""}`).join(", ")}</TD>
                      <TD>{p.account === "cash" ? "Cash" : "Bank"}</TD>
                      <TD className="text-right font-semibold tabular">{money(p.amount)}</TD>
                      {canPay && <TD className="text-right">{p.status === "active" && <CancelSupplierPaymentButton code={p.code} />}</TD>}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </CardContent>
      </Card>
    </>
  );
}
