import Link from "next/link";
import { Banknote, Landmark, BookOpen } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { cashBook, type CashBookType } from "@/db/schema";
import { getBalances } from "@/lib/accounts";
import { getCashBook, getExpenseCategories, ymdOf } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { DateRangeFilter } from "@/components/ui/date-range";
import { UrlSelect } from "@/components/ui/url-select";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/dashboard/stat-card";
import { money, formatMoney, cn } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/datetime";
import { CashEntryButton, TransferButton, CountButton, VoidEntryButton } from "./accounts-ui";

export const metadata = { title: "Cash & Bank" };

const TYPE_LABEL: Record<CashBookType, { label: string; tone: "neutral" | "brand" | "success" | "danger" | "warning" | "info" }> = {
  patient_payment: { label: "Patient", tone: "brand" },
  client_payment: { label: "Client", tone: "brand" },
  refund: { label: "Refund", tone: "danger" },
  doctor_payout: { label: "Doctor", tone: "info" },
  supplier_payment: { label: "Supplier", tone: "info" },
  expense: { label: "Expense", tone: "warning" },
  income: { label: "Income", tone: "success" },
  transfer: { label: "Transfer", tone: "neutral" },
  opening: { label: "Opening", tone: "neutral" },
  adjustment: { label: "Adjustment", tone: "danger" },
};
const MANUAL: CashBookType[] = ["expense", "income", "opening", "adjustment", "transfer"];

export default async function CashBankPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.ACCOUNTS_MANAGE);
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const [balances, book, categories, openings, { settings }] = await Promise.all([
    getBalances(user.labId),
    getCashBook(user.labId, { from: get("from"), to: get("to"), account: get("account"), type: get("type") }),
    getExpenseCategories(user.labId),
    db.select({ account: cashBook.account }).from(cashBook).where(and(eq(cashBook.labId, user.labId), eq(cashBook.type, "opening"), eq(cashBook.status, "active"))),
    getLab(user.labId),
  ]);
  const currency = settings?.currency ?? "NPR";
  const cal = (settings?.calendarSystem as "AD" | "BS") ?? "AD";
  const today = ymdOf(new Date());
  const missingOpening = (["cash", "bank"] as const).filter((a) => !openings.some((o) => o.account === a));
  const sameDay = ymdOf(book.range.start) === ymdOf(book.range.end);

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <StatCard label="Cash in drawer" value={formatMoney(balances.cash, currency)} sub="Should match the cash you count" icon={Banknote} tone="brand" />
        <StatCard label="Bank" value={formatMoney(balances.bank, currency)} sub="Fonepay / QR and transfers" icon={Landmark} tone="info" />
      </div>

      {canManage && (
        <div className="mt-4 flex flex-wrap gap-2 max-sm:[&>*]:flex-1">
          <CashEntryButton kind="expense" balances={balances} categories={categories} cal={cal} today={today} />
          <CashEntryButton kind="income" balances={balances} categories={categories} cal={cal} today={today} />
          <TransferButton balances={balances} cal={cal} today={today} />
          <CountButton balances={balances} />
          {missingOpening.length > 0 && <CashEntryButton kind="opening" balances={balances} cal={cal} today={today} missingOpening={[...missingOpening]} />}
        </div>
      )}
      {missingOpening.length > 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
          Set the opening balance of {missingOpening.map((a) => (a === "cash" ? "Cash" : "Bank")).join(" and ")} first: the money there on the day you start, so the system matches the drawer and the bank.
        </p>
      )}

      <div className="mb-4 mt-6 flex flex-wrap items-center gap-2">
        <DateRangeFilter cal={cal} />
        <UrlSelect param="account" label="Account" options={[{ value: "all", label: "Cash and Bank" }, { value: "cash", label: "Cash only" }, { value: "bank", label: "Bank only" }]} />
        <UrlSelect param="type" label="Type" options={[{ value: "all", label: "All movements" }, ...Object.entries(TYPE_LABEL).map(([value, t]) => ({ value, label: t.label }))]} />
      </div>

      <div className="mb-4 overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left font-medium">{sameDay ? fmtDate(book.range.start) : `${fmtDate(book.range.start)} – ${fmtDate(book.range.end)}`}</th>
              <th className="px-3 py-2 text-right font-medium">Opening</th>
              <th className="px-3 py-2 text-right font-medium">In</th>
              <th className="px-3 py-2 text-right font-medium">Out</th>
              <th className="px-3 py-2 text-right font-medium">Closing</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(["cash", "bank"] as const).map((a) => (
              <tr key={a}>
                <td className="px-3 py-2 font-medium">{a === "cash" ? "Cash" : "Bank"}</td>
                <td className="px-3 py-2 text-right tabular">{money(book.opening[a])}</td>
                <td className="px-3 py-2 text-right tabular text-brand-700">{money(book.moneyIn[a])}</td>
                <td className="px-3 py-2 text-right tabular text-destructive">{money(book.moneyOut[a])}</td>
                <td className="px-3 py-2 text-right font-semibold tabular">{money(book.closing[a])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {book.rows.length === 0 ? (
        <EmptyState icon={BookOpen} title="No money moved" description="Nothing came in or went out on these dates." />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Date</TH>
                <TH>Account</TH>
                <TH>Type</TH>
                <TH>Details</TH>
                <TH>By</TH>
                <TH className="text-right">In</TH>
                <TH className="text-right">Out</TH>
                {canManage && <TH />}
              </TR>
            </THead>
            <TBody>
              {book.rows.map((r) => {
                const t = TYPE_LABEL[r.type];
                const voided = r.status === "void";
                const title = r.party ?? r.category ?? (r.type === "opening" ? "Opening balance" : null);
                return (
                  <TR key={r.id} className={cn(voided && "opacity-60")}>
                    <TD className="whitespace-nowrap text-muted-foreground">{fmtDateTime(r.at)}</TD>
                    <TD>{r.account === "cash" ? "Cash" : "Bank"}</TD>
                    <TD><Badge tone={t.tone}>{t.label}</Badge></TD>
                    <TD className={cn(voided && "line-through")}>
                      <span className="font-medium">{title ?? r.note ?? "—"}</span>
                      {r.party && r.category && <span className="text-muted-foreground"> · {r.category}</span>}
                      {title && r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
                      {r.refCode && (r.type === "doctor_payout" ? <Link href={`/print/doctor-payout/${r.refId}`} target="_blank" className="block text-xs text-info hover:underline">{r.refCode}</Link> : <span className="block text-xs text-muted-foreground">{r.refCode}</span>)}
                      {voided && <span className="block text-xs text-destructive no-underline">Taken back: {r.voidReason}</span>}
                    </TD>
                    <TD className="text-muted-foreground">{r.actorName ?? "—"}</TD>
                    <TD className={cn("text-right tabular", voided && "line-through")}>{r.amount > 0 ? money(r.amount) : ""}</TD>
                    <TD className={cn("text-right tabular text-destructive", voided && "line-through")}>{r.amount < 0 ? money(-r.amount) : ""}</TD>
                    {canManage && <TD className="text-right">{!voided && MANUAL.includes(r.type) && <VoidEntryButton id={r.id} />}</TD>}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
