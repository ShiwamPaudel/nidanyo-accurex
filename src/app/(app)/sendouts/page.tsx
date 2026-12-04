import Link from "next/link";
import { Truck, PackageOpen, AlarmClock, Banknote, Building } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listSendouts, sendoutStats, listPartnerLabs } from "@/lib/queries/sendouts";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { formatMoney, money } from "@/lib/utils";
import { fmtDate, fmtRelative } from "@/lib/datetime";
import { NewSendoutButton, SendoutRowActions, PartnerLabButton } from "./sendout-ui";

export const metadata = { title: "Send-outs" };

export default async function SendoutsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requirePermission(PERMISSIONS.SENDOUT_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.SENDOUT_MANAGE);
  const sp = await searchParams;
  const status = sp.status ?? "open";
  const [rows, stats, partners, { settings }] = await Promise.all([
    listSendouts(user.labId, status === "open" ? "open" : status),
    sendoutStats(user.labId),
    listPartnerLabs(user.labId),
    getLab(user.labId),
  ]);
  const list = status === "open" ? rows.filter((r) => r.s.status === "to_send" || r.s.status === "sent") : rows;
  const now = Date.now();

  return (
    <>
      <PageHeader
        title="Send-outs"
        description="Tests referred to partner reference labs — tracked from dispatch until the result is back"
        actions={canManage && <NewSendoutButton partners={partners.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, turnaroundDays: p.turnaroundDays }))} />}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="To dispatch" value={stats.toSend} sub="packed, waiting for courier" icon={PackageOpen} tone="warning" />
        <StatCard label="At partner labs" value={stats.sent} sub="awaiting results" icon={Truck} tone="info" />
        <StatCard label="Overdue" value={stats.overdue} sub="past expected return" icon={AlarmClock} tone="danger" />
        <StatCard label="Referral cost (30 days)" value={formatMoney(stats.monthCost, settings?.currency ?? "NPR")} icon={Banknote} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[3fr_1fr]">
        <div>
          <div className="mb-4 flex justify-end">
            <FilterTabs param="status" options={[{ value: "open", label: "Open" }, { value: "to_send", label: "To send" }, { value: "sent", label: "Sent" }, { value: "received", label: "Received" }, { value: "all", label: "All" }]} />
          </div>
          {list.length === 0 ? (
            <EmptyState icon={Truck} title="No send-outs here" description="Refer a test from a visit when it is not run in-house." />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Send-out</TH><TH>Patient</TH><TH>Test</TH><TH>Partner lab</TH><TH>Sent</TH><TH>Expected</TH><TH className="text-right">Cost</TH><TH>Status</TH>{canManage && <TH className="text-right">Actions</TH>}</TR></THead>
                <TBody>
                  {list.map(({ s, visitCode, patientName, patientCode, entryStatus }) => {
                    const late = s.status === "sent" && s.expectedAt && new Date(s.expectedAt).getTime() < now;
                    return (
                      <TR key={s.id}>
                        <TD className="font-mono font-semibold">{s.code}{s.trackingNo && <span className="block font-sans text-xs font-normal text-muted-foreground">#{s.trackingNo}</span>}</TD>
                        <TD>{patientName}<span className="block text-xs text-muted-foreground">{patientCode} · <Link href={`/visits/${s.visitId}`} className="text-info hover:underline">{visitCode}</Link></span></TD>
                        <TD className="font-medium">{s.testName}</TD>
                        <TD>{s.partnerLabName}</TD>
                        <TD className="text-muted-foreground">{s.sentAt ? fmtRelative(s.sentAt) : "—"}</TD>
                        <TD className={late ? "font-semibold text-destructive" : "text-muted-foreground"}>{s.expectedAt ? fmtDate(s.expectedAt) : "—"}</TD>
                        <TD className="text-right tabular">{money(s.cost)}</TD>
                        <TD>
                          {s.status === "to_send" && <Badge tone="warning">To send</Badge>}
                          {s.status === "sent" && <Badge tone={late ? "danger" : "info"}>{late ? "Overdue" : "At partner"}</Badge>}
                          {s.status === "received" && <Badge tone="success">{entryStatus === "approved" || entryStatus === "dispatched" ? "Reported" : "Result back"}</Badge>}
                          {s.status === "cancelled" && <Badge tone="neutral">Cancelled</Badge>}
                        </TD>
                        {canManage && <TD><SendoutRowActions id={s.id} status={s.status} visitId={s.visitId} /></TD>}
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </div>
        <Card>
          <CardHeader className="flex-row items-center justify-between"><CardTitle>Partner labs</CardTitle>{canManage && <PartnerLabButton />}</CardHeader>
          <CardContent className="space-y-2">
            {partners.length === 0 && <p className="text-sm text-muted-foreground">Add the reference labs you send tests to.</p>}
            {partners.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-2 border-b border-border/60 pb-2 text-sm last:border-0">
                <div className="flex gap-2">
                  <Building className="mt-0.5 size-4 text-muted-foreground" />
                  <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.turnaroundDays}-day TAT{p.phone ? ` · ${p.phone}` : ""}</p></div>
                </div>
                {canManage && <PartnerLabButton partner={{ id: p.id, name: p.name, contact: p.contact, phone: p.phone, turnaroundDays: p.turnaroundDays }} />}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
