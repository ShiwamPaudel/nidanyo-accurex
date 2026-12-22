import { notFound, redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getDoctorPayout } from "@/lib/queries/accounts";
import { getLab, getLabAsset } from "@/lib/queries/lab";
import { PrintToolbar } from "@/components/print/print-sheet";
import { PrintHeader } from "@/components/print/letterhead";
import { money } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/datetime";

export const metadata = { title: "Commission statement" };

/** What a doctor was paid, and for which referred bills: printed or saved as PDF for the doctor. */
export default async function DoctorPayoutPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.ACCOUNTS_VIEW)) redirect("/no-access");
  const { id } = await params;
  const data = await getDoctorPayout(user.labId, id);
  if (!data) notFound();
  const { payout, items } = data;
  const { lab, settings } = await getLab(user.labId);
  const headerAsset = await getLabAsset(user.labId, "bill_header").then((a) => a ?? getLabAsset(user.labId, "report_header"));
  const currency = settings?.currency ?? "NPR";
  const labInfo = { name: lab?.name ?? "Laboratory", address: settings?.address, phone: settings?.phone, email: settings?.email, website: settings?.website, panVat: settings?.panVat };
  const net = items.reduce((s, i) => s + i.netAmount, 0);

  return (
    <div className="min-h-screen bg-[#eef1ee] print-root">
      <PrintToolbar />
      <div className="py-6 print-page-wrap">
        <div className="a4-sheet shadow-card print-sheet print-fit" style={{ padding: 0 }}>
          {headerAsset?.url && <PrintHeader headerUrl={headerAsset.url} lab={labInfo} />}
          <div style={{ padding: headerAsset?.url ? `4mm ${settings?.reportMarginXMm ?? 12}mm 8mm` : `${settings?.reportMarginTopMm ?? 14}mm ${settings?.reportMarginXMm ?? 12}mm 8mm` }}>
            {!headerAsset?.url && <PrintHeader lab={labInfo} />}
            <div className="mt-3 text-center">
              <h2 className="inline-block rounded bg-brand-50 px-4 py-1 text-sm font-bold uppercase tracking-wide text-brand-700">Referral commission statement</h2>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 text-[12px]">
              <div className="space-y-0.5">
                <p><span className="text-[#647067]">Doctor: </span><span className="font-semibold">{payout.doctorName}</span></p>
                <p><span className="text-[#647067]">For bills dated: </span>{fmtDate(payout.periodFrom)} – {fmtDate(payout.periodTo)}</p>
                <p><span className="text-[#647067]">Bills: </span>{payout.billCount}</p>
              </div>
              <div className="space-y-0.5 text-right">
                <p><span className="text-[#647067]">Payout no: </span><span className="font-semibold">{payout.code}</span></p>
                <p><span className="text-[#647067]">Paid on: </span>{fmtDateTime(payout.paidAt)}</p>
                <p><span className="text-[#647067]">Paid by: </span>{payout.account === "cash" ? "Cash" : "Bank"}{payout.reference ? ` · Ref ${payout.reference}` : ""}</p>
                {payout.status === "cancelled" && <p className="font-bold text-[#FF3131]">CANCELLED: {payout.cancelReason}</p>}
              </div>
            </div>

            <table className="mt-4 w-full border-collapse text-[12px]">
              <thead>
                <tr className="border-y border-[#0E1B14]/15 bg-brand-50/60 text-left">
                  <th className="py-1.5 pl-1">#</th>
                  <th className="py-1.5">Date</th>
                  <th className="py-1.5">Bill</th>
                  <th className="py-1.5">Patient</th>
                  <th className="py-1.5 text-right">Net billed</th>
                  <th className="py-1.5 text-right">%</th>
                  <th className="py-1.5 pr-1 text-right">Commission ({currency})</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={it.id} className="border-b border-[#DFE2E2]">
                    <td className="py-1 pl-1 text-[#647067]">{i + 1}</td>
                    <td className="py-1">{fmtDate(it.billDate)}</td>
                    <td className="py-1">{it.billCode}</td>
                    <td className="py-1">{it.patientName}</td>
                    <td className="py-1 text-right tabular">{money(it.netAmount)}</td>
                    <td className="py-1 text-right tabular">{it.percent}</td>
                    <td className="py-1 pr-1 text-right tabular">{money(it.commission)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <td colSpan={4} className="py-1.5 pl-1">Total</td>
                  <td className="py-1.5 text-right tabular">{money(net)}</td>
                  <td />
                  <td className="py-1.5 pr-1 text-right tabular">{money(payout.amount)}</td>
                </tr>
              </tfoot>
            </table>

            <div className="mt-14 grid grid-cols-2 gap-10 text-[12px]">
              <p className="border-t border-[#0E1B14]/30 pt-1 text-center">Paid by ({payout.paidByName})</p>
              <p className="border-t border-[#0E1B14]/30 pt-1 text-center">Received by ({payout.doctorName})</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
