"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Boxes, Calculator, Plus, ReceiptText, StickyNote, Trash2, type LucideIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { NepaliDateInput } from "@/components/ui/nepali-date-input";
import { recordPurchase } from "@/lib/actions/inventory-actions";
import { GENERAL_USE, REASON_LABEL, fmtQty, roundMoney, roundQty } from "@/lib/inventory";
import { cn, money } from "@/lib/utils";
import type { ShortReason } from "@/db/schema";
import { ExpiryInput, ItemButton, SupplierButton, useInventoryAction, type Opt } from "../../inventory-ui";

type Item = { id: string; name: string; unit: string; packSize: string | null; machineId: string | null; rate: number };
type Line = { key: number; machineId: string; itemId: string; billed: string; received: string; lotNo: string; expiry: string; noExpiry: boolean; rate: string; reason: ShortReason; remark: string };

/** Nepal VAT. */
const VAT_PERCENT = 13;
const num = (s: string) => Number(s) || 0;
const shortOf = (l: Line) => Math.max(0, roundQty(num(l.billed) - num(l.received)));
let nextKey = 1;
const blank = (machineId = ""): Line => ({ key: nextKey++, machineId, itemId: "", billed: "", received: "", lotNo: "", expiry: "", noExpiry: false, rate: "", reason: "not_received", remark: "" });

export function PurchaseForm({ machines, suppliers, items, today, cal, currency, canPay = false }: { machines: Opt[]; suppliers: Opt[]; items: Item[]; today: string; cal: "AD" | "BS"; currency: string; canPay?: boolean }) {
  const router = useRouter();
  const { pending, exec } = useInventoryAction();
  const [head, setHead] = useState({ supplierId: "", billNo: "", billDate: today, receivedDate: today, discount: "", notes: "" });
  const [lines, setLines] = useState<Line[]>(() => [blank(machines[0]?.id ?? "")]);
  // `typed` is the amount on the bill when it differs from the calculated 13%.
  const [vat, setVat] = useState<{ on: boolean; typed: string | null }>({ on: false, typed: null });
  const [issueNotice, setIssueNotice] = useState(true);
  // Paid on the spot? "none" = on credit, settled later in Accounts → Suppliers.
  const [pay, setPay] = useState<{ account: "none" | "cash" | "bank"; amount: string; reference: string }>({ account: "none", amount: "", reference: "" });
  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const subtotal = roundMoney(lines.reduce((s, l) => s + num(l.billed) * num(l.rate), 0));
  const vatAuto = roundMoney(Math.max(0, subtotal - num(head.discount)) * (VAT_PERCENT / 100));
  const vatAmount = !vat.on ? 0 : vat.typed === null ? vatAuto : Number(vat.typed);
  const total = roundMoney(subtotal - num(head.discount) + (vatAmount || 0));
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
          vat: vatAmount,
          issueNotice: issueNotice && short.length > 0,
          payNow: pay.account !== "none" ? { account: pay.account, amount: pay.amount === "" ? total : Number(pay.amount), reference: pay.reference || null } : null,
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

  const line = (l: Line, n: number) => {
    const it = items.find((i) => i.id === l.itemId);
    const missing = shortOf(l);
    const none = l.received !== "" && num(l.received) === 0;
    return (
      <div key={l.key} className="border-t border-border first:border-0">
        <div className="flex items-center justify-between bg-muted/40 px-4 py-1.5 xl:hidden">
          <p className="text-xs font-semibold text-muted-foreground">Item {n + 1}</p>
          <RemoveLine disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
        </div>
        <div className={cn("grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 xl:items-start xl:px-4 xl:py-3", COLS)}>
          <Cell label="Machine" className="col-span-2 xl:col-span-1">
            <Select aria-label="Machine" value={l.machineId} onChange={(e) => patch(l.key, { machineId: e.target.value, itemId: "", rate: "" })}>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              <option value="">{GENERAL_USE}</option>
            </Select>
          </Cell>
          <Cell label="Item" className="col-span-2 xl:col-span-1">
            <Select aria-label="Item" value={l.itemId} onChange={(e) => pickItem(l, e.target.value)}>
              <option value="">Choose</option>
              {items.filter((i) => (i.machineId ?? "") === l.machineId).map((i) => <option key={i.id} value={i.id}>{i.name}{i.packSize ? ` (${i.packSize})` : ""}</option>)}
            </Select>
            {it && <p className="mt-1 text-xs text-muted-foreground">Unit: {it.unit}</p>}
          </Cell>
          <Cell label="Billed qty"><Input aria-label="Billed quantity" inputMode="decimal" value={l.billed} onChange={(e) => setBilled(l, e.target.value)} /></Cell>
          <Cell label="Received qty"><Input aria-label="Received quantity" inputMode="decimal" value={l.received} onChange={(e) => patch(l.key, { received: e.target.value })} className={missing > 0 ? "border-amber-500" : undefined} /></Cell>
          <Cell label="Lot no."><Input aria-label="Lot number" value={l.lotNo} disabled={none} onChange={(e) => patch(l.key, { lotNo: e.target.value })} /></Cell>
          <Cell label="Expiry"><ExpiryInput value={l.expiry} noExpiry={l.noExpiry} disabled={none} onChange={(v) => patch(l.key, v)} /></Cell>
          <Cell label="Rate"><Input aria-label="Rate" inputMode="decimal" value={l.rate} onChange={(e) => patch(l.key, { rate: e.target.value })} /></Cell>
          <Cell label="Amount"><p className="flex h-10 items-center font-semibold tabular max-sm:h-11 xl:justify-end">{money(num(l.billed) * num(l.rate))}</p></Cell>
          <div className="hidden xl:block"><RemoveLine disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} /></div>
        </div>
        {l.itemId && missing > 0 && (
          <div className="mx-4 mb-4 grid items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:grid-cols-[auto_200px_1fr]">
            <p className="text-sm font-semibold text-amber-800 sm:pr-2">Missing {fmtQty(missing)} {it?.unit}</p>
            <Select aria-label="Reason" value={l.reason} onChange={(e) => patch(l.key, { reason: e.target.value as ShortReason })}>
              {Object.entries(REASON_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
            <Input aria-label="Remarks" placeholder="Remarks" value={l.remark} onChange={(e) => patch(l.key, { remark: e.target.value })} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="hidden items-center gap-2 sm:flex">
        <Link href="/inventory/purchases" aria-label="Back to purchases" className={buttonVariants({ variant: "ghost", size: "icon-sm" })}><ArrowLeft /></Link>
        <h2 className="text-lg font-bold tracking-tight">New purchase</h2>
      </div>

      <Section icon={ReceiptText} title="Bill details">
        <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <Field label="Supplier" required>
            <div className="flex gap-2">
              <Select aria-label="Supplier" value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value })}>
                <option value="">Choose</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <SupplierButton label="New" variant="outline" onSaved={(supplierId) => setHead((h) => ({ ...h, supplierId }))} />
            </div>
          </Field>
          <Field label="Bill no." required><Input aria-label="Bill number" value={head.billNo} onChange={(e) => setHead({ ...head, billNo: e.target.value })} /></Field>
          <Field label="Bill date" required>{dateInput(head.billDate, (billDate) => setHead((h) => ({ ...h, billDate })), "Bill date")}</Field>
          <Field label="Received on" required>{dateInput(head.receivedDate, (receivedDate) => setHead((h) => ({ ...h, receivedDate })), "Received on")}</Field>
        </div>
      </Section>

      <Section icon={Boxes} title="Items" note={`${lines.length} line${lines.length === 1 ? "" : "s"}`}>
        <div className={cn("hidden gap-3 border-b border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground xl:grid", COLS)}>
          <span>Machine</span><span>Item</span><span>Billed qty</span><span>Received qty</span><span>Lot no.</span><span>Expiry</span><span>Rate</span><span className="text-right">Amount</span><span />
        </div>
        {lines.map(line)}
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 p-3 max-sm:[&>*]:flex-1">
          <Button type="button" variant="subtle" onClick={() => setLines((ls) => [...ls, blank(ls[ls.length - 1]?.machineId ?? "")])}><Plus className="size-4" /> Add line</Button>
          <ItemButton machines={machines} suppliers={suppliers} defaultMachineId={lines[lines.length - 1]?.machineId || null} />
        </div>
      </Section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section icon={StickyNote} title="Remarks">
          <div className="space-y-4 p-4">
            <Textarea aria-label="Remarks" value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} />
            {short.length > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <input type="checkbox" className="mt-0.5" checked={issueNotice} onChange={(e) => setIssueNotice(e.target.checked)} />
                <span><b>Issue GNR (Goods Not Received) notice</b><br />{short.length} item{short.length === 1 ? "" : "s"}, {currency} {money(short.reduce((s, l) => s + shortOf(l) * num(l.rate), 0))}</span>
              </label>
            )}
          </div>
        </Section>

        <Section icon={Calculator} title="Total">
          <div className="space-y-3 p-4 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Amount</span><span className="font-medium tabular">{money(subtotal)}</span></div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="discount" className="text-muted-foreground">Discount</label>
              <Input id="discount" inputMode="decimal" placeholder="0.00" className="w-36 text-right tabular" value={head.discount} onChange={(e) => setHead({ ...head, discount: e.target.value })} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2.5 font-medium">
                <input type="checkbox" checked={vat.on} onChange={(e) => setVat({ on: e.target.checked, typed: null })} />
                VAT {VAT_PERCENT}%
              </label>
              <Input aria-label="VAT amount" inputMode="decimal" placeholder="0.00" disabled={!vat.on} className="w-36 text-right tabular" value={vat.on ? (vat.typed ?? String(vatAuto)) : ""} onChange={(e) => setVat({ on: true, typed: e.target.value })} />
            </div>
            {vat.on && vat.typed !== null && num(vat.typed) !== vatAuto && (
              <p className="text-right text-xs text-muted-foreground">
                {VAT_PERCENT}% is {money(vatAuto)}.{" "}
                <button type="button" onClick={() => setVat({ on: true, typed: null })} className="font-semibold text-info hover:underline">Use this</button>
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border bg-brand-50 px-4 py-3">
            <span className="font-semibold">Bill total</span>
            <span className="text-xl font-bold text-brand-700 tabular">{currency} {money(total)}</span>
          </div>
          {canPay && (
            <div className="space-y-2.5 border-t border-border p-4 text-sm">
              <p className="font-medium">Paid now?</p>
              <div role="group" aria-label="Paid now" className="grid grid-cols-3 gap-1.5">
                {([["none", "Not yet"], ["cash", "Cash"], ["bank", "Bank"]] as const).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={pay.account === v} onClick={() => setPay({ ...pay, account: v })}
                    className={cn("h-9 rounded-lg border text-sm font-medium transition-colors", pay.account === v ? "border-brand-600 bg-brand-50 text-brand-700" : "border-border text-muted-foreground hover:border-brand-600")}>
                    {label}
                  </button>
                ))}
              </div>
              {pay.account !== "none" && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Amount paid"><Input inputMode="decimal" placeholder={money(total)} className="text-right tabular" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
                  <Field label="Reference"><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Optional" /></Field>
                </div>
              )}
              <p className="text-xs text-muted-foreground">{pay.account === "none" ? "The bill is owed to the supplier until it is paid in Accounts → Supplier payments." : `Leave the amount empty to pay the full ${money(total)}.`}</p>
            </div>
          )}
          <div className="flex gap-2 border-t border-border p-4">
            <Link href="/inventory/purchases" className={buttonVariants({ variant: "outline", className: "flex-1" })}>Cancel</Link>
            <Button onClick={save} loading={pending} className="flex-[2]">Save purchase</Button>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** Line columns on a wide screen; narrower screens stack the same boxes with their own labels. */
const COLS = "xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.7fr)_76px_92px_minmax(0,0.9fr)_148px_92px_96px_32px]";

function Section({ icon: Icon, title, note, children }: { icon: LucideIcon; title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="flex items-center gap-2.5 rounded-t-xl border-b border-border bg-muted/60 px-4 py-3">
        <Icon className="size-4 text-brand-700" />
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <span className="ml-auto text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </Card>
  );
}

function Cell({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground xl:hidden">{label}</p>
      {children}
    </div>
  );
}

function RemoveLine({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove line" title="Remove line" disabled={disabled} onClick={onClick} className="text-muted-foreground hover:text-destructive xl:mt-1"><Trash2 /></Button>;
}
