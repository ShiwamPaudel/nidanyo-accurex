import { ArrowLeftRight } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listMovements, machineOptions } from "@/lib/queries/inventory";
import { GENERAL_USE, MOVEMENT_LABEL, fmtQty } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { UrlSelect } from "@/components/ui/url-select";
import { DateRangeFilter } from "@/components/ui/date-range";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDate, fmtDateTime } from "@/lib/datetime";
import { money } from "@/lib/utils";

export const metadata = { title: "Stock movement" };

export default async function MovementsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; machine?: string; type?: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const sp = await searchParams;
  const [{ rows, byMachine }, machines, { settings }] = await Promise.all([listMovements(user.labId, sp), machineOptions(user.labId), getLab(user.labId)]);
  const period = sp.from || sp.to ? "selected dates" : "last 30 days";
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <UrlSelect param="machine" label="Machine" options={[{ value: "all", label: "All machines" }, ...machines.map((m) => ({ value: m.id, label: m.name })), { value: "general", label: GENERAL_USE }]} />
        <UrlSelect param="type" label="Type" className="min-w-[140px]" options={[{ value: "all", label: "All types" }, { value: "receive", label: "Received" }, { value: "issue", label: "Issued" }, { value: "adjust", label: "Adjusted, discarded" }]} />
        <DateRangeFilter cal={(settings?.calendarSystem as "AD" | "BS") ?? "AD"} />
      </div>
      <div className="space-y-4">
        {byMachine.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Issued by machine</CardTitle></CardHeader>
          <CardContent className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {byMachine.map((m) => (
              <div key={m.machineName ?? "general"} className="flex justify-between gap-3">
                <span>{m.machineName ?? GENERAL_USE}</span>
                <span className="shrink-0 font-medium tabular">{money(m.value)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        )}
        {rows.length === 0 ? (
          <EmptyState icon={ArrowLeftRight} title={`No stock movement in the ${period}`} />
        ) : (
          <TableWrap>
            <Table>
              <THead><TR><TH>Date</TH><TH>Item</TH><TH>Type</TH><TH className="text-right">Qty</TH><TH>Machine</TH><TH>Lot / expiry</TH><TH>Remarks</TH><TH>By</TH></TR></THead>
              <TBody>
                {rows.map(({ t, itemName, unit, lotNo, expiryDate, machineName }) => (
                  <TR key={t.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{fmtDateTime(t.at)}</TD>
                    <TD className="font-medium">{itemName}</TD>
                    <TD>{MOVEMENT_LABEL[t.type]}</TD>
                    <TD className={`whitespace-nowrap text-right font-semibold tabular ${t.qty > 0 ? "text-brand-700" : ""}`}>{t.qty > 0 ? "+" : ""}{fmtQty(t.qty)} {unit}</TD>
                    <TD className="text-muted-foreground">{machineName ?? GENERAL_USE}</TD>
                    <TD className="whitespace-nowrap"><span className="font-mono text-[13px]">{lotNo ?? "—"}</span>{expiryDate && <span className="block text-xs text-muted-foreground">{fmtDate(expiryDate, "AD")}</span>}</TD>
                    <TD className="text-muted-foreground">{t.note ?? ""}</TD>
                    <TD className="text-muted-foreground">{t.actorName ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableWrap>
        )}
      </div>
    </>
  );
}
