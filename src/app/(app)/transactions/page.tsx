import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Banknote, Download, FileText, FlaskConical } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { referringDoctors } from "@/db/schema";
import { listTransactions, getSalesInRange, getVisitsPerformed } from "@/lib/queries/finance";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { SearchBar } from "@/components/ui/search-bar";
import { DateRangeFilter } from "@/components/ui/date-range";
import { UrlSelect } from "@/components/ui/url-select";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { money, formatMoney } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/datetime";

export const metadata = { title: "Transactions" };

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.TRANSACTIONS_VIEW);
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const view = get("view") === "visits" ? "visits" : "payments";
  const filters = { from: get("from"), to: get("to"), mode: get("mode"), q: get("q"), doctor: get("doctor") };
  const seeCommission = hasPermission(user, PERMISSIONS.ACCOUNTS_VIEW);
  // The headline figure is the day's SALES (bills raised in the range, before
  // discount) — not the money collected. A bill raised today but settled
  // tomorrow is still today's sale, which is what the counter reports.
  const [payments, visits, sales, doctors, { settings }] = await Promise.all([
    view === "payments" ? listTransactions(user.labId, filters) : null,
    view === "visits" ? getVisitsPerformed(user.labId, filters) : null,
    getSalesInRange(user.labId, filters.from, filters.to, filters.doctor),
    db.select({ id: referringDoctors.id, name: referringDoctors.name }).from(referringDoctors).where(eq(referringDoctors.labId, user.labId)).orderBy(asc(referringDoctors.name)),
    getLab(user.labId),
  ]);
  const currency = settings?.currency ?? "NPR";
  const canExport = hasPermission(user, PERMISSIONS.FINANCE_EXPORT);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]).toString();
  const excelUrl = `/api/export/transactions?${qs}`;
  const pdfUrl = `/print/transactions?${qs}`;

  return (
    <>
      <PageHeader
        title="Transactions"
        actions={canExport && (
          <>
            <a href={excelUrl} className={buttonVariants({ variant: "outline" })}><Download className="size-4" /> Export Excel</a>
            <a href={pdfUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><FileText className="size-4" /> Export PDF</a>
          </>
        )}
      />

      <div className="mb-3">
        <FilterTabs param="view" options={[{ value: "payments", label: "Payments" }, { value: "visits", label: "Visits & tests" }]} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBar placeholder={view === "visits" ? "Search visit, bill or patient…" : "Search receipt, bill or patient…"} />
        <UrlSelect param="doctor" label="Referred by" options={[{ value: "all", label: "All referrers" }, { value: "walkin", label: "Self / walk-in" }, ...doctors.map((d) => ({ value: d.id, label: d.name }))]} />
        <DateRangeFilter cal={(settings?.calendarSystem as "AD" | "BS") ?? "AD"} />
      </div>

      {view === "payments" && payments && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Gross sales (range)</p><p className="text-lg font-bold text-brand-700 tabular sm:text-2xl">{formatMoney(sales.totals.gross, currency)}</p></CardContent></Card>
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Collected</p><p className="text-lg font-bold tabular sm:text-2xl">{formatMoney(payments.total, currency)}</p></CardContent></Card>
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Transactions</p><p className="text-lg font-bold tabular sm:text-2xl">{payments.rows.length}</p></CardContent></Card>
          </div>
          {payments.rows.length === 0 ? (
            <EmptyState icon={Banknote} title="No transactions" description="Adjust the date range or filters to see payments." />
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH>Receipt</TH>
                    <TH>Date</TH>
                    <TH>Patient</TH>
                    <TH>Referred by</TH>
                    <TH>Bill</TH>
                    <TH>Mode</TH>
                    <TH>Type</TH>
                    <TH>Received by</TH>
                    <TH className="text-right">Amount</TH>
                  </TR>
                </THead>
                <TBody>
                  {payments.rows.map((r) => (
                    <TR key={r.id}>
                      <TD className="font-medium">{r.code}</TD>
                      <TD className="text-muted-foreground">{fmtDateTime(r.paidAt)}</TD>
                      <TD>{r.patientName}</TD>
                      <TD className="text-muted-foreground">{r.referredBy ?? "Walk-in"}</TD>
                      <TD className="text-muted-foreground">{r.billCode}</TD>
                      <TD>{r.mode}</TD>
                      <TD>{r.kind === "refund" ? <Badge tone="danger">Refund</Badge> : r.kind === "due_collection" ? <Badge tone="info">Due</Badge> : <Badge tone="neutral">Payment</Badge>}</TD>
                      <TD className="text-muted-foreground">{r.receivedByName ?? "—"}</TD>
                      <TD className={`text-right tabular font-medium ${r.kind === "refund" ? "text-destructive" : ""}`}>{r.kind === "refund" ? "-" : ""}{money(r.amount)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </>
      )}

      {view === "visits" && visits && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Visits</p><p className="text-lg font-bold tabular sm:text-2xl">{visits.totals.visits}</p></CardContent></Card>
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Tests & profiles</p><p className="text-lg font-bold tabular sm:text-2xl">{visits.totals.tests}</p></CardContent></Card>
            <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Net billed</p><p className="text-lg font-bold text-brand-700 tabular sm:text-2xl">{formatMoney(visits.totals.net, currency)}</p></CardContent></Card>
            {seeCommission ? (
              <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Doctor commission</p><p className="text-lg font-bold tabular sm:text-2xl">{formatMoney(visits.totals.commission, currency)}</p></CardContent></Card>
            ) : (
              <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Still due</p><p className="text-lg font-bold text-destructive tabular sm:text-2xl">{formatMoney(visits.totals.due, currency)}</p></CardContent></Card>
            )}
          </div>
          {visits.rows.length === 0 ? (
            <EmptyState icon={FlaskConical} title="No visits" description="No patients were seen on these dates with these filters." />
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH>Date</TH>
                    <TH>Visit</TH>
                    <TH>Patient</TH>
                    <TH>Referred by</TH>
                    <TH>Tests</TH>
                    <TH className="text-right">Net billed</TH>
                    <TH className="text-right">Due</TH>
                    {seeCommission && <TH className="text-right">Commission</TH>}
                  </TR>
                </THead>
                <TBody>
                  {visits.rows.map((r) => (
                    <TR key={r.visitId}>
                      <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(r.visitDate)}</TD>
                      <TD className="whitespace-nowrap"><Link href={`/visits/${r.visitId}`} className="font-medium text-info hover:underline">{r.visitCode}</Link>{r.billCode && <span className="block text-xs text-muted-foreground">{r.billCode}</span>}</TD>
                      <TD>{r.patientName}</TD>
                      <TD className="text-muted-foreground">{r.referrer}</TD>
                      <TD className="max-w-[320px] text-sm">{r.tests.join(", ") || "—"}</TD>
                      <TD className="text-right tabular">{money(r.net)}</TD>
                      <TD className={`text-right tabular ${(r.due ?? 0) > 0 ? "text-destructive" : "text-muted-foreground"}`}>{(r.due ?? 0) > 0 ? money(r.due ?? 0) : "—"}</TD>
                      {seeCommission && (
                        <TD className="whitespace-nowrap text-right tabular">
                          {r.commission > 0 ? <>{money(r.commission)}<span className="block text-xs text-muted-foreground">{r.commissionPaid ? "Paid" : (r.due ?? 0) > 0 ? "Waiting on patient" : "To pay"}</span></> : <span className="text-muted-foreground">—</span>}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </>
      )}
    </>
  );
}
