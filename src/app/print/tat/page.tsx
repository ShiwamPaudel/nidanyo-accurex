import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { approvedTat, summariseByTest, fmtMinutes, recentCalls } from "@/lib/queries/tat";
import { SimplePrintPage } from "@/components/print/simple-print";
import { dayBounds, fmtDate, fmtTime, labDaysAgo } from "@/lib/datetime";

export const metadata = { title: "TAT report" };

export default async function TatPrintPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.TAT_VIEW)) redirect("/no-access");
  const days = Math.min(90, Math.max(1, Number((await searchParams).days) || 7));
  const from = labDaysAgo(days - 1);
  const to = dayBounds().end;
  const rows = await approvedTat(user.labId, from, to);
  const byTest = summariseByTest(rows);
  const calls = await recentCalls(user.labId, days);
  const onTime = rows.length ? Math.round((rows.filter((r) => r.onTime).length / rows.length) * 100) : 0;
  return (
    <SimplePrintPage labId={user.labId} title="Turnaround Time Report" subtitle={`${fmtDate(from)} – ${fmtDate(new Date())} · ${rows.length} tests approved · ${onTime}% on time`}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]">
            <th className="py-1">Test</th><th className="py-1 text-right">Tests</th><th className="py-1 text-right">Target</th><th className="py-1 text-right">Average</th><th className="py-1 text-right">Median</th><th className="py-1 text-right">90th pct</th><th className="py-1 text-right">On time</th>
          </tr>
        </thead>
        <tbody>
          {byTest.map((t) => (
            <tr key={t.testName} className="border-b border-[#F0F2F0]">
              <td className="py-0.5">{t.testName}</td><td className="py-0.5 text-right">{t.n}</td><td className="py-0.5 text-right">{t.tatHours ? `${t.tatHours} h` : "—"}</td>
              <td className="py-0.5 text-right">{fmtMinutes(t.avg)}</td><td className="py-0.5 text-right">{fmtMinutes(t.median)}</td><td className="py-0.5 text-right">{fmtMinutes(t.p90)}</td>
              <td className={`py-0.5 text-right ${t.onTimePct < 90 ? "font-bold text-[#b45309]" : ""}`}>{Math.round(t.onTimePct)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mb-1 mt-5 font-semibold">Critical value notifications</p>
      <table className="w-full border-collapse">
        <thead><tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]"><th className="py-1">When</th><th className="py-1">Visit</th><th className="py-1">Result</th><th className="py-1">Called to</th><th className="py-1">Read back</th><th className="py-1">By</th></tr></thead>
        <tbody>
          {calls.map(({ c, visitCode }) => (
            <tr key={c.id} className="border-b border-[#F0F2F0]"><td className="py-0.5">{fmtDate(c.calledAt)} {fmtTime(c.calledAt)}</td><td className="py-0.5">{visitCode}</td><td className="py-0.5">{c.analyte} {c.value} ({c.flag})</td><td className="py-0.5">{c.calledTo}</td><td className="py-0.5">{c.readBack ? "Yes" : "No"}</td><td className="py-0.5">{c.calledByName}</td></tr>
          ))}
          {calls.length === 0 && <tr><td colSpan={6} className="py-3 text-center text-[#647067]">No critical calls in this period.</td></tr>}
        </tbody>
      </table>
    </SimplePrintPage>
  );
}
