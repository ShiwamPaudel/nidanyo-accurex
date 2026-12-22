import { Banknote, CircleMinus, HandCoins, Landmark, BookOpen } from "lucide-react";
import { and, asc, eq, ne } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { getOpenShift, listClosings } from "@/lib/queries/day-close";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { formatMoney, money, cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/datetime";
import { DayCloseForm } from "./day-close-form";

export const metadata = { title: "Close my day" };

const TYPE: Record<string, string> = {
  patient_payment: "Patient payment",
  client_payment: "Client payment",
  refund: "Refund",
  doctor_payout: "Doctor commission",
  supplier_payment: "Supplier payment",
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
};

export default async function DayClosePage() {
  const user = await requirePermission(PERMISSIONS.PAYMENT_RECEIVE);
  const [shift, past, staff, { settings }] = await Promise.all([
    getOpenShift(user.labId, user.id),
    listClosings(user.labId, { userId: user.id, limit: 15 }),
    db.select({ name: users.name }).from(users).where(and(eq(users.labId, user.labId), eq(users.isActive, true), ne(users.id, user.id))).orderBy(asc(users.name)),
    getLab(user.labId),
  ]);
  const currency = settings?.currency ?? "NPR";

  return (
    <>
      <PageHeader
        title="Close my day"
        description={`Money you took in and paid out ${shift.closedBefore ? "since your last closing" : "today"}, from ${fmtDateTime(shift.fromAt)}. Count the cash in your hands and record it.`}
      />
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Cash taken in" value={formatMoney(shift.cashIn, currency)} sub="Payments and dues in cash" icon={Banknote} tone="neutral" />
        <StatCard label="Cash paid out" value={formatMoney(shift.cashOut, currency)} sub="Refunds, expenses, payouts" icon={CircleMinus} tone="warning" />
        <StatCard label="Cash you should have" value={formatMoney(shift.expected, currency)} sub="Taken in less paid out" icon={HandCoins} tone="brand" />
        <StatCard label="Fonepay / QR received" value={formatMoney(shift.bankIn, currency)} sub="Went straight to the bank" icon={Landmark} tone="info" />
      </div>
      {shift.expected < 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
          You paid out {money(-shift.expected)} more than you took in. using cash that was already in the drawer before you started. Enter what you hand over (0 if nothing) and say so in the note.
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {shift.rows.length === 0 ? (
            <EmptyState icon={BookOpen} title="Nothing to close" description="You have not taken in or paid out any money since your last closing." />
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH>Time</TH>
                    <TH>What</TH>
                    <TH>Account</TH>
                    <TH className="text-right">In</TH>
                    <TH className="text-right">Out</TH>
                  </TR>
                </THead>
                <TBody>
                  {shift.rows.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap text-muted-foreground">{fmtDateTime(r.createdAt ?? r.at)}</TD>
                      <TD>
                        <span className="font-medium">{r.party ?? r.category ?? TYPE[r.type] ?? r.type}</span>
                        <span className="block text-xs text-muted-foreground">{[r.party || r.category ? TYPE[r.type] : null, r.refCode, r.type === "transfer" ? ((r.account === "cash") === (r.amount < 0) ? "Cash to bank" : "Bank to cash") : null].filter(Boolean).join(" · ") || null}</span>
                      </TD>
                      <TD>{r.account === "cash" ? "Cash" : "Bank"}</TD>
                      <TD className="text-right tabular text-brand-700">{r.amount > 0 ? money(r.amount) : ""}</TD>
                      <TD className="text-right tabular text-destructive">{r.amount < 0 ? money(-r.amount) : ""}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </div>
        <DayCloseForm expected={shift.expected} canClose={shift.rows.length > 0} staff={staff.map((s) => s.name)} />
      </div>

      <h2 className="mb-2 mt-8 text-sm font-semibold">My earlier closings</h2>
      {past.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">None yet.</p>
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Closed</TH>
                <TH className="text-right">Should have</TH>
                <TH className="text-right">Counted</TH>
                <TH className="text-right">Difference</TH>
                <TH className="text-right">Fonepay / QR</TH>
                <TH>Handed to</TH>
              </TR>
            </THead>
            <TBody>
              {past.rows.map((c) => (
                <TR key={c.id}>
                  <TD className="whitespace-nowrap">{fmtDateTime(c.toAt)}</TD>
                  <TD className="text-right tabular">{money(c.expected)}</TD>
                  <TD className="text-right tabular">{money(c.counted)}</TD>
                  <TD className={cn("text-right tabular", c.difference === 0 ? "text-muted-foreground" : "font-semibold text-destructive")}>{c.difference === 0 ? "—" : `${c.difference > 0 ? "+" : "−"}${money(Math.abs(c.difference))}`}</TD>
                  <TD className="text-right tabular">{money(c.bankIn)}</TD>
                  <TD>{c.handedTo ?? "—"}{c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
