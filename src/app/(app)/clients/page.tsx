import { SHOW_PATIENT_PORTAL } from "@/lib/features";
import Link from "next/link";
import { Building2, TestTube, Wallet, CalendarClock, AlertTriangle, Check } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listClients, CLIENT_TYPE_LABEL } from "@/lib/queries/clients";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { formatMoney, money } from "@/lib/utils";
import { ClientFormButton, GenerateInvoicesButton } from "./client-forms";

export const metadata = { title: "Client Accounts" };

export default async function ClientsPage() {
  const user = await requirePermission(PERMISSIONS.CLIENT_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.CLIENT_MANAGE);
  const [{ rows, stats }, { settings }] = await Promise.all([listClients(user.labId), getLab(user.labId)]);
  const cur = settings?.currency ?? "NPR";
  const typeSummary = Object.entries(stats.byType)
    .map(([t, n]) => `${n} ${CLIENT_TYPE_LABEL[t]?.toLowerCase() ?? t}${n === 1 ? "" : "s"}`)
    .join(" · ");

  return (
    <>
      <PageHeader
        title="Client Accounts"
        actions={
          canManage && (
            <>
              <GenerateInvoicesButton />
              <ClientFormButton />
            </>
          )
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Active clients" value={stats.active} sub={typeSummary || "No clients yet"} icon={Building2} />
        <StatCard label="Samples this month" value={stats.monthSamples.toLocaleString("en-IN")} sub="from client accounts" icon={TestTube} tone="info" />
        <StatCard label="Outstanding" value={formatMoney(stats.outstanding, cur)} sub="across all clients" icon={Wallet} tone="danger" />
        <StatCard label="Invoices due this week" value={stats.invoicesDueSoon} sub={formatMoney(stats.invoicesDueSoonAmount, cur)} icon={CalendarClock} tone="warning" />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Building2} title="No client accounts yet" description="Add the hospitals and clinics that send you samples." action={canManage ? <ClientFormButton /> : undefined} />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Client</TH>
                <TH>Type</TH>
                <TH>Price list</TH>
                <TH className="text-right">Credit limit</TH>
                <TH className="text-right">This month</TH>
                <TH className="text-right">Outstanding</TH>
                {SHOW_PATIENT_PORTAL && <TH>Portal</TH>}
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id} className={c.isActive ? "" : "opacity-60"}>
                  <TD>
                    <Link href={`/clients/${c.id}`} className="font-semibold text-foreground hover:text-brand-700 hover:underline">{c.name}</Link>
                    <span className="block text-xs text-muted-foreground">{c.code}{c.contactPerson ? ` · ${c.contactPerson}` : ""}</span>
                  </TD>
                  <TD>{CLIENT_TYPE_LABEL[c.type] ?? c.type}</TD>
                  <TD><Link href={`/clients/${c.id}/rates`} className="hover:text-brand-700 hover:underline">{c.priceListName ?? "Standard"}{c.discountPercent > 0 && !(c.priceListName ?? "").includes("%") && <span className="text-muted-foreground"> (–{c.discountPercent}%)</span>}</Link></TD>
                  <TD className="text-right tabular">{money(c.creditLimit)}</TD>
                  <TD className="text-right tabular">{money(c.monthBilled)}<span className="block text-xs text-muted-foreground">{c.monthVisits} visits</span></TD>
                  <TD className={`text-right tabular font-semibold ${c.outstanding > 0 ? "text-destructive" : ""}`}>{money(c.outstanding)}</TD>
                  {SHOW_PATIENT_PORTAL && (
                  <TD>
                    {c.portalStatus === "active" ? <Badge tone="brand"><Check className="size-3" /> Active</Badge> : c.portalStatus === "invited" ? <Badge tone="neutral">Invited</Badge> : <span className="text-xs text-muted-foreground">—</span>}
                  </TD>
                  )}
                  <TD>
                    {!c.isActive ? (
                      <Badge tone="neutral">Inactive</Badge>
                    ) : c.overLimit ? (
                      <Badge tone="danger"><AlertTriangle className="size-3" /> Over limit</Badge>
                    ) : (
                      <Badge tone="brand">Within limit</Badge>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
