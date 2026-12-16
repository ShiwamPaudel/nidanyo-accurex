import Link from "next/link";
import { Package, TriangleAlert, CalendarX, Banknote, ClipboardList, PackagePlus } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listInventory, listSuppliers, machineOptions, type InventoryStatus } from "@/lib/queries/inventory";
import { CATEGORY_LABEL, GENERAL_USE, fmtQty } from "@/lib/inventory";
import { getLab } from "@/lib/queries/lab";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { SearchBar } from "@/components/ui/search-bar";
import { UrlSelect } from "@/components/ui/url-select";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDate } from "@/lib/datetime";
import { ItemButton, OpeningStockButton, IssueStockButton, AdjustLotButton } from "./inventory-ui";

export const metadata = { title: "Inventory" };

const STATUS: Record<InventoryStatus, { label: string; tone: "danger" | "warning" | "success" }> = {
  reorder: { label: "Low stock", tone: "danger" },
  expired: { label: "Expired lot", tone: "danger" },
  expiring: { label: "Expiring soon", tone: "warning" },
  ok: { label: "In stock", tone: "success" },
};

export default async function StockPage({ searchParams }: { searchParams: Promise<{ show?: string; machine?: string; q?: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const { show = "all", machine = "all", q = "" } = await searchParams;
  const [rows, machines, supplierRows, { settings }] = await Promise.all([listInventory(user.labId), machineOptions(user.labId), listSuppliers(user.labId), getLab(user.labId)]);
  const term = q.trim().toLowerCase();
  const scoped = rows.filter(
    (r) => (machine === "all" || (machine === "general" ? !r.item.machineId : r.item.machineId === machine)) && (!term || `${r.item.name} ${r.supplierName ?? ""} ${r.lots.map((l) => l.lotNo).join(" ")}`.toLowerCase().includes(term)),
  );
  const active = scoped.filter((r) => r.item.isActive);
  const low = active.filter((r) => r.status === "reorder");
  const expiring = active.filter((r) => r.hasExpiry);
  const list = show === "low" ? low : show === "expiring" ? expiring : show === "inactive" ? scoped.filter((r) => !r.item.isActive) : active;
  const machineOpts = machines.filter((m) => m.isActive).map(({ id, name }) => ({ id, name }));
  const supplierOpts = supplierRows.filter((s) => s.isActive).map(({ id, name }) => ({ id, name }));

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Items" value={active.length} icon={Package} tone="brand" />
        <StatCard label="Low stock" value={low.length} icon={TriangleAlert} tone="danger" />
        <StatCard label="Expired or expiring in 30 days" value={expiring.length} icon={CalendarX} tone="warning" />
        <StatCard label="Stock value" value={`${settings?.currency ?? "NPR"} ${Math.round(active.reduce((s, r) => s + r.value, 0)).toLocaleString("en-IN")}`} icon={Banknote} tone="info" />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBar placeholder="Search item, lot or supplier" className="sm:max-w-[260px]" />
        <UrlSelect param="machine" label="Machine" options={[{ value: "all", label: "All machines" }, ...machines.map((m) => ({ value: m.id, label: m.name })), { value: "general", label: GENERAL_USE }]} />
        <FilterTabs param="show" options={[{ value: "all", label: "All" }, { value: "low", label: "Low stock" }, { value: "expiring", label: "Expiring" }, { value: "inactive", label: "Inactive" }]} />
        <div className="ml-auto flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          <Link href="/print/purchase-order" target="_blank" className={buttonVariants({ variant: "outline" })}><ClipboardList className="size-4" /> Order list</Link>
          {canManage && <ItemButton machines={machineOpts} suppliers={supplierOpts} defaultMachineId={machineOpts.some((m) => m.id === machine) ? machine : null} />}
          {canManage && <Link href="/inventory/purchases/new" className={buttonVariants()}><PackagePlus className="size-4" /> New purchase</Link>}
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState icon={Package} title={rows.length === 0 ? "No items yet" : "No items found"} description={rows.length === 0 && canManage ? "Add the reagents and consumables of each machine." : undefined} />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR><TH>Item</TH><TH>Machine</TH><TH>Lot</TH><TH>Expiry</TH><TH className="text-right">Lot qty</TH><TH className="text-right">In stock</TH><TH className="text-right">Reorder at</TH><TH className="text-right">Used (30 days)</TH><TH>Status</TH>{canManage && <TH />}</TR>
            </THead>
            <TBody>
              {list.map((r) => (
                <TR key={r.item.id}>
                  <TD className="min-w-[170px]">
                    <span className="font-medium">{r.item.name}</span>
                    <span className="block text-xs text-muted-foreground">{[CATEGORY_LABEL[r.item.category], r.item.packSize, r.supplierName].filter(Boolean).join(" · ")}</span>
                  </TD>
                  <TD className={r.machineName ? "" : "text-muted-foreground"}>{r.machineName ?? GENERAL_USE}</TD>
                  <TD className="whitespace-nowrap font-mono text-[13px] leading-6">{r.lots.length ? r.lots.map((l) => <span key={l.id} className="block">{l.lotNo}</span>) : "—"}</TD>
                  <TD className="whitespace-nowrap leading-6">
                    {r.lots.length
                      ? r.lots.map((l) => (
                          <span key={l.id} className={`block ${l.state === "expired" ? "font-semibold text-destructive" : l.state === "expiring" ? "font-semibold text-amber-700" : ""}`}>{l.expiryDate ? fmtDate(l.expiryDate, "AD") : "No expiry"}</span>
                        ))
                      : "—"}
                  </TD>
                  <TD className="text-right leading-6 tabular">{r.lots.length ? r.lots.map((l) => <span key={l.id} className="block">{fmtQty(l.qtyRemaining)}</span>) : "—"}</TD>
                  <TD className="whitespace-nowrap text-right font-semibold tabular">{fmtQty(r.usableStock)} {r.item.unit}</TD>
                  <TD className="text-right tabular text-muted-foreground">{fmtQty(r.item.reorderLevel)}</TD>
                  <TD className="text-right tabular text-muted-foreground">{r.used30 ? fmtQty(r.used30) : "—"}</TD>
                  <TD><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></TD>
                  {canManage && (
                    <TD>
                      <div className="flex justify-end gap-1">
                        <IssueStockButton
                          item={{ id: r.item.id, name: r.item.name, unit: r.item.unit, machineId: r.item.machineId }}
                          stock={r.usableStock}
                          lots={r.lots.filter((l) => l.state !== "expired").map((l) => ({ id: l.id, lotNo: l.lotNo, qty: l.qtyRemaining, expiry: l.expiryDate ? fmtDate(l.expiryDate, "AD") : null }))}
                          machines={machineOpts}
                        />
                        <AdjustLotButton lots={r.lots.map((l) => ({ id: l.id, lotNo: l.lotNo, qty: l.qtyRemaining, expiry: l.expiryDate ? fmtDate(l.expiryDate, "AD") : null }))} unit={r.item.unit} name={r.item.name} />
                        <OpeningStockButton item={{ id: r.item.id, name: r.item.name, unit: r.item.unit }} />
                        <ItemButton
                          machines={machineOpts}
                          suppliers={supplierOpts}
                          item={{ id: r.item.id, name: r.item.name, category: r.item.category, machineId: r.item.machineId, supplierId: r.item.supplierId, unit: r.item.unit, packSize: r.item.packSize, reorderLevel: r.item.reorderLevel, isActive: r.item.isActive }}
                        />
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
