import { HandCoins } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listClosings } from "@/lib/queries/day-close";
import { getLab } from "@/lib/queries/lab";
import { DateRangeFilter } from "@/components/ui/date-range";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { money, cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/datetime";

export const metadata = { title: "Day closings" };

export default async function DayClosingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const [{ rows }, { settings }] = await Promise.all([listClosings(user.labId, { from: get("from"), to: get("to") }), getLab(user.labId)]);
  const cal = (settings?.calendarSystem as "AD" | "BS") ?? "AD";
  const sum = (k: "cashIn" | "cashOut" | "expected" | "counted" | "difference" | "bankIn") => Math.round(rows.reduce((s, r) => s + r[k], 0) * 100) / 100;
  const diffText = (d: number) => (d === 0 ? "—" : `${d > 0 ? "+" : "−"}${money(Math.abs(d))}`);

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">Each person at the counter closes their own day: the cash the system says they should have, what they counted, and who they handed it to.</p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <DateRangeFilter cal={cal} />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={HandCoins} title="No closings" description="Nobody closed their day on these dates." />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Closed</TH>
                <TH>By</TH>
                <TH>From</TH>
                <TH className="text-right">Cash in</TH>
                <TH className="text-right">Cash out</TH>
                <TH className="text-right">Should have</TH>
                <TH className="text-right">Counted</TH>
                <TH className="text-right">Difference</TH>
                <TH className="text-right">Fonepay / QR</TH>
                <TH>Handed to</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD className="whitespace-nowrap">{fmtDateTime(c.toAt)}</TD>
                  <TD className="font-medium">{c.userName}</TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{fmtDateTime(c.fromAt)}</TD>
                  <TD className="text-right tabular">{money(c.cashIn)}</TD>
                  <TD className="text-right tabular">{money(c.cashOut)}</TD>
                  <TD className="text-right tabular">{money(c.expected)}</TD>
                  <TD className="text-right font-semibold tabular">{money(c.counted)}</TD>
                  <TD className={cn("text-right tabular", c.difference === 0 ? "text-muted-foreground" : "font-semibold text-destructive")}>{diffText(c.difference)}</TD>
                  <TD className="text-right tabular">{money(c.bankIn)}</TD>
                  <TD>{c.handedTo ?? "—"}{c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}</TD>
                </TR>
              ))}
              <TR className="bg-muted/40 font-semibold">
                <TD colSpan={3}>Total</TD>
                <TD className="text-right tabular">{money(sum("cashIn"))}</TD>
                <TD className="text-right tabular">{money(sum("cashOut"))}</TD>
                <TD className="text-right tabular">{money(sum("expected"))}</TD>
                <TD className="text-right tabular">{money(sum("counted"))}</TD>
                <TD className={cn("text-right tabular", sum("difference") !== 0 && "text-destructive")}>{diffText(sum("difference"))}</TD>
                <TD className="text-right tabular">{money(sum("bankIn"))}</TD>
                <TD />
              </TR>
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
