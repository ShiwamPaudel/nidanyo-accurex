import { notFound, redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getNotice } from "@/lib/queries/inventory";
import { GENERAL_USE, REASON_LABEL, fmtQty } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { SimplePrintPage } from "@/components/print/simple-print";
import { formatMoney, money } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Goods Not Received notice" };

export default async function NoticePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.INVENTORY_VIEW)) redirect("/no-access");
  const { id } = await params;
  const [row, { lab, settings }] = await Promise.all([getNotice(user.labId, id), getLab(user.labId)]);
  if (!row) notFound();
  const { n, supplier, purchase } = row;
  return (
    <SimplePrintPage labId={user.labId} title="Goods Not Received Notice" subtitle={n.status === "cancelled" ? "CANCELLED" : undefined}>
      <div className="mb-4 flex justify-between gap-6">
        <div>
          <p className="text-[#647067]">To</p>
          <p className="text-[13px] font-semibold">{supplier.name}</p>
          {supplier.address && <p>{supplier.address}</p>}
          {supplier.phone && <p>Phone: {supplier.phone}</p>}
          {supplier.panNo && <p>PAN / VAT: {supplier.panNo}</p>}
        </div>
        <table className="self-start">
          <tbody>
            {[["GNR no.", n.code], ["Date", fmtDate(n.issuedAt)], ["Bill no.", purchase.billNo], ["Bill date", fmtDate(purchase.billDate)], ["Goods received on", fmtDate(purchase.receivedAt)], ["Purchase no.", purchase.code]].map(([k, v]) => (
              <tr key={k}><td className="pr-4 text-[#647067]">{k}</td><td className="font-semibold">{v}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mb-3">The goods below were billed to {lab?.name ?? "us"} but not received, or not accepted. Please deliver them or issue a credit note.</p>

      <table className="w-full border-collapse [&_td]:border [&_td]:border-[#0E1B14]/20 [&_td]:px-2 [&_td]:py-1.5 [&_th]:border [&_th]:border-[#0E1B14]/20 [&_th]:px-2 [&_th]:py-1.5">
        <thead><tr className="bg-[#F3F6F3] text-left"><th>S.N.</th><th>Item</th><th>Machine</th><th className="text-right">Billed</th><th className="text-right">Received</th><th className="text-right">Missing</th><th>Reason</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          {n.lines.map((l, i) => (
            <tr key={l.purchaseItemId} className="align-top">
              <td>{i + 1}</td>
              <td>{l.itemName}</td>
              <td>{l.machine ?? GENERAL_USE}</td>
              <td className="text-right">{fmtQty(l.billedQty)} {l.unit}</td>
              <td className="text-right">{fmtQty(l.receivedQty)}</td>
              <td className="text-right font-semibold">{fmtQty(l.shortQty)}</td>
              <td>{REASON_LABEL[l.reason]}{l.remark ? `: ${l.remark}` : ""}</td>
              <td className="text-right">{money(l.rate)}</td>
              <td className="text-right">{money(l.shortQty * l.rate)}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td colSpan={8} className="text-right">Total</td><td className="whitespace-nowrap text-right">{formatMoney(n.amount, settings?.currency ?? "NPR")}</td></tr>
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-[#647067]">Amounts are before discount and VAT.</p>
      {n.note && <p className="mt-4 whitespace-pre-line">{n.note}</p>}

      <div className="mt-16 grid grid-cols-3 gap-10">
        <div><p className="border-t border-[#0E1B14]/40 pt-1">Issued by</p>{n.issuedByName && <p className="text-[#647067]">{n.issuedByName}</p>}</div>
        <p className="border-t border-[#0E1B14]/40 pt-1">Approved by</p>
        <p className="border-t border-[#0E1B14]/40 pt-1">Received by (supplier)</p>
      </div>
    </SimplePrintPage>
  );
}
