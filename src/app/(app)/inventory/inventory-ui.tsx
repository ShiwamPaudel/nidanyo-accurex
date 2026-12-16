"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, PackageMinus, Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { saveInventoryItem, saveSupplier, addOpeningStock, issueStock, adjustLot } from "@/lib/actions/inventory-actions";
import { CATEGORY_LABEL, GENERAL_USE, fmtQty } from "@/lib/inventory";
import type { ItemCategory } from "@/db/schema";

export type Opt = { id: string; name: string };
type Result<T> = { ok: true; data: T; message?: string } | { ok: false; error: string };

/** Run a server action, show its message, then refresh the page. */
export function useInventoryAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const exec = <T,>(fn: () => Promise<Result<T>>, done: (data: T) => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message ?? "Saved");
      done(res.data);
      router.refresh();
    });
  return { pending, exec };
}

function Footer({ onClose, onSave, pending, label = "Save" }: { onClose: () => void; onSave: () => void; pending: boolean; label?: string }) {
  return (
    <>
      <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
      <Button onClick={onSave} loading={pending}>{label}</Button>
    </>
  );
}

const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}</label>
);

// ── Item ──────────────────────────────────────────────────────────────────

type ItemForm = { id?: string; name: string; category: ItemCategory; machineId: string | null; supplierId: string | null; unit: string; packSize: string | null; reorderLevel: number; isActive: boolean };

export function ItemButton({ item, machines, suppliers, defaultMachineId = null, onSaved }: { item?: ItemForm; machines: Opt[]; suppliers: Opt[]; defaultMachineId?: string | null; onSaved?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {item ? (
        <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit item" title="Edit item"><Pencil className="size-3.5" /></Button>
      ) : (
        <Button variant="outline" type="button" onClick={() => setOpen(true)}><Plus className="size-4" /> New item</Button>
      )}
      {open && <ItemModal item={item} machines={machines} suppliers={suppliers} defaultMachineId={defaultMachineId} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

function ItemModal({ item, machines, suppliers, defaultMachineId, onClose, onSaved }: { item?: ItemForm; machines: Opt[]; suppliers: Opt[]; defaultMachineId: string | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const { pending, exec } = useInventoryAction();
  const [f, setF] = useState(item ?? { name: "", category: "reagent" as ItemCategory, machineId: defaultMachineId, supplierId: null, unit: "kit", packSize: "", reorderLevel: 1, isActive: true });
  const [reorder, setReorder] = useState(String(f.reorderLevel));
  const set = <K extends keyof ItemForm>(k: K, v: ItemForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = () => exec(() => saveInventoryItem({ ...f, reorderLevel: Number(reorder), id: item?.id ?? null }), (d) => { onClose(); onSaved?.(d.id); });
  return (
    <Modal open onClose={onClose} title={item ? "Edit item" : "New item"} footer={<Footer onClose={onClose} onSave={save} pending={pending} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Machine" className="sm:col-span-2">
          <Select value={f.machineId ?? ""} onChange={(e) => set("machineId", e.target.value || null)} autoFocus>
            <option value="">{GENERAL_USE}</option>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>
        <Field label="Item name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Glucose reagent" /></Field>
        <Field label="Type">
          <Select value={f.category} onChange={(e) => set("category", e.target.value as ItemCategory)}>
            {Object.entries(CATEGORY_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Supplier">
          <Select value={f.supplierId ?? ""} onChange={(e) => set("supplierId", e.target.value || null)}>
            <option value="">Not set</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Unit" required><Input value={f.unit} onChange={(e) => set("unit", e.target.value)} placeholder="kit, box, bottle" /></Field>
        <Field label="Pack size"><Input value={f.packSize ?? ""} onChange={(e) => set("packSize", e.target.value)} placeholder="4 × 40 mL" /></Field>
        <Field label="Reorder at"><Input inputMode="decimal" value={reorder} onChange={(e) => setReorder(e.target.value)} /></Field>
        {item && <div className="flex items-end pb-2.5"><Check checked={f.isActive} onChange={(v) => set("isActive", v)}>Active</Check></div>}
      </div>
    </Modal>
  );
}

// ── Supplier ──────────────────────────────────────────────────────────────

type SupplierForm = { id?: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; address: string | null; panNo: string | null; isActive: boolean };

export function SupplierButton({ supplier, onSaved, label = "New supplier", variant = "primary" }: { supplier?: SupplierForm; onSaved?: (id: string) => void; label?: string; variant?: "primary" | "outline" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {supplier ? (
        <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit supplier" title="Edit supplier"><Pencil className="size-3.5" /></Button>
      ) : (
        <Button type="button" variant={variant} onClick={() => setOpen(true)}><Plus className="size-4" /> {label}</Button>
      )}
      {open && <SupplierModal supplier={supplier} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

function SupplierModal({ supplier, onClose, onSaved }: { supplier?: SupplierForm; onClose: () => void; onSaved?: (id: string) => void }) {
  const { pending, exec } = useInventoryAction();
  const [f, setF] = useState<SupplierForm>(supplier ?? { name: "", contactPerson: "", phone: "", email: "", address: "", panNo: "", isActive: true });
  const set = <K extends keyof SupplierForm>(k: K, v: SupplierForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = () => exec(() => saveSupplier({ ...f, id: supplier?.id ?? null }), (d) => { onClose(); onSaved?.(d.id); });
  return (
    <Modal open onClose={onClose} title={supplier ? "Edit supplier" : "New supplier"} footer={<Footer onClose={onClose} onSave={save} pending={pending} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Supplier name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Contact person"><Input value={f.contactPerson ?? ""} onChange={(e) => set("contactPerson", e.target.value)} /></Field>
        <Field label="Phone"><Input value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="PAN / VAT no."><Input value={f.panNo ?? ""} onChange={(e) => set("panNo", e.target.value)} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} /></Field>
        {supplier && <Check checked={f.isActive} onChange={(v) => set("isActive", v)}>Active</Check>}
      </div>
    </Modal>
  );
}

// ── Expiry ────────────────────────────────────────────────────────────────

/** Expiry is printed on packs in AD, so it is always picked in AD. */
export function ExpiryInput({ value, noExpiry, onChange, disabled, className }: { value: string; noExpiry: boolean; onChange: (v: { expiry: string; noExpiry: boolean }) => void; disabled?: boolean; className?: string }) {
  return (
    <div className="space-y-1">
      <Input type="date" aria-label="Expiry date" value={noExpiry ? "" : value} disabled={disabled || noExpiry} onChange={(e) => onChange({ expiry: e.target.value, noExpiry: false })} className={className} />
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" className="size-3.5 accent-[#075323]" checked={noExpiry} disabled={disabled} onChange={(e) => onChange({ expiry: value, noExpiry: e.target.checked })} /> No expiry</label>
    </div>
  );
}

// ── Opening stock ─────────────────────────────────────────────────────────

export function OpeningStockButton({ item }: { item: { id: string; name: string; unit: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Add opening stock" title="Add opening stock"><Archive className="size-3.5" /></Button>
      {open && <OpeningStockModal item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

function OpeningStockModal({ item, onClose }: { item: { id: string; name: string; unit: string }; onClose: () => void }) {
  const { pending, exec } = useInventoryAction();
  const [f, setF] = useState({ lotNo: "", expiry: "", noExpiry: false, qty: "", rate: "" });
  const save = () => {
    if (!f.expiry && !f.noExpiry) return void toast.error("Enter the expiry date, or tick “No expiry”.");
    exec(() => addOpeningStock({ itemId: item.id, lotNo: f.lotNo, expiry: f.noExpiry ? null : f.expiry, qty: Number(f.qty), rate: Number(f.rate) }), onClose);
  };
  return (
    <Modal open onClose={onClose} title={`Opening stock · ${item.name}`} description="For stock already on the shelf. Enter new bills under Purchases." size="sm" footer={<Footer onClose={onClose} onSave={save} pending={pending} label="Add" />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lot no." required><Input value={f.lotNo} onChange={(e) => setF({ ...f, lotNo: e.target.value })} autoFocus /></Field>
        <Field label="Expiry" required><ExpiryInput value={f.expiry} noExpiry={f.noExpiry} onChange={(v) => setF({ ...f, ...v })} /></Field>
        <Field label={`Quantity (${item.unit})`} required><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Rate"><Input inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

// ── Issue to machine ──────────────────────────────────────────────────────

type LotOpt = { id: string; lotNo: string; qty: number; expiry: string | null };
const lotText = (l: LotOpt, unit: string) => `${l.lotNo} · ${fmtQty(l.qty)} ${unit}${l.expiry ? ` · exp. ${l.expiry}` : ""}`;

export function IssueStockButton({ item, stock, lots, machines }: { item: { id: string; name: string; unit: string; machineId: string | null }; stock: number; lots: LotOpt[]; machines: Opt[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={stock <= 0}><PackageMinus className="size-3.5" /> Issue</Button>
      {open && <IssueModal item={item} stock={stock} lots={lots} machines={machines} onClose={() => setOpen(false)} />}
    </>
  );
}

function IssueModal({ item, stock, lots, machines, onClose }: { item: { id: string; name: string; unit: string; machineId: string | null }; stock: number; lots: LotOpt[]; machines: Opt[]; onClose: () => void }) {
  const { pending, exec } = useInventoryAction();
  const [f, setF] = useState({ machineId: item.machineId ?? "", lotId: "", qty: "1", note: "" });
  const save = () => exec(() => issueStock({ itemId: item.id, qty: Number(f.qty), machineId: f.machineId || null, lotId: f.lotId || null, note: f.note }), onClose);
  return (
    <Modal open onClose={onClose} title={`Issue · ${item.name}`} description={`${fmtQty(stock)} ${item.unit} in stock`} size="sm" footer={<Footer onClose={onClose} onSave={save} pending={pending} label="Issue" />}>
      <div className="space-y-3">
        <Field label="Issue to">
          <Select value={f.machineId} onChange={(e) => setF({ ...f, machineId: e.target.value })}>
            <option value="">{GENERAL_USE}</option>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>
        <Field label="Lot">
          <Select value={f.lotId} onChange={(e) => setF({ ...f, lotId: e.target.value })}>
            <option value="">Earliest expiry first</option>
            {lots.map((l) => <option key={l.id} value={l.id}>{lotText(l, item.unit)}</option>)}
          </Select>
        </Field>
        <Field label={`Quantity (${item.unit})`} required><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} autoFocus /></Field>
        <Field label="Remarks"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

// ── Stock count / discard ─────────────────────────────────────────────────

export function AdjustLotButton({ lots, unit, name }: { lots: LotOpt[]; unit: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} disabled={lots.length === 0} aria-label="Count or discard stock" title="Count or discard stock"><SlidersHorizontal className="size-3.5" /></Button>
      {open && <AdjustModal lots={lots} unit={unit} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function AdjustModal({ lots, unit, name, onClose }: { lots: LotOpt[]; unit: string; name: string; onClose: () => void }) {
  const { pending, exec } = useInventoryAction();
  const [lotId, setLotId] = useState(lots[0]?.id ?? "");
  const [reason, setReason] = useState<"count" | "expired" | "damaged">("count");
  const [qty, setQty] = useState(fmtQty(lots[0]?.qty ?? 0));
  const pick = (id: string, why: typeof reason) => {
    setLotId(id);
    setReason(why);
    setQty(why === "count" ? fmtQty(lots.find((l) => l.id === id)?.qty ?? 0) : "0");
  };
  return (
    <Modal open onClose={onClose} title={`Count or discard · ${name}`} size="sm" footer={<Footer onClose={onClose} onSave={() => exec(() => adjustLot({ lotId, qty: Number(qty), reason }), onClose)} pending={pending} />}>
      <div className="space-y-3">
        <Field label="Lot"><Select value={lotId} onChange={(e) => pick(e.target.value, reason)}>{lots.map((l) => <option key={l.id} value={l.id}>{lotText(l, unit)}</option>)}</Select></Field>
        <Field label="Reason">
          <Select value={reason} onChange={(e) => pick(lotId, e.target.value as typeof reason)}>
            <option value="count">Stock count</option>
            <option value="expired">Expired, discarded</option>
            <option value="damaged">Damaged, discarded</option>
          </Select>
        </Field>
        <Field label={`Quantity left (${unit})`}><Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
