import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getPurchase } from "@/lib/queries/inventory";
import { GENERAL_USE, NOTICE_STATUS, REASON_LABEL, fmtQty } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { fmtDate, fmtDateTime } from "@/lib/datetime";
import { money } from "@/lib/utils";
import { PurchaseStatus } from "../purchase-status";
import { CancelPurchaseButton, CloseNoticeButton, IssueNoticeButton, ReceiveMissingButton } from "./purchase-actions";

export const metadata = { title: "Purchase" };

const Info = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-sm font-medium">{children}</dd></div>
);

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const { id } = await params;
  const [data, { settings }] = await Promise.all([getPurchase(user.labId, id), getLab(user.labId)]);
  if (!data) notFound();
  const { purchase: p, supplier, lines, notices } = data;
  const open = notices.find((n) => n.status === "open") ?? null;
  const pending = lines.filter((l) => l.missing > 0).map((l) => ({ id: l.id, itemName: l.itemName, unit: l.unit, missing: l.missing }));
  const showMissing = p.status !== "cancelled" && lines.some((l) => l.billedQty > l.receivedQty);
  const credited = notices.filter((n) => n.status === "credited").reduce((s, n) => s + n.amount, 0);
  const owed = Math.max(0, Math.round((p.total - credited - p.paidAmount) * 100) / 100);
  const canAccounts = hasPermission(user, PERMISSIONS.ACCOUNTS_VIEW);

  return (
    <>
      <Link href="/inventory/purchases" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground max-lg:hidden hover:text-foreground"><ArrowLeft className="size-4" /> Purchases</Link>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold">{p.code}</h2>
        <PurchaseStatus status={p.status} notice={open ?? notices.find((n) => n.status === "credited") ?? null} />
        {canManage && (
          <div className="ml-auto flex flex-wrap gap-2">
            {p.status !== "cancelled" && data.untouched && p.paidAmount <= 0 && <CancelPurchaseButton id={p.id} code={p.code} />}
            {p.status === "short" && !open && <IssueNoticeButton purchaseId={p.id} />}
          </div>
        )}
      </div>

      <Card className="mb-4">
        <CardContent className="pt-5">
          <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <Info label="Supplier">{supplier.name}</Info>
            <Info label="Bill no.">{p.billNo}</Info>
            <Info label="Bill date">{fmtDate(p.billDate)}</Info>
            <Info label="Received on">{fmtDate(p.receivedAt)}</Info>
            <Info label="Entered by">{p.receivedByName ?? "—"}</Info>
            {p.notes && <Info label="Remarks">{p.notes}</Info>}
            {p.cancelReason && <Info label="Cancelled because">{p.cancelReason}</Info>}
          </dl>
        </CardContent>
      </Card>

      <TableWrap>
        <Table>
          <THead>
            <TR><TH>Item</TH><TH>Machine</TH><TH>Lot no.</TH><TH>Expiry</TH><TH className="text-right">Billed</TH><TH className="text-right">Received</TH>{showMissing && <TH className="text-right">Missing</TH>}<TH className="text-right">Rate</TH><TH className="text-right">Amount</TH></TR>
          </THead>
          <TBody>
            {lines.map((l) => (
              <TR key={l.id}>
                <TD><span className="font-medium">{l.itemName}</span>{l.packSize && <span className="block text-xs text-muted-foreground">{l.packSize}</span>}</TD>
                <TD className="text-muted-foreground">{l.machineName ?? GENERAL_USE}</TD>
                <TD className="font-mono text-[13px]">{l.lotNo ?? "—"}</TD>
                <TD className="whitespace-nowrap">{l.expiryDate ? fmtDate(l.expiryDate, "AD") : l.receivedQty > 0 ? "No expiry" : "—"}</TD>
                <TD className="whitespace-nowrap text-right tabular">{fmtQty(l.billedQty)} {l.unit}</TD>
                <TD className="whitespace-nowrap text-right tabular">{fmtQty(l.receivedQty)}{l.laterQty > 0 && <span className="block text-xs text-brand-700">+{fmtQty(l.laterQty)} later</span>}</TD>
                {showMissing && (
                  <TD className="whitespace-nowrap text-right tabular">
                    {l.billedQty > l.receivedQty ? (
                      <><span className={p.status === "short" && l.missing > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{fmtQty(l.missing)}</span><span className="block text-xs text-muted-foreground">{l.shortReason ? REASON_LABEL[l.shortReason] : ""}{l.remark ? `: ${l.remark}` : ""}</span></>
                    ) : "—"}
                  </TD>
                )}
                <TD className="text-right tabular">{money(l.rate)}</TD>
                <TD className="text-right font-medium tabular">{money(l.billedQty * l.rate)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </TableWrap>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {notices.map((n) => (
            <Card key={n.id}>
              <CardHeader className="flex-row flex-wrap items-center gap-3 pb-3">
                <CardTitle>{n.code}</CardTitle>
                <Badge tone={NOTICE_STATUS[n.status].tone}>{NOTICE_STATUS[n.status].label}</Badge>
                <span className="text-sm text-muted-foreground">{fmtDateTime(n.issuedAt)}{n.issuedByName ? ` · ${n.issuedByName}` : ""}</span>
                <a href={`/print/gnr/${n.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm", className: "ml-auto" })}><Printer className="size-4" /> Print</a>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <ul className="space-y-1">
                  {n.lines.map((l) => <li key={l.purchaseItemId} className="flex justify-between gap-3"><span>{l.itemName} <span className="text-muted-foreground">({REASON_LABEL[l.reason]})</span></span><span className="shrink-0 font-medium tabular">{fmtQty(l.shortQty)} {l.unit}</span></li>)}
                </ul>
                {n.closedAt && <p className="text-muted-foreground">Closed {fmtDateTime(n.closedAt)}{n.closedByName ? ` · ${n.closedByName}` : ""}{n.closingNote ? ` · ${n.closingNote}` : ""}</p>}
                {canManage && n.status === "open" && (
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    <ReceiveMissingButton noticeId={n.id} code={n.code} lines={pending} />
                    <CloseNoticeButton noticeId={n.id} how="credited" />
                    <CloseNoticeButton noticeId={n.id} how="cancelled" />
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
        <Card className="self-start">
          <CardContent className="space-y-2 pt-5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Amount</span><span className="tabular">{money(p.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="tabular">{money(p.discount)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">VAT</span><span className="tabular">{money(p.vat)}</span></div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold"><span>Bill total</span><span className="tabular">{settings?.currency ?? "NPR"} {money(p.total)}</span></div>
            {p.status !== "cancelled" && (
              <>
                {credited > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Credit notes</span><span className="tabular">− {money(credited)}</span></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Paid to supplier</span><span className="tabular">{money(p.paidAmount)}</span></div>
                <div className={`flex justify-between font-semibold ${owed > 0 ? "text-destructive" : "text-brand-700"}`}><span>{owed > 0 ? "Owed" : "Fully paid"}</span><span className="tabular">{money(owed)}</span></div>
                {canAccounts && owed > 0 && <Link href={`/accounts/suppliers/${supplier.id}`} className="block pt-1 text-right text-sm font-medium text-info hover:underline">Pay in Accounts →</Link>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
