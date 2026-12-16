"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { NepaliDateInput } from "@/components/ui/nepali-date-input";
import { recordPurchase } from "@/lib/actions/inventory-actions";
import { GENERAL_USE, REASON_LABEL, fmtQty, roundMoney, roundQty } from "@/lib/inventory";
import { money } from "@/lib/utils";
import type { ShortReason } from "@/db/schema";
import { ExpiryInput, ItemButton, SupplierButton, useInventoryAction, type Opt } from "../../inventory-ui";

type Item = { id: string; name: string; unit: string; packSize: string | null; machineId: string | null; rate: number };
type Line = { key: number; machineId: string; itemId: string; billed: string; received: string; lotNo: string; expiry: string; noExpiry: boolean; rate: string; reason: ShortReason; remark: string };

const num = (s: string) => Number(s) || 0;
const shortOf = (l: Line) => Math.max(0, roundQty(num(l.billed) - num(l.received)));
let nextKey = 1;
const blank = (machineId = ""): Line => ({ key: nextKey++, machineId, itemId: "", billed: "", received: "", lotNo: "", expiry: "", noExpiry: false, rate: "", reason: "not_received", remark: "" });

export function PurchaseForm({ machines, suppliers, items, today, cal, currency }: { machines: Opt[]; suppliers: Opt[]; items: Item[]; today: string; cal: "AD" | "BS"; currency: string }) {
  const router = useRouter();
  const { pending, exec } = useInventoryAction();
  const [head, setHead] = useState({ supplierId: "", billNo: "", billDate: today, receivedDate: today, discount: "", vat: "", notes: "" });
  const [lines, setLines] = useState<Line[]>(() => [blank(machines[0]?.id ?? "")]);
  const [issueNotice, setIssueNotice] = useState(true);
  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const subtotal = roundMoney(lines.reduce((s, l) => s + num(l.billed) * num(l.rate), 0));
  const total = roundMoney(subtotal - num(head.discount) + num(head.vat));
  const short = lines.filter((l) => l.itemId && shortOf(l) > 0);

  function pickItem(l: Line, itemId: string) {
    const rate = items.find((i) => i.id === itemId)?.rate;
    patch(l.key, { itemId, rate: l.rate || (rate ? String(rate) : "") });
  }

  /** Received follows billed until it is typed, as bills usually match. */
  function setBilled(l: Line, billed: string) {
    patch(l.key, l.received === l.billed ? { billed, received: billed } : { billed });
  }

  function save() {
    exec(
      () =>
        recordPurchase({
          ...head,
          discount: Number(head.discount),
          vat: Number(head.vat),
          issueNotice: issueNotice && short.length > 0,
          lines: lines.map((l) => ({ itemId: l.itemId, billedQty: Number(l.billed), receivedQty: Number(l.received), lotNo: l.lotNo, expiry: l.noExpiry ? null : l.expiry || null, noExpiry: l.noExpiry, rate: Number(l.rate), reason: l.reason, remark: l.remark })),
        }),
      (d) => {
        if (d.noticeId) window.open(`/print/gnr/${d.noticeId}`, "_blank");
        router.push(`/inventory/purchases/${d.id}`);
      },
    );
  }

  const dateInput = (value: string, onChange: (v: string) => void, label: string) =>
    cal === "BS" ? <NepaliDateInput value={value} onChange={onChange} ariaLabel={label} /> : <Input type="date" value={value} max={today} onChange={(e) => onChange(e.target.value)} aria-label={label} />;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Supplier" required>
            <div className="flex gap-2">
              <Select value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value })}>
                <option value="">Choose</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <SupplierButton label="New" variant="outline" onSaved={(supplierId) => setHead((h) => ({ ...h, supplierId }))} />
            </div>
          </Field>
          <Field label="Bill no." required><Input value={head.billNo} onChange={(e) => setHead({ ...head, billNo: e.target.value })} /></Field>
          <Field label="Bill date" required>{dateInput(head.billDate, (billDate) => setHead((h) => ({ ...h, billDate })), "Bill date")}</Field>
          <Field label="Received on" required>{dateInput(head.receivedDate, (receivedDate) => setHead((h) => ({ ...h, receivedDate })), "Received on")}</Field>
        </CardContent>
      </Card>

      <Card>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[1010px] text-sm">
            <thead className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-[160px] px-3 py-3">Machine</th>
                <th className="px-3 py-3">Item</th>
                <th className="w-[96px] px-3 py-3">Billed qty</th>
                <th className="w-[96px] px-3 py-3">Received qty</th>
                <th className="w-[116px] px-3 py-3">Lot no.</th>
                <th className="w-[156px] px-3 py-3">Expiry</th>
                <th className="w-[100px] px-3 py-3">Rate</th>
                <th className="w-[110px] px-3 py-3 text-right">Amount</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const it = items.find((i) => i.id === l.itemId);
                const missing = shortOf(l);
                const none = l.received !== "" && num(l.received) === 0;
                return (
                  <Fragment key={l.key}>
                    <tr className="border-t border-border align-top first:border-0">
                      <td className="px-3 py-2">
                        <Select aria-label="Machine" value={l.machineId} onChange={(e) => patch(l.key, { machineId: e.target.value, itemId: "", rate: "" })}>
                          {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          <option value="">{GENERAL_USE}</option>
                        </Select>
                      </td>
                      <td className="px-3 py-2">
                        <Select aria-label="Item" value={l.itemId} onChange={(e) => pickItem(l, e.target.value)}>
                          <option value="">Choose</option>
                          {items.filter((i) => (i.machineId ?? "") === l.machineId).map((i) => <option key={i.id} value={i.id}>{i.name}{i.packSize ? ` (${i.packSize})` : ""}</option>)}
                        </Select>
                        {it && <p className="mt-1 text-xs text-muted-foreground">Unit: {it.unit}</p>}
                      </td>
                      <td className="px-3 py-2"><Input aria-label="Billed quantity" inputMode="decimal" value={l.billed} onChange={(e) => setBilled(l, e.target.value)} /></td>
                      <td className="px-3 py-2"><Input aria-label="Received quantity" inputMode="decimal" value={l.received} onChange={(e) => patch(l.key, { received: e.target.value })} className={missing > 0 ? "border-amber-500" : undefined} /></td>
                      <td className="px-3 py-2"><Input aria-label="Lot number" value={l.lotNo} disabled={none} onChange={(e) => patch(l.key, { lotNo: e.target.value })} /></td>
                      <td className="px-3 py-2"><ExpiryInput value={l.expiry} noExpiry={l.noExpiry} disabled={none} onChange={(v) => patch(l.key, v)} /></td>
                      <td className="px-3 py-2"><Input aria-label="Rate" inputMode="decimal" value={l.rate} onChange={(e) => patch(l.key, { rate: e.target.value })} /></td>
                      <td className="px-3 py-4 text-right font-medium tabular">{money(num(l.billed) * num(l.rate))}</td>
                      <td className="py-2 pr-2">
                        <Button size="icon-sm" variant="ghost" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="size-3.5" /></Button>
                      </td>
                    </tr>
                    {l.itemId && missing > 0 && (
                      <tr className="bg-amber-50/60">
                        <td className="px-3 py-2 text-sm font-semibold text-amber-800">Missing {fmtQty(missing)} {it?.unit}</td>
                        <td className="px-3 py-2">
                          <Select aria-label="Reason" value={l.reason} onChange={(e) => patch(l.key, { reason: e.target.value as ShortReason })}>
                            {Object.entries(REASON_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                          </Select>
                        </td>
                        <td colSpan={7} className="px-3 py-2"><Input aria-label="Remarks" placeholder="Remarks" value={l.remark} onChange={(e) => patch(l.key, { remark: e.target.value })} /></td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border p-3">
          <Button type="button" variant="outline" onClick={() => setLines((ls) => [...ls, blank(ls[ls.length - 1]?.machineId ?? "")])}><Plus className="size-4" /> Add line</Button>
          <ItemButton machines={machines} suppliers={suppliers} defaultMachineId={lines[lines.length - 1]?.machineId || null} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardContent className="space-y-4 pt-5">
            <Field label="Remarks"><Input value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></Field>
            {short.length > 0 && (
              <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <input type="checkbox" className="mt-0.5 size-4 accent-[#075323]" checked={issueNotice} onChange={(e) => setIssueNotice(e.target.checked)} />
                <span><b>Issue GNR (Goods Not Received) notice</b><br />{short.length} item{short.length === 1 ? "" : "s"}, {currency} {money(short.reduce((s, l) => s + shortOf(l) * num(l.rate), 0))}</span>
              </label>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 pt-5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Amount</span><span className="tabular">{money(subtotal)}</span></div>
            <div className="flex items-center justify-between gap-3"><label htmlFor="discount" className="text-muted-foreground">Discount</label><Input id="discount" inputMode="decimal" className="h-9 w-32 text-right" value={head.discount} onChange={(e) => setHead({ ...head, discount: e.target.value })} /></div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="vat" className="text-muted-foreground">VAT</label>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setHead({ ...head, vat: String(roundMoney((subtotal - num(head.discount)) * 0.13)) })}>13%</Button>
                <Input id="vat" inputMode="decimal" className="h-9 w-32 text-right" value={head.vat} onChange={(e) => setHead({ ...head, vat: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold"><span>Bill total</span><span className="tabular">{currency} {money(total)}</span></div>
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end gap-2">
        <Link href="/inventory/purchases" className={buttonVariants({ variant: "outline" })}>Cancel</Link>
        <Button onClick={save} loading={pending}>Save purchase</Button>
      </div>
    </div>
  );
}
