import { SHOW_PATIENT_PORTAL } from "@/lib/features";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Wallet, ReceiptText, TrendingUp, ShieldCheck, Printer, Phone, Mail, MapPin, User, Tags } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getClient, CLIENT_TYPE_LABEL } from "@/lib/queries/clients";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { StatusChip } from "@/components/ui/status-chip";
import { formatMoney, money } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/datetime";
import { ClientFormButton, ClientPaymentButton, GenerateInvoicesButton } from "../client-forms";

export const metadata = { title: "Client account" };

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.CLIENT_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.CLIENT_MANAGE);
  const { id } = await params;
  const [data, { settings }] = await Promise.all([getClient(user.labId, id), getLab(user.labId)]);
  if (!data) notFound();
  const { client: c, bills, invoices, payments, stats } = data;
  const cur = settings?.currency ?? "NPR";
  const usedPct = c.creditLimit > 0 ? Math.min(100, Math.round((stats.outstanding / c.creditLimit) * 100)) : 0;

  return (
    <>
      <PageHeader
        title={c.name}
        description={`${c.code} · ${CLIENT_TYPE_LABEL[c.type] ?? c.type} · ${c.priceListName ?? "Standard"}${c.discountPercent > 0 ? ` (–${c.discountPercent}%)` : ""} · ${c.paymentTermsDays}-day terms`}
        actions={
          <>
            <Link href="/clients" className={buttonVariants({ variant: "outline", className: "max-lg:hidden" })}><ArrowLeft className="size-4" /> All clients</Link>
            <Link href={`/clients/${c.id}/rates`} className={buttonVariants({ variant: "outline" })}><Tags className="size-4" /> Rate card</Link>
            {canManage && (
              <>
                <ClientFormButton
                  client={{
                    id: c.id,
                    name: c.name,
                    type: c.type,
                    contactPerson: c.contactPerson ?? "",
                    phone: c.phone ?? "",
                    email: c.email ?? "",
                    address: c.address ?? "",
                    priceListName: c.priceListName ?? "",
                    discountPercent: c.discountPercent,
                    creditLimit: c.creditLimit,
                    paymentTermsDays: c.paymentTermsDays,
                    portalStatus: c.portalStatus,
                    isActive: c.isActive,
                  }}
                />
                <GenerateInvoicesButton clientId={c.id} label="Invoice" />
                <ClientPaymentButton clientId={c.id} outstanding={stats.outstanding} invoices={invoices.map((i) => ({ id: i.id, code: i.code, balance: i.balance }))} />
              </>
            )}
          </>
        }
      />

      <div className={`mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 ${SHOW_PATIENT_PORTAL ? "xl:grid-cols-4" : "max-sm:[&>:last-child]:col-span-2 sm:grid-cols-3"}`}>
        <StatCard label="Outstanding" value={formatMoney(stats.outstanding, cur)} sub={c.creditLimit > 0 ? `${usedPct}% of ${money(c.creditLimit)} limit` : "No credit limit"} icon={Wallet} tone={c.creditLimit > 0 && stats.outstanding > c.creditLimit ? "danger" : "warning"} />
        <StatCard label="Billed this month" value={formatMoney(stats.month, cur)} sub={`${stats.monthVisits} visits`} icon={ReceiptText} tone="info" />
        <StatCard label="Lifetime billing" value={formatMoney(stats.lifetime, cur)} icon={TrendingUp} />
        {SHOW_PATIENT_PORTAL && <StatCard label="Results portal" value={c.portalStatus === "active" ? "Active" : c.portalStatus === "invited" ? "Invited" : "Not set up"} sub="reports available to the client online" icon={ShieldCheck} tone="neutral" />}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Recent visits billed to this client</CardTitle></CardHeader>
            <CardContent>
              {bills.length === 0 ? (
                <p className="text-sm text-muted-foreground">No visits yet.</p>
              ) : (
                <TableWrap className="border-0 shadow-none">
                  <Table>
                    <THead><TR><TH>Visit</TH><TH>Patient</TH><TH>Date</TH><TH className="text-right">Amount</TH><TH className="text-right">Due</TH><TH>Status</TH></TR></THead>
                    <TBody>
                      {bills.map((b) => (
                        <TR key={b.billId}>
                          <TD><Link href={`/visits/${b.visitId}`} className="font-medium text-info hover:underline">{b.visitCode}</Link><span className="block text-xs text-muted-foreground">{b.billCode}</span></TD>
                          <TD>{b.patientName}<span className="block text-xs text-muted-foreground">{b.patientCode}</span></TD>
                          <TD className="text-muted-foreground">{fmtDate(b.createdAt)}</TD>
                          <TD className="text-right tabular">{money(b.grandTotal)}</TD>
                          <TD className={`text-right tabular ${b.dueAmount > 0 ? "font-semibold text-destructive" : ""}`}>{money(b.dueAmount)}</TD>
                          <TD>{b.status === "cancelled" ? <Badge tone="neutral">Cancelled</Badge> : <StatusChip status={b.paymentStatus} />}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </TableWrap>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Contact</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="flex items-center gap-2"><User className="size-4 text-muted-foreground" /> {c.contactPerson ?? "—"}</p>
              <p className="flex items-center gap-2"><Phone className="size-4 text-muted-foreground" /> {c.phone ?? "—"}</p>
              <p className="flex items-center gap-2"><Mail className="size-4 text-muted-foreground" /> {c.email ?? "—"}</p>
              <p className="flex items-center gap-2"><MapPin className="size-4 text-muted-foreground" /> {c.address ?? "—"}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Invoices</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {invoices.length === 0 && <p className="text-sm text-muted-foreground">No invoices yet.</p>}
              {invoices.map((i) => (
                <div key={i.id} className="flex items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm last:border-0">
                  <div>
                    <p className="font-medium">{i.code}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(i.periodStart)} – {fmtDate(i.periodEnd)} · {i.billCount} bills · due {fmtDate(i.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <div>
                      <p className="tabular font-semibold">{money(i.amount)}</p>
                      {i.balance > 0 ? (
                        <Badge tone={new Date(i.dueDate) < new Date() ? "danger" : "warning"}>{new Date(i.dueDate) < new Date() ? "Overdue" : "Open"} · {money(i.balance)}</Badge>
                      ) : (
                        <Badge tone="success">Paid</Badge>
                      )}
                    </div>
                    <a href={`/print/invoice/${i.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Print invoice"><Printer className="size-4" /></a>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Payments received</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {payments.length === 0 && <p className="text-sm text-muted-foreground">No payments yet.</p>}
              {payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between border-b border-border/60 pb-2 text-sm last:border-0">
                  <div>
                    <p className="font-medium">{p.mode}{p.reference ? ` · ${p.reference}` : ""}</p>
                    <p className="text-xs text-muted-foreground">{fmtDateTime(p.paidAt)} · {p.receivedByName ?? ""}</p>
                  </div>
                  <span className="tabular font-semibold text-brand-700">{money(p.amount)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
