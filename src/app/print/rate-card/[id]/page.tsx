import { notFound, redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { clientRateSheet } from "@/lib/queries/rates";
import { getLab } from "@/lib/queries/lab";
import { SimplePrintPage } from "@/components/print/simple-print";
import { money } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Rate card" };

export default async function RateCardPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.CLIENT_VIEW)) redirect("/no-access");
  const { id } = await params;
  const [sheet, { settings }] = await Promise.all([clientRateSheet(user.labId, id), getLab(user.labId)]);
  if (!sheet) notFound();
  const cur = settings?.currency ?? "NPR";
  const sections = [
    { title: "Health packages", rows: sheet.rows.filter((r) => r.groupKind === "package") },
    { title: "Profiles", rows: sheet.rows.filter((r) => r.groupKind === "profile") },
    { title: "Individual tests", rows: sheet.rows.filter((r) => r.kind === "test") },
  ].filter((s) => s.rows.length > 0);
  return (
    <SimplePrintPage labId={user.labId} title={`Rate card — ${sheet.card.name}`} subtitle={`Effective ${fmtDate(new Date())} · rates in ${cur}${sheet.card.discountPercent > 0 ? ` · ${sheet.card.discountPercent}% on catalogue unless an agreed rate is shown` : ""}`}>
      {sections.map((s) => (
        <div key={s.title} className="mb-4 break-inside-avoid-page">
          <p className="mb-1 font-semibold">{s.title}</p>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]">
                <th className="py-1">Item</th>
                <th className="py-1">Code</th>
                <th className="py-1 text-right">Catalogue</th>
                <th className="py-1 text-right">Your rate</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={`${r.kind}:${r.refId}`} className="border-b border-[#F0F2F0]">
                  <td className="py-0.5">{r.name}{r.groupKind ? <span className="text-[#647067]"> · {r.members} tests</span> : null}</td>
                  <td className="py-0.5 text-[#647067]">{r.code ?? ""}</td>
                  <td className="py-0.5 text-right text-[#647067]">{money(r.catalog)}</td>
                  <td className="py-0.5 text-right font-semibold">{money(r.agreed ?? r.flat)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="mt-3 text-[11px] text-[#647067]">Rates apply to samples billed to {sheet.card.name}&apos;s account and are invoiced monthly as per the agreed payment terms.</p>
    </SimplePrintPage>
  );
}
