import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listInventory, suggestOrderQty } from "@/lib/queries/inventory";
import { getLab } from "@/lib/queries/lab";
import { SimplePrintPage } from "@/components/print/simple-print";
import { formatMoney, money } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Purchase order" };

export default async function PurchaseOrderPage() {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.INVENTORY_VIEW)) redirect("/no-access");
  const [rows, { settings }] = await Promise.all([listInventory(user.labId), getLab(user.labId)]);
  const cur = settings?.currency ?? "NPR";
  const low = rows.filter((r) => r.item.isActive && r.status === "reorder");
  const bySupplier = new Map<string, typeof low>();
  for (const r of low) bySupplier.set(r.item.supplier ?? "Supplier not set", [...(bySupplier.get(r.item.supplier ?? "Supplier not set") ?? []), r]);
  let grand = 0;
  return (
    <SimplePrintPage labId={user.labId} title="Purchase Order (draft)" subtitle={`${fmtDate(new Date())} · ${low.length} item${low.length === 1 ? "" : "s"} at or below reorder level`}>
      {low.length === 0 && <p className="py-6 text-center text-[#647067]">Every item is above its reorder level — nothing to order.</p>}
      {[...bySupplier.entries()].map(([supplier, list]) => {
        const sub = list.reduce((s, r) => s + suggestOrderQty(r) * r.item.unitCost, 0);
        grand += sub;
        return (
          <div key={supplier} className="mb-4">
            <p className="mb-1 font-semibold">{supplier}</p>
            <table className="w-full border-collapse">
              <thead><tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]"><th className="py-1">Item</th><th className="py-1 text-right">In stock</th><th className="py-1 text-right">Reorder at</th><th className="py-1 text-right">Order qty</th><th className="py-1 text-right">Unit cost</th><th className="py-1 text-right">Amount</th></tr></thead>
              <tbody>
                {list.map((r) => {
                  const qty = suggestOrderQty(r);
                  return (
                    <tr key={r.item.id} className="border-b border-[#F0F2F0]">
                      <td className="py-0.5">{r.item.name}</td><td className="py-0.5 text-right">{Math.round(r.usableStock * 100) / 100} {r.item.unit}</td><td className="py-0.5 text-right">{r.item.reorderLevel}</td>
                      <td className="py-0.5 text-right font-semibold">{qty} {r.item.unit}</td><td className="py-0.5 text-right">{money(r.item.unitCost)}</td><td className="py-0.5 text-right">{money(qty * r.item.unitCost)}</td>
                    </tr>
                  );
                })}
                <tr><td colSpan={5} className="py-1 text-right text-[#647067]">Subtotal</td><td className="py-1 text-right font-semibold">{money(sub)}</td></tr>
              </tbody>
            </table>
          </div>
        );
      })}
      {low.length > 0 && <p className="mt-2 text-right text-[13px] font-bold">Estimated total: {formatMoney(grand, cur)}</p>}
      <p className="mt-3 text-[11px] text-[#647067]">Order quantities bring each item up to twice its reorder level or 30 days of current use, whichever is more.</p>
      <div className="mt-12 grid grid-cols-2 gap-10 text-[12px]"><p className="border-t border-[#0E1B14]/30 pt-1">Prepared by</p><p className="border-t border-[#0E1B14]/30 pt-1">Approved by</p></div>
    </SimplePrintPage>
  );
}
