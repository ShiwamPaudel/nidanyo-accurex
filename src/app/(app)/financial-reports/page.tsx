import { FileText, Download, TrendingUp, Wallet } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import Link from "next/link";
import { getEodSummary, getTestRevenue, getOutstandingDuesTotal, getReferrerSummary } from "@/lib/queries/finance";
import { getExpensesByCategory, getPayoutTotals } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { DateRangeFilter } from "@/components/ui/date-range";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatCard } from "@/components/dashboard/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { money, formatMoney } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Financial Reports" };

export default async function FinancialReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.FINANCE_REPORTS_VIEW);
  const sp = await searchParams;
  const from = typeof sp.from === "string" ? sp.from : undefined;
  const to = typeof sp.to === "string" ? sp.to : undefined;
  const seeAccounts = hasPermission(user, PERMISSIONS.ACCOUNTS_VIEW);
  const [eod, testRev, outstanding, { settings }, referrers, paidOut, expenses] = await Promise.all([
    getEodSummary(user.labId, from, to),
    getTestRevenue(user.labId, from, to),
    getOutstandingDuesTotal(user.labId),
    getLab(user.labId),
    getReferrerSummary(user.labId, from, to),
    seeAccounts ? getPayoutTotals(user.labId, from, to) : null,
    seeAccounts ? getExpensesByCategory(user.labId, from, to) : [],
  ]);
  const currency = settings?.currency ?? "NPR";
  const canExport = hasPermission(user, PERMISSIONS.FINANCE_EXPORT);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]).toString();
  const excelUrl = `/api/export/transactions?${qs}`;
  const pdfUrl = `/print/transactions?${qs}`;
  const rangeLabel = `${fmtDate(eod.range.start)} – ${fmtDate(eod.range.end)}`;

  return (
    <>
      <PageHeader
        title="Financial Reports"
        description={rangeLabel}
        actions={canExport && (
          <>
            <a href={excelUrl} className={buttonVariants({ variant: "outline" })}><Download className="size-4" /> Export Excel</a>
            <a href={pdfUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><FileText className="size-4" /> Export PDF</a>
          </>
        )}
      />

      <div className="mb-4"><DateRangeFilter cal={(settings?.calendarSystem as "AD" | "BS") ?? "AD"} /></div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Total billed" value={formatMoney(eod.billed, currency)} sub={`${eod.billCount} bills`} icon={TrendingUp} tone="brand" />
        <StatCard label="Net collected" value={formatMoney(eod.net, currency)} sub={`Refunds ${money(eod.refunded)}`} icon={Wallet} tone="info" />
        <StatCard label="Due generated" value={formatMoney(eod.dueGenerated, currency)} tone="warning" />
        <StatCard label="Due collected" value={formatMoney(eod.dueCollected, currency)} tone="brand" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>EOD breakdown</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Cash collected" value={money(eod.cash)} />
            <Row label="Fonepay / QR (bank)" value={money(eod.bank)} />
            <Row label="Discounts given" value={money(eod.discount)} />
            <Row label="Refunds" value={money(eod.refunded)} />
            <Row label="Cancelled bills" value={`${eod.cancelledCount} · ${money(eod.cancelledAmount)}`} />
            <div className="flex items-center justify-between border-t border-border pt-2 text-base font-semibold">
              <span>Net collection</span><span className="tabular text-brand-700">{money(eod.net)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Collection by mode</CardTitle></CardHeader>
          <CardContent>
            {eod.byMode.length === 0 ? <EmptyState title="No collection" description="Nothing collected in this range." /> : (
              <div className="space-y-2 text-sm">
                {eod.byMode.map((m) => <Row key={m.mode} label={m.mode} value={money(m.total)} />)}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Collection by user</CardTitle></CardHeader>
          <CardContent>
            {eod.byUser.length === 0 ? <EmptyState title="No collection" description="No user collections in this range." /> : (
              <div className="space-y-2 text-sm">
                {eod.byUser.map((u) => (
                  <div key={u.user} className="flex items-center justify-between">
                    <span className="text-muted-foreground">{u.user} <span className="text-xs">({u.count})</span></span>
                    <span className="font-medium tabular">{money(u.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Test-wise revenue & frequency</CardTitle></CardHeader>
          <CardContent>
            {testRev.length === 0 ? <EmptyState title="No tests" description="No tests ordered in this range." /> : (
              <TableWrap>
                <Table>
                  <THead><TR><TH>Test / Profile</TH><TH>Type</TH><TH className="text-right">Times</TH><TH className="text-right">Revenue</TH></TR></THead>
                  <TBody>
                    {testRev.slice(0, 20).map((t) => (
                      <TR key={`${t.kind}-${t.name}`}>
                        <TD className="font-medium">{t.name}</TD>
                        <TD className="text-muted-foreground">{t.kind === "group" ? "Profile" : "Test"}</TD>
                        <TD className="text-right tabular">{t.count}</TD>
                        <TD className="text-right tabular">{money(t.revenue)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Outstanding dues</CardTitle></CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-destructive tabular">{formatMoney(outstanding.total, currency)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{outstanding.count} unpaid / partially paid bills (all time)</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>By referrer</CardTitle></CardHeader>
          <CardContent>
            {referrers.length === 0 ? <EmptyState title="No bills" description="No bills raised in this range." /> : (
              <TableWrap>
                <Table>
                  <THead><TR><TH>Referred by</TH><TH className="text-right">Visits</TH><TH className="text-right">Net billed</TH>{seeAccounts && <TH className="text-right">Commission</TH>}</TR></THead>
                  <TBody>
                    {referrers.map((r) => (
                      <TR key={r.name}>
                        <TD className="font-medium">{r.doctorId ? <Link href={`/transactions?view=visits&doctor=${r.doctorId}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`} className="text-info hover:underline">{r.name}</Link> : r.name}</TD>
                        <TD className="text-right tabular">{r.visits}</TD>
                        <TD className="text-right tabular">{money(r.net)}</TD>
                        {seeAccounts && <TD className="text-right tabular">{r.commission > 0 ? money(r.commission) : "—"}</TD>}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            )}
          </CardContent>
        </Card>

        {paidOut && (
          <Card>
            <CardHeader><CardTitle>Money paid out</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Doctor commissions" value={money(paidOut.doctors)} />
              <Row label="Suppliers" value={money(paidOut.suppliers)} />
              <Row label="Expenses" value={money(paidOut.expenses)} />
              {expenses.map((x) => <div key={x.category} className="flex items-center justify-between pl-3 text-xs"><span className="text-muted-foreground">{x.category}</span><span className="tabular">{money(x.total)}</span></div>)}
              <Row label="Refunds on cancelled bills" value={money(paidOut.refunds)} />
              {paidOut.income > 0 && <Row label="Other income" value={money(paidOut.income)} />}
              <Link href="/accounts" className="block pt-1 text-right text-sm font-medium text-info hover:underline">Cash & Bank →</Link>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between"><span className="text-muted-foreground">{label}</span><span className="font-medium tabular">{value}</span></div>;
}
