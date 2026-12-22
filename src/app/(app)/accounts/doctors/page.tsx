import Link from "next/link";
import { Stethoscope } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getDoctorSummaries } from "@/lib/queries/accounts";
import { getLab } from "@/lib/queries/lab";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/dashboard/stat-card";
import { money, formatMoney } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Doctor commissions" };

const CYCLE = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;

export default async function DoctorCommissionsPage() {
  const user = await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  const [rows, { settings }] = await Promise.all([getDoctorSummaries(user.labId), getLab(user.labId)]);
  const currency = settings?.currency ?? "NPR";
  const owed = rows.reduce((s, r) => s + r.payable, 0);
  const waiting = rows.reduce((s, r) => s + r.waiting, 0);
  const list = rows.filter((r) => r.isActive || r.payable > 0 || r.waiting > 0 || r.last);

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-4">
        <StatCard label="Owed to doctors now" value={formatMoney(owed, currency)} sub="On bills the patient has paid" tone="brand" />
        <StatCard label="Waiting on patients" value={formatMoney(waiting, currency)} sub="Payable once their dues are cleared" tone="warning" />
      </div>
      {list.length === 0 ? (
        <EmptyState icon={Stethoscope} title="No referring doctors" description="Add doctors and their commission % in Settings → Doctors." />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Doctor</TH>
                <TH className="text-right">Commission</TH>
                <TH>Settled</TH>
                <TH className="text-right">Owed now</TH>
                <TH className="text-right">Waiting</TH>
                <TH>Last paid</TH>
              </TR>
            </THead>
            <TBody>
              {list.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Link href={`/accounts/doctors/${d.id}`} className="font-medium text-info hover:underline">{d.name}</Link>
                    {!d.isActive && <Badge className="ml-1.5">Inactive</Badge>}
                    {d.clinic && <span className="block text-xs text-muted-foreground">{d.clinic}</span>}
                  </TD>
                  <TD className="text-right tabular">{d.commissionPercent > 0 ? `${d.commissionPercent}%` : <span className="text-muted-foreground">None</span>}</TD>
                  <TD className="text-muted-foreground">{CYCLE[d.payoutCycle]}</TD>
                  <TD className="text-right font-semibold tabular">{d.payable > 0 ? <>{money(d.payable)}<span className="block text-xs font-normal text-muted-foreground">{d.payableCount} bill{d.payableCount === 1 ? "" : "s"}</span></> : <span className="font-normal text-muted-foreground">—</span>}</TD>
                  <TD className="text-right tabular text-amber-700">{d.waiting > 0 ? money(d.waiting) : <span className="text-muted-foreground">—</span>}</TD>
                  <TD className="text-muted-foreground">
                    {d.last ? (
                      <>
                        {fmtDate(d.last.paidAt)} · <span className="tabular">{money(d.last.amount)}</span>
                        <span className="block text-xs">For {fmtDate(d.last.periodFrom)}{fmtDate(d.last.periodFrom) !== fmtDate(d.last.periodTo) ? ` – ${fmtDate(d.last.periodTo)}` : ""}</span>
                      </>
                    ) : "Never"}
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
