import { notFound, redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getInvoice, CLIENT_TYPE_LABEL } from "@/lib/queries/clients";
import { getLab } from "@/lib/queries/lab";
import { SimplePrintPage } from "@/components/print/simple-print";
import { formatMoney, money } from "@/lib/utils";
import { fmtPrintDate } from "@/lib/datetime";

export const metadata = { title: "Invoice" };

export default async function InvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.CLIENT_VIEW)) redirect("/no-access");
  const { id } = await params;
  const data = await getInvoice(user.labId, id);
  if (!data) notFound();
  const { invoice: inv, client, lines, balance } = data;
  const { settings } = await getLab(user.labId);
  const cur = settings?.currency ?? "NPR";
  const gross = lines.reduce((s, l) => s + l.subtotal, 0);
  const disc = lines.reduce((s, l) => s + l.discount, 0);

  return (
    <SimplePrintPage labId={user.labId} title="Client Invoice" subtitle={`${inv.code} · ${fmtPrintDate(inv.periodStart)} – ${fmtPrintDate(inv.periodEnd)}`}>
      <div className="grid grid-cols-2 gap-4 border-y border-[#0E1B14]/12 py-2 text-[13px]">
        <div>
          <p className="text-[#647067]">Bill to</p>
          <p className="font-semibold">{client?.name}</p>
          <p>{CLIENT_TYPE_LABEL[client?.type ?? ""] ?? ""}{client?.address ? ` · ${client.address}` : ""}</p>
          {client?.contactPerson && <p>Attn: {client.contactPerson}{client.phone ? ` · ${client.phone}` : ""}</p>}
        </div>
        <div className="text-right">
          <p><span className="text-[#647067]">Invoice no: </span><span className="font-semibold">{inv.code}</span></p>
          <p><span className="text-[#647067]">Issued: </span>{fmtPrintDate(inv.createdAt)}</p>
          <p><span className="text-[#647067]">Due date: </span><span className="font-semibold">{fmtPrintDate(inv.dueDate)}</span></p>
          <p><span className="text-[#647067]">Price list: </span>{client?.priceListName ?? "Standard"}</p>
        </div>
      </div>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]">
            <th className="py-1">#</th><th className="py-1">Date</th><th className="py-1">Visit / Bill</th><th className="py-1">Patient</th>
            <th className="py-1 text-right">Rate</th><th className="py-1 text-right">Discount</th><th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.billCode} className="border-b border-[#F0F2F0]">
              <td className="py-0.5">{i + 1}</td>
              <td className="py-0.5">{fmtPrintDate(l.createdAt)}</td>
              <td className="py-0.5">{l.visitCode} · {l.billCode}</td>
              <td className="py-0.5">{l.patientName}</td>
              <td className="py-0.5 text-right tabular">{money(l.subtotal)}</td>
              <td className="py-0.5 text-right tabular">{money(l.discount)}</td>
              <td className="py-0.5 text-right tabular font-semibold">{money(l.grandTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-3 w-[70mm] space-y-0.5 text-[13px]">
        <div className="flex justify-between"><span>Gross</span><span className="tabular">{money(gross)}</span></div>
        <div className="flex justify-between"><span>Price-list discount</span><span className="tabular">– {money(disc)}</span></div>
        <div className="flex justify-between border-t border-[#0E1B14]/15 pt-1 font-bold"><span>Invoice total</span><span className="tabular">{formatMoney(inv.amount, cur)}</span></div>
        <div className="flex justify-between font-semibold" style={{ color: balance > 0 ? "#FF3131" : "#075323" }}><span>Balance due</span><span className="tabular">{formatMoney(balance, cur)}</span></div>
      </div>
      <p className="mt-6 text-[11px] text-[#647067]">{lines.length} visit{lines.length === 1 ? "" : "s"} in this period. Please quote the invoice number with your payment.</p>
    </SimplePrintPage>
  );
}
