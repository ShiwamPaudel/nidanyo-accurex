import Link from "next/link";
import {
  AlarmClock,
  Banknote,
  Bike,
  Building2,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  Package,
  PackageOpen,
  Percent,
  PhoneCall,
  Plus,
  ReceiptText,
  RotateCcw,
  Send,
  ShieldAlert,
  TestTube,
  Timer,
  Undo2,
  Users,
  Wallet,
} from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS as P, type PermissionKey } from "@/lib/rbac/permissions";
import { getLab } from "@/lib/queries/lab";
import { getNavBadges } from "@/lib/queries/badges";
import { fmtMinutes, overdueNow } from "@/lib/queries/tat";
import {
  getLabAnalytics,
  getMoneyAnalytics,
  getMoneyToday,
  getRecentActivity,
  getWorkToday,
  listToApprove,
  listToCollect,
  listToHandOver,
  listVisitsToday,
} from "@/lib/queries/dashboard";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { StatCard } from "@/components/dashboard/stat-card";
import { Attention, Panel, Pipeline, RankBars, WorkList } from "@/components/dashboard/panels";
import { HoursChart, PatientsChart, SalesChart } from "@/components/dashboard/charts";
import { LAB_TZ, fmtDate, fmtRelative } from "@/lib/datetime";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);

/**
 * Each person sees what their job needs, decided by permissions so that custom
 * roles work too. Amounts of money are fetched only for people who may see
 * Transactions or Financial Reports; the front desk gets counts.
 */
export default async function DashboardPage() {
  const user = await requirePermission(P.DASHBOARD_VIEW);
  const can = (p: PermissionKey) => hasPermission(user, p);

  const admin = can(P.SETTINGS_MANAGE);
  const money = can(P.FINANCE_REPORTS_VIEW) || can(P.TRANSACTIONS_VIEW);
  // An admin gets the overview instead of each desk's own lists.
  const desk = !admin && can(P.VISIT_CREATE);
  const draw = !admin && can(P.SAMPLE_MANAGE);
  const bench = !admin && can(P.RESULT_ENTER);
  const approver = !admin && can(P.APPROVAL_ACT);
  const dispatch = !admin && can(P.DISPATCH_ACT);

  const [{ lab, settings }, badges, work, lab30, overdue, cash, sales, visitsToday, toCollect, toApprove, toHandOver, activity] = await Promise.all([
    getLab(user.labId),
    getNavBadges(user.labId),
    getWorkToday(user.labId),
    getLabAnalytics(user.labId),
    can(P.TAT_VIEW) ? overdueNow(user.labId) : [],
    money ? getMoneyToday(user.labId) : null,
    money ? getMoneyAnalytics(user.labId) : null,
    desk ? listVisitsToday(user.labId) : null,
    draw ? listToCollect(user.labId) : null,
    approver ? listToApprove(user.labId) : null,
    dispatch ? listToHandOver(user.labId) : null,
    admin ? getRecentActivity(user.labId) : null,
  ]);

  const currency = settings?.currency ?? "NPR";
  const amount = (v: number) => `${currency} ${Math.round(v).toLocaleString("en-IN")}`;
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: LAB_TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  // "Dr. Sharma" rather than "Dr.".
  const firstName = user.name.match(/^(?:\S+\.\s+)*\S+/)?.[0] ?? user.name;

  // ── Needs attention ──
  const overLimit = sales?.clients.filter((c) => c.overLimit).length ?? 0;
  const attention = [
    can(P.TAT_VIEW) && badges.criticals > 0 && { icon: PhoneCall, text: `${count(badges.criticals, "critical result")} to phone`, href: "/tat", urgent: true },
    can(P.QC_VIEW) && badges.qc > 0 && { icon: ShieldAlert, text: `${count(badges.qc, "failed control")}, results on hold`, href: "/qc", urgent: true },
    overdue.length > 0 && { icon: AlarmClock, text: `${count(overdue.length, "sample")} overdue`, href: "/tat", urgent: true },
    can(P.SAMPLE_VIEW) && work.toRedraw > 0 && { icon: RotateCcw, text: `${count(work.toRedraw, "tube")} to draw again`, href: "/sample-collection?status=recollection" },
    can(P.RESULT_ENTER) && work.sentBack > 0 && { icon: Undo2, text: `${count(work.sentBack, "result")} sent back`, href: "/results?status=correction" },
    can(P.HOME_COLLECTION_MANAGE) && badges.homeCollection > 0 && { icon: Bike, text: `${count(badges.homeCollection, "extra-test request")}`, href: "/home-collection" },
    can(P.CLIENT_VIEW) && overLimit > 0 && { icon: Building2, text: `${count(overLimit, "client")} over credit limit`, href: "/clients" },
    can(P.INVENTORY_VIEW) && badges.inventory > 0 && { icon: Package, text: `${count(badges.inventory, "item")} low in stock`, href: "/inventory" },
  ].filter((x) => !!x);

  // ── Tiles ──
  const yesterday = (v: string | number) => `Yesterday ${v}`;
  const linkIf = (p: PermissionKey, href: string) => (can(p) ? href : undefined);
  const { rejection } = lab30;
  const tiles = {
    patients: (
      <StatCard
        label="Patients today"
        value={work.visits}
        sub={[work.urgent > 0 && `${work.urgent} urgent`, work.fromClients > 0 && `${work.fromClients} from clients`, yesterday(work.visitsYesterday)].filter(Boolean).join(" · ")}
        icon={Users}
        href={linkIf(P.VISIT_VIEW, "/billing")}
      />
    ),
    unpaid: <StatCard label="Bills to collect" value={work.unpaidBills} sub="patients with a balance due" icon={Wallet} tone="warning" href={linkIf(P.DUE_VIEW, "/dues")} />,
    home: <StatCard label="Home collections today" value={work.homeToday} sub={work.homeToday ? `${work.homeDone} done` : "none booked"} icon={Bike} tone="info" href={linkIf(P.HOME_COLLECTION_MANAGE, "/home-collection")} />,
    ready: (
      <StatCard
        label="Reports ready"
        value={work.ready}
        sub={work.readyUnpaid ? `${work.readyUnpaid} waiting for payment` : "to hand over"}
        icon={FileCheck2}
        href={can(P.DISPATCH_VIEW) ? "/dispatch" : linkIf(P.REPORT_VIEW, "/reports")}
      />
    ),
    toCollect: <StatCard label="Tubes to collect" value={work.toCollect} sub={work.toRedraw ? `${work.toRedraw} more to draw again` : "waiting"} icon={TestTube} tone="warning" href={linkIf(P.SAMPLE_VIEW, "/sample-collection")} />,
    collected: <StatCard label="Collected today" value={work.collectedToday} sub="tubes" icon={CheckCircle2} />,
    boxes: <StatCard label="Boxes to receive" value={badges.receiving} sub="on the way or being opened" icon={PackageOpen} tone="info" href={linkIf(P.SAMPLE_RECEIVE, "/receiving")} />,
    toTest: <StatCard label="Tests to run" value={work.toTest} sub="sample is in the lab" icon={FlaskConical} tone="warning" href={linkIf(P.RESULT_VIEW, "/results")} />,
    toApprove: (
      <StatCard
        label="Waiting for approval"
        value={work.toApproveVisits}
        sub={`${count(work.toApprove, "test")}${work.toApproveCritical ? ` · ${work.toApproveCritical} critical` : ""}`}
        icon={CheckCircle2}
        tone={work.toApproveCritical ? "danger" : "warning"}
        href={linkIf(P.APPROVAL_VIEW, "/approval")}
      />
    ),
    reported: <StatCard label="Tests reported today" value={work.reportedToday} sub={`for ${count(work.reportedVisitsToday, "patient")}`} icon={FileCheck2} tone="info" />,
    onTime: <StatCard label="On time" value={pct(lab30.onTimePct)} sub={lab30.onTimePct == null ? "set target hours on tests to see this" : "of tests, last 7 days"} icon={Timer} href={linkIf(P.TAT_VIEW, "/tat")} />,
    rejection: (
      <StatCard
        label="Rejected samples"
        value={rejection.tubes ? `${((rejection.rejected / rejection.tubes) * 100).toFixed(1)}%` : "—"}
        sub={rejection.tubes ? `${rejection.rejected} of ${count(rejection.tubes, "tube")}, last 30 days` : "no samples yet"}
        icon={Percent}
        tone="warning"
      />
    ),
    handed: <StatCard label="Handed over today" value={work.handedToday} sub="reports" icon={Send} tone="info" />,
  };
  type Tile = keyof typeof tiles;
  // A Set, so someone who does two jobs doesn't see a tile twice.
  const shown = new Set<Tile>([
    ...(admin ? (["patients", "reported", "onTime", "rejection"] as const) : []),
    ...(desk ? (["patients", "unpaid", "home", "ready"] as const) : []),
    ...(draw ? (["toCollect", "collected", "boxes", "home"] as const) : []),
    ...(bench ? (["toTest", "toApprove", "reported", "onTime"] as const) : []),
    ...(approver ? (["toApprove", "toTest", "reported", "onTime"] as const) : []),
    ...(dispatch ? (["ready", "handed", "toApprove"] as const) : []),
  ]);
  if (shown.size === 0) shown.add("patients");

  // ── Charts ──
  const showPatients = admin || desk || draw || money;
  const showHours = admin || desk || draw;
  const showTests = admin || desk || bench;
  const showDepartments = admin || bench || approver;
  const showRejection = admin || draw || bench;
  const hasVisits = lab30.daily.some((d) => d.walkIns + d.clients > 0);

  return (
    <>
      <PageHeader
        keepTitle
        title={`${greeting}, ${firstName}`}
        description={`${lab?.name ?? "Your laboratory"} · ${new Intl.DateTimeFormat("en-GB", { timeZone: LAB_TZ, weekday: "long" }).format(now)}, ${fmtDate(now)}`}
        actions={
          can(P.VISIT_CREATE) && (
            <Link href="/visits/new" className={buttonVariants()}>
              <Plus className="size-4" /> New visit
            </Link>
          )
        }
      />

      <Attention items={attention} />

      {cash && (
        <div className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Billed today" value={amount(cash.billed)} sub={`${count(cash.bills, "bill")} · ${yesterday(amount(cash.billedYesterday))}`} icon={ReceiptText} />
          <StatCard label="Collected today" value={amount(cash.collected)} sub={yesterday(amount(cash.collectedYesterday))} icon={Banknote} tone="info" href={linkIf(P.TRANSACTIONS_VIEW, "/transactions")} />
          <StatCard label="Due from patients" value={amount(cash.patientDue)} sub={count(cash.patientBills, "bill")} icon={Wallet} tone="warning" href={linkIf(P.DUE_VIEW, "/dues")} />
          <StatCard label="Due from clients" value={amount(cash.clientDue)} sub={count(cash.clientBills, "bill")} icon={Building2} tone="warning" href={linkIf(P.CLIENT_VIEW, "/clients")} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        {[...shown].map((t) => (
          <div key={t}>{tiles[t]}</div>
        ))}
      </div>

      {admin && (
        <Pipeline
          steps={[
            { label: "To collect", value: work.toCollect + work.toRedraw, unit: "tubes", href: "/sample-collection" },
            { label: "To test", value: work.toTest, unit: "tests", href: "/results" },
            { label: "To approve", value: work.toApprove, unit: "tests", href: "/approval" },
            { label: "To hand over", value: work.ready, unit: "reports", href: "/dispatch" },
          ]}
        />
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        {/* Work waiting for this person */}
        {toApprove && (
          <Panel title="Waiting for your approval" note="Critical and urgent first" href="/approval" empty={!toApprove.length && "Nothing is waiting."}>
            <WorkList
              rows={toApprove.map((r) => ({
                key: r.visitId,
                href: `/approval/${r.visitId}`,
                title: r.patient,
                detail: `${r.code} · ${count(Number(r.tests), "test")}`,
                urgent: !!r.urgent,
                badge: r.critical ? <Badge tone="danger">Critical</Badge> : undefined,
                time: r.at ? fmtRelative(Number(r.at) * 1000) : undefined,
              }))}
            />
          </Panel>
        )}
        {toCollect && (
          <Panel title="Tubes to collect" note="Urgent first" href="/sample-collection" empty={!toCollect.length && "Nothing is waiting."}>
            <WorkList
              rows={toCollect.map((r) => ({
                key: r.sampleId,
                href: `/sample-collection?q=${encodeURIComponent(r.code)}`,
                title: r.patient,
                detail: `${r.code} · ${r.tube ?? "Sample"}`,
                urgent: !!r.urgent,
                badge: r.status === "recollection" ? <Badge tone="warning">Draw again</Badge> : undefined,
                time: fmtRelative(r.at),
              }))}
            />
          </Panel>
        )}
        {toHandOver && (
          <Panel title="Reports to hand over" note="Longest waiting first" href="/dispatch" empty={!toHandOver.length && "Nothing is waiting."}>
            <WorkList
              rows={toHandOver.map((r) => ({
                key: r.visitId,
                href: `/dispatch?q=${encodeURIComponent(r.code)}`,
                title: r.patient,
                detail: r.code,
                urgent: !!r.urgent,
                badge: r.unpaid ? <Badge tone="warning">Payment due</Badge> : undefined,
                time: fmtRelative(r.at),
              }))}
            />
          </Panel>
        )}
        {visitsToday && (
          <Panel title="Today's visits" note="Newest first" href="/billing" empty={!visitsToday.length && "No visits yet today."}>
            <WorkList
              rows={visitsToday.map((r) => ({
                key: r.visitId,
                href: `/visits/${r.visitId}`,
                title: r.patient,
                detail: r.code,
                urgent: !!r.urgent,
                badge: <StatusChip status={r.status} />,
                time: fmtRelative(r.at),
              }))}
            />
          </Panel>
        )}
        {(admin || bench) && can(P.TAT_VIEW) && (
          <Panel title="Overdue samples" note="Most overdue first" href="/tat" empty={!overdue.length && "Nothing is overdue."}>
            <WorkList
              rows={overdue.slice(0, 6).map((r) => ({
                key: r.sampleCode,
                href: `/results/${r.visitId}`,
                title: r.tests.join(", "),
                detail: `${r.patientName} · ${r.visitCode} · ${r.clientName ?? "Walk-in"}`,
                urgent: r.priority === "urgent",
                badge: <Badge tone="neutral">{r.stage}</Badge>,
                time: `${fmtMinutes(r.lateMinutes)} late`,
              }))}
            />
          </Panel>
        )}
        {activity && (
          <Panel title="Recent activity" href={linkIf(P.AUDIT_VIEW, "/settings/audit")} empty={!activity.length && "Nothing yet."}>
            <ul className="space-y-3">
              {activity.map((a) => (
                <li key={a.id}>
                  <p className="text-sm leading-tight">{a.message}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.actorName} · {fmtRelative(a.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {/* Analytics */}
        {sales && (
          <Panel title="Billed and collected" note="Last 14 days" href={linkIf(P.FINANCE_REPORTS_VIEW, "/financial-reports")} empty={!sales.daily.some((d) => d.billed || d.collected) && "No bills in the last 14 days."}>
            <SalesChart data={sales.daily} />
          </Panel>
        )}
        {showPatients && (
          <Panel title="Patients per day" note="Last 14 days" empty={!hasVisits && "No patients in the last 14 days."}>
            <PatientsChart data={lab30.daily} />
          </Panel>
        )}
        {sales && (
          <Panel title="Top clients" note="Last 30 days" href={linkIf(P.CLIENT_VIEW, "/clients")} empty={!sales.clients.length && "No client bills in the last 30 days."}>
            <MiniTable
              head={["Client", "Patients", "Billed", "Due now"]}
              rows={sales.clients.map((c) => ({
                key: c.id,
                cells: [
                  c.name,
                  c.patients,
                  amount(c.billed),
                  <span key="due" className={cn(c.overLimit && "font-semibold text-destructive")}>
                    {amount(c.due)}
                    {c.overLimit && <span className="block text-xs font-normal">over limit</span>}
                  </span>,
                ],
              }))}
            />
          </Panel>
        )}
        {showDepartments && (
          <Panel title="Departments" note="Reported in the last 7 days" href={linkIf(P.TAT_VIEW, "/tat")} empty={!lab30.departments.length && "Nothing reported in the last 7 days."}>
            <MiniTable
              head={["Department", "Tests", "Usual time", "On time"]}
              rows={lab30.departments.map((d) => ({
                key: d.name,
                cells: [
                  d.name,
                  d.count,
                  fmtMinutes(d.medianMinutes),
                  <span key="ot" className={cn("font-medium", d.onTimePct == null ? "text-muted-foreground" : d.onTimePct >= 90 ? "text-brand-700" : d.onTimePct >= 75 ? "text-amber-700" : "text-destructive")}>
                    {pct(d.onTimePct)}
                  </span>,
                ],
              }))}
            />
          </Panel>
        )}
        {sales && (
          <Panel title="Sales by department" note="Last 30 days, after discounts" empty={!sales.departments.length && "No bills in the last 30 days."}>
            <RankBars rows={sales.departments} format={amount} />
          </Panel>
        )}
        {sales && (
          <Panel title="Top referrers" note="Billed in the last 30 days" empty={!sales.referrers.length && "No bills in the last 30 days."}>
            <RankBars rows={sales.referrers} format={amount} />
          </Panel>
        )}
        {sales && cash && (
          <Panel title="Money owed, by age of bill" note="Patients and clients together" empty={cash.patientDue + cash.clientDue <= 0 && "Nothing is owed."}>
            <RankBars rows={sales.ageing} format={amount} />
          </Panel>
        )}
        {cash && (
          <Panel title="How people paid today" empty={!cash.byMode.length && "No payments yet today."}>
            <RankBars rows={cash.byMode} format={amount} />
          </Panel>
        )}
        {showTests && (
          <Panel title="Most ordered tests" note="Patients in the last 30 days" empty={!lab30.topTests.length && "No tests ordered in the last 30 days."}>
            <RankBars rows={lab30.topTests} />
          </Panel>
        )}
        {showHours && (
          <Panel title="Busiest hours" note="Patients by hour, last 30 days" empty={!lab30.hours.some((h) => h.count) && "No patients in the last 30 days."}>
            <HoursChart data={lab30.hours} />
          </Panel>
        )}
        {showRejection && (
          <Panel title="Why samples were rejected" note="Last 30 days" empty={!rejection.reasons.length && "No samples rejected."}>
            <RankBars rows={rejection.reasons} />
          </Panel>
        )}
      </div>
    </>
  );
}

/** A small table: the first column is a name, the rest are numbers. */
function MiniTable({ head, rows }: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={cn("pb-2 font-medium", i === 0 ? "text-left" : "pl-3 text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-border/60 last:border-0">
              {r.cells.map((c, i) => (
                <td key={i} className={cn("py-2 align-top", i === 0 ? "font-medium" : "whitespace-nowrap pl-3 text-right tabular")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
