import Link from "next/link";
import { Package, TriangleAlert, CalendarX, Banknote, ClipboardList } from "lucide-react";
import { asc, and, eq } from "drizzle-orm";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listInventory, recentMovements, CATEGORY_LABEL } from "@/lib/queries/inventory";
import { getLab } from "@/lib/queries/lab";
import { db } from "@/db/client";
import { tests } from "@/db/schema";
import { PageHeader } from "@/components/ui/page";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { fmtRelative } from "@/lib/datetime";
import { ItemButton, ReceiveStockButton, IssueStockButton, AdjustLotButton } from "./inventory-ui";

export const metadata = { title: "Inventory" };

const q = (n: number) => String(Math.round(n * 100) / 100);
const monthYear = (d: Date | number) => new Date(d).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "Asia/Kathmandu" });

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePermission(PERMISSIONS.INVENTORY_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const show = (await searchParams).show ?? "all";
  const [rows, moves, { settings }, testList] = await Promise.all([
    listInventory(user.labId),
    recentMovements(user.labId),
    getLab(user.labId),
    db.select({ id: tests.id, name: tests.name }).from(tests).where(and(eq(tests.labId, user.labId), eq(tests.isActive, true))).orderBy(asc(tests.name)),
  ]);
  const cur = settings?.currency ?? "NPR";
  const active = rows.filter((r) => r.item.isActive);
  const low = active.filter((r) => r.status === "reorder");
  const expiring = active.filter((r) => r.status === "expiring" || r.status === "expired");
  const list = show === "low" ? low : show === "expiring" ? expiring : show === "inactive" ? rows.filter((r) => !r.item.isActive) : active;
  const soon = Date.now() + 30 * 86400000;
  const itemOpts = active.map((r) => ({ id: r.item.id, name: r.item.name, unit: r.item.unit, unitCost: r.item.unitCost }));

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Reagents and consumables by lot and expiry — use is tracked against tests performed"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/print/purchase-order" target="_blank" className={buttonVariants({ variant: "outline" })}><ClipboardList className="size-4" /> Purchase order</Link>
            {canManage && <ItemButton tests={testList} />}
            {canManage && <ReceiveStockButton items={itemOpts} />}
          </div>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Items tracked" value={active.length} sub="reagents & consumables" icon={Package} tone="brand" />
        <StatCard label="Low stock" value={low.length} sub="at or below reorder level" icon={TriangleAlert} tone="danger" />
        <StatCard label="Expiring in 30 days" value={expiring.length} sub="use first (FEFO)" icon={CalendarX} tone="warning" />
        <StatCard label="Stock value" value={`${cur} ${Math.round(active.reduce((s, r) => s + r.value, 0)).toLocaleString("en-IN")}`} sub="at purchase price" icon={Banknote} tone="info" />
      </div>

      <div className="grid gap-6 2xl:grid-cols-[3fr_1fr]">
        <div>
          <div className="mb-4 flex justify-end">
            <FilterTabs param="show" options={[{ value: "all", label: "All" }, { value: "low", label: `Low stock (${low.length})` }, { value: "expiring", label: `Expiring (${expiring.length})` }, { value: "inactive", label: "Inactive" }]} />
          </div>
          {list.length === 0 ? (
            <EmptyState icon={Package} title="Nothing here" description={show === "all" ? "Add the reagents and consumables you want to track." : "No items match this filter."} />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>Item</TH><TH>Lot (FEFO)</TH><TH>Expiry</TH><TH className="text-right">In stock</TH><TH className="text-right">Reorder at</TH><TH className="text-right">Used / day</TH><TH className="text-right">Days left</TH><TH>Status</TH>{canManage && <TH className="text-right">Actions</TH>}</TR></THead>
                <TBody>
                  {list.map((r) => {
                    const exp = r.current?.expiryDate ? new Date(r.current.expiryDate).getTime() : null;
                    return (
                      <TR key={r.item.id}>
                        <TD className="min-w-[240px]">
                          <span className="font-medium">{r.item.name}</span>
                          <span className="block text-xs text-muted-foreground">{CATEGORY_LABEL[r.item.category]}{r.item.supplier ? ` · ${r.item.supplier}` : ""}{r.testName && r.item.testsPerUnit ? ` · ${r.item.testsPerUnit} ${r.testName} tests / ${r.item.unit}` : ""}</span>
                        </TD>
                        <TD className="whitespace-nowrap font-mono text-sm">
                          {r.current?.lotNo ?? "—"}
                          {r.lots.length > 1 && <span className="block font-sans text-xs text-muted-foreground">+{r.lots.length - 1} more lot{r.lots.length > 2 ? "s" : ""}</span>}
                        </TD>
                        <TD className={exp && exp <= soon ? "whitespace-nowrap font-semibold text-amber-700" : "whitespace-nowrap text-muted-foreground"}>{exp ? monthYear(exp) : "—"}</TD>
                        <TD className="whitespace-nowrap text-right tabular">{q(r.stock)} {r.item.unit}</TD>
                        <TD className="text-right tabular text-muted-foreground">{q(r.item.reorderLevel)}</TD>
                        <TD className="text-right tabular">{r.perDay ? q(r.perDay) : "—"}</TD>
                        <TD className={`text-right tabular ${r.daysLeft != null && r.daysLeft < 7 ? "font-semibold text-destructive" : ""}`}>{r.daysLeft == null ? "—" : Math.floor(r.daysLeft)}</TD>
                        <TD>
                          {r.status === "reorder" && <Badge tone="danger">Reorder</Badge>}
                          {r.status === "expired" && <Badge tone="danger">Expired lot</Badge>}
                          {r.status === "expiring" && <Badge tone="warning">Expiring</Badge>}
                          {r.status === "ok" && <Badge tone="success">OK</Badge>}
                        </TD>
                        {canManage && (
                          <TD>
                            <div className="flex justify-end gap-1">
                              <ReceiveStockButton items={itemOpts} itemId={r.item.id} compact />
                              <IssueStockButton item={{ id: r.item.id, name: r.item.name, unit: r.item.unit }} stock={r.stock} />
                              {r.lots.length > 0 && <AdjustLotButton lots={r.lots.map((l) => ({ id: l.id, lotNo: l.lotNo, qty: l.qtyRemaining, expiry: l.expiryDate ? monthYear(l.expiryDate) : null }))} unit={r.item.unit} name={r.item.name} />}
                              <ItemButton tests={testList} item={{ id: r.item.id, name: r.item.name, category: r.item.category, unit: r.item.unit, reorderLevel: r.item.reorderLevel, unitCost: r.item.unitCost, supplier: r.item.supplier, testId: r.item.testId, testsPerUnit: r.item.testsPerUnit, isActive: r.item.isActive }} />
                            </div>
                          </TD>
                        )}
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </div>
        <Card>
          <CardHeader><CardTitle>Recent movements</CardTitle></CardHeader>
          <CardContent className="space-y-0">
            {moves.length === 0 && <p className="text-sm text-muted-foreground">No stock movements yet.</p>}
            {moves.map(({ t, itemName, unit, lotNo }) => (
              <div key={t.id} className="border-b border-border/60 py-1.5 text-sm last:border-0">
                <div className="flex justify-between gap-2">
                  <span className="truncate font-medium">{itemName}</span>
                  <span className={`shrink-0 tabular font-semibold ${t.qty > 0 ? "text-brand-700" : "text-muted-foreground"}`}>{t.qty > 0 ? "+" : ""}{q(t.qty)} {unit}</span>
                </div>
                <p className="text-xs text-muted-foreground">{{ receive: "Received", issue: "Issued", usage: "Test usage", adjust: "Adjusted", expire: "Expired" }[t.type]}{lotNo ? ` · ${lotNo}` : ""}{t.note ? ` · ${t.note}` : ""} · {fmtRelative(t.at)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
