import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Printer, TriangleAlert } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getBalances } from "@/lib/accounts";
import { getDoctorAccount, getDoctorSummaries, nextPayoutRange } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { DateRangeFilter } from "@/components/ui/date-range";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { money, cn } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";
import { DoctorPayoutForm, CancelPayoutButton } from "../../accounts-ui";

export const metadata = { title: "Doctor account" };

export default async function DoctorAccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const canPay = hasPermission(user, PERMISSIONS.ACCOUNTS_MANAGE);
  const { id } = await params;
  const sp = await searchParams;
  const from = typeof sp.from === "string" ? sp.from : undefined;
  const to = typeof sp.to === "string" ? sp.to : undefined;

  // With no dates chosen, open on the next period due: from the day after the
  // last payout, one daily / weekly / monthly cycle long.
  if (!from || !to) {
    const summary = (await getDoctorSummaries(user.labId)).find((d) => d.id === id);
    if (!summary) notFound();
    const r = nextPayoutRange(summary.payoutCycle, summary.last?.periodTo ?? null, summary.oldestUnpaid);
    redirect(`/accounts/doctors/${id}?from=${r.from}&to=${r.to}`);
  }

  const [acc, balances, { settings }] = await Promise.all([getDoctorAccount(user.labId, id, from, to), getBalances(user.labId), getLab(user.labId)]);
  if (!acc) notFound();
  const cal = (settings?.calendarSystem as "AD" | "BS") ?? "AD";
  const { doctor } = acc;
  const waitingTotal = acc.waiting.reduce((s, b) => s + b.commission, 0);
  const active = acc.payouts.filter((p) => p.status === "active");
  const last = active[0];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/accounts/doctors" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All doctors</Link>
          <h2 className="text-lg font-semibold">{doctor.name}</h2>
          <p className="text-sm text-muted-foreground">
            {doctor.commissionPercent}% commission · settled {doctor.payoutCycle}
            {last ? <> · last paid {fmtDate(last.paidAt)}, for {fmtDate(last.periodFrom)} – {fmtDate(last.periodTo)}</> : " · never paid"}
          </p>
        </div>
        <DateRangeFilter cal={cal} />
      </div>

      {acc.flagged.length > 0 && (
        <div className="mb-4 rounded-xl border border-red-200 bg-danger-50 p-3 text-sm text-destructive">
          <p className="flex items-center gap-1.5 font-semibold"><TriangleAlert className="size-4" /> Bills changed after their commission was paid</p>
          <ul className="mt-1.5 space-y-0.5">
            {acc.flagged.map((f) => (
              <li key={f.billId}>
                {f.billCode} ({f.patientName}) {f.billStatus === "cancelled" ? "was cancelled" : "changed"}: paid {money(f.paid)} in {f.payoutCode}, now {money(f.now)}.{" "}
                <span className="font-semibold">{f.diff > 0 ? `Overpaid by ${money(f.diff)}` : `Underpaid by ${money(-f.diff)}`}.</span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs">Settle this with the doctor directly; the system does not change their next payout.</p>
        </div>
      )}

      <Card className="mb-4">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Commission to pay</CardTitle>
          <span className="text-sm text-muted-foreground">Bills up to {fmtDate(acc.range.end)} that the patient has paid in full</span>
        </CardHeader>
        <CardContent>
          {acc.payable.length === 0 ? (
            <EmptyState title="Nothing to pay" description={acc.waiting.length ? "Every bill in these dates is waiting on the patient's payment." : "No unpaid referrals up to this date."} />
          ) : (
            <DoctorPayoutForm
              key={`${from}-${to}-${acc.payable.length}`}
              doctorId={doctor.id}
              doctorName={doctor.name}
              from={from}
              to={to}
              balances={balances}
              canPay={canPay}
              bills={acc.payable.map((b) => ({ id: b.id, code: b.code, visitCode: b.visitCode, patientName: b.patientName, date: fmtDate(b.createdAt), net: b.net, percent: b.commissionPercent, commission: b.commission, earlier: b.earlier }))}
            />
          )}
        </CardContent>
      </Card>

      {acc.waiting.length > 0 && (
        <Card className="mb-4">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Waiting on the patient</CardTitle>
            <span className="text-sm text-amber-700 tabular">{money(waitingTotal)}</span>
          </CardHeader>
          <CardContent>
            <TableWrap>
              <Table>
                <THead><TR><TH>Date</TH><TH>Bill</TH><TH>Patient</TH><TH className="text-right">Due</TH><TH className="text-right">Commission</TH></TR></THead>
                <TBody>
                  {acc.waiting.map((b) => (
                    <TR key={b.id}>
                      <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(b.createdAt)}</TD>
                      <TD><Link href={`/visits/${b.visitId}`} className="text-info hover:underline">{b.code}</Link></TD>
                      <TD>{b.patientName}</TD>
                      <TD className="text-right tabular text-destructive">{money(b.dueAmount)}</TD>
                      <TD className="text-right tabular">{money(b.commission)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Payments made</CardTitle></CardHeader>
        <CardContent>
          {acc.payouts.length === 0 ? (
            <EmptyState title="No payments yet" />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Paid on</TH><TH>Payout</TH><TH>For dates</TH><TH className="text-right">Bills</TH><TH>From</TH><TH className="text-right">Amount</TH><TH /></TR></THead>
                <TBody>
                  {acc.payouts.map((p) => (
                    <TR key={p.id} className={cn(p.status === "cancelled" && "opacity-60")}>
                      <TD className="whitespace-nowrap">{fmtDate(p.paidAt)}<span className="block text-xs text-muted-foreground">{p.paidByName}</span></TD>
                      <TD>{p.code}{p.status === "cancelled" && <><Badge tone="danger" className="ml-1.5">Cancelled</Badge><span className="block text-xs text-muted-foreground">{p.cancelReason}</span></>}{p.reference && <span className="block text-xs text-muted-foreground">Ref {p.reference}</span>}</TD>
                      <TD className="whitespace-nowrap">{fmtDate(p.periodFrom)} – {fmtDate(p.periodTo)}</TD>
                      <TD className="text-right tabular">{p.billCount}</TD>
                      <TD>{p.account === "cash" ? "Cash" : "Bank"}</TD>
                      <TD className="text-right font-semibold tabular">{money(p.amount)}</TD>
                      <TD className="whitespace-nowrap text-right">
                        <Link href={`/print/doctor-payout/${p.id}`} target="_blank" className={buttonVariants({ variant: "ghost", size: "sm" })}><Printer className="size-4" /> Statement</Link>
                        {canPay && p.status === "active" && <CancelPayoutButton id={p.id} code={p.code} />}
                      </TD>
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
