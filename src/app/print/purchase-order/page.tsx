import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listInventory, suggestOrderQty } from "@/lib/queries/inventory";
import { GENERAL_USE, fmtQty } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { SimplePrintPage } from "@/components/print/simple-print";
import { formatMoney, money } from "@/lib/utils";
import { fmtDate } from "@/lib/datetime";

export const metadata = { title: "Order list" };

export default async function PurchaseOrderPage() {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.INVENTORY_VIEW)) redirect("/no-access");
  const [rows, { settings }] = await Promise.all([listInventory(user.labId), getLab(user.labId)]);
  const low = rows.filter((r) => r.item.isActive && r.status === "reorder").map((r) => ({ ...r, qty: suggestOrderQty(r) }));
  const bySupplier = new Map<string, typeof low>();
  for (const r of low) {
    const supplier = r.supplierName ?? "Supplier not set";
    bySupplier.set(supplier, [...(bySupplier.get(supplier) ?? []), r]);
  }
  const total = low.reduce((s, r) => s + r.qty * r.item.unitCost, 0);
  return (
    <SimplePrintPage labId={user.labId} title="Order List" subtitle={fmtDate(new Date())}>
      {low.length === 0 && <p className="py-6 text-center text-[#647067]">No items are low in stock.</p>}
      {[...bySupplier.entries()].map(([supplier, list]) => (
        <div key={supplier} className="mb-4">
          <p className="mb-1 font-semibold">{supplier}</p>
          <table className="w-full border-collapse">
            <thead><tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]"><th className="py-1">Item</th><th className="py-1">Machine</th><th className="py-1 text-right">In stock</th><th className="py-1 text-right">Order qty</th><th className="py-1 text-right">Last rate</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.item.id} className="border-b border-[#F0F2F0]">
                  <td className="py-1">{r.item.name}{r.item.packSize ? ` (${r.item.packSize})` : ""}</td><td className="py-1">{r.machineName ?? GENERAL_USE}</td><td className="py-1 text-right">{fmtQty(r.usableStock)}</td>
                  <td className="py-1 text-right font-semibold">{r.qty} {r.item.unit}</td><td className="py-1 text-right">{money(r.item.unitCost)}</td><td className="py-1 text-right">{money(r.qty * r.item.unitCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {low.length > 0 && <p className="mt-2 text-right text-[13px] font-bold">Estimated total: {formatMoney(total, settings?.currency ?? "NPR")}</p>}
      <div className="mt-12 grid grid-cols-2 gap-10"><p className="border-t border-[#0E1B14]/30 pt-1">Prepared by</p><p className="border-t border-[#0E1B14]/30 pt-1">Approved by</p></div>
    </SimplePrintPage>
  );
}
