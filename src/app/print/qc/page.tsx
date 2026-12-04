import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { qcMonthStats } from "@/lib/queries/qc";
import { SimplePrintPage } from "@/components/print/simple-print";
import { fmtDate, labDayBounds, labYmd } from "@/lib/datetime";

export const metadata = { title: "Monthly QC report" };

const r = (v: number, d = 2) => (Math.round(v * 10 ** d) / 10 ** d).toString();

export default async function QcPrintPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.QC_VIEW)) redirect("/no-access");
  const sp = await searchParams;
  const now = labYmd(new Date());
  const [y, m] = (sp.month ?? "").match(/^\d{4}-\d{2}$/) ? sp.month!.split("-").map(Number) : [now.y, now.m];
  const start = labDayBounds(y, m, 1).start;
  const end = labDayBounds(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1).start;
  const rows = await qcMonthStats(user.labId, start, end);
  const monthName = new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: "long", year: "numeric" });
  return (
    <SimplePrintPage labId={user.labId} title="Internal Quality Control Report" subtitle={monthName}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]">
            <th className="py-1">Analyte</th><th className="py-1">Lvl</th><th className="py-1">Lot</th><th className="py-1 text-right">Target</th><th className="py-1 text-right">n</th><th className="py-1 text-right">Obs. mean</th><th className="py-1 text-right">Obs. SD</th><th className="py-1 text-right">CV %</th><th className="py-1 text-right">Warn</th><th className="py-1 text-right">Reject</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.material.id} className="border-b border-[#F0F2F0]">
              <td className="py-0.5">{x.material.analyte}{x.analyzerName ? <span className="text-[#647067]"> · {x.analyzerName}</span> : null}</td>
              <td className="py-0.5">{x.material.level}</td>
              <td className="py-0.5 font-mono">{x.material.lotNo}</td>
              <td className="py-0.5 text-right">{r(x.material.mean)} ± {r(x.material.sd)}</td>
              <td className="py-0.5 text-right">{x.n}</td>
              <td className="py-0.5 text-right">{r(x.mean)}</td>
              <td className="py-0.5 text-right">{r(x.sd)}</td>
              <td className="py-0.5 text-right">{r(x.cv, 1)}</td>
              <td className="py-0.5 text-right">{x.warnings}</td>
              <td className={`py-0.5 text-right ${x.rejections ? "font-bold text-[#dc2626]" : ""}`}>{x.rejections}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={10} className="py-4 text-center text-[#647067]">No QC runs recorded this month.</td></tr>}
        </tbody>
      </table>
      {rows.some((x) => x.actions.length) && (
        <div className="mt-4">
          <p className="mb-1 font-semibold">Rejections and corrective actions</p>
          {rows.flatMap((x) => x.actions.map((a, i) => (
            <p key={x.material.id + i} className="text-[12px]">{fmtDate(a.at)} · {x.material.analyte} L{x.material.level}: {a.text}</p>
          )))}
        </div>
      )}
      <div className="mt-12 grid grid-cols-2 gap-10 text-[12px]"><p className="border-t border-[#0E1B14]/30 pt-1">QC officer</p><p className="border-t border-[#0E1B14]/30 pt-1">Laboratory director</p></div>
    </SimplePrintPage>
  );
}
