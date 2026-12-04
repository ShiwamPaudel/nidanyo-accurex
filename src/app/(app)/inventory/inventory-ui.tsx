"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PackagePlus, PackageMinus, Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { saveInventoryItem, receiveStock, issueStock, adjustLot } from "@/lib/actions/inventory-actions";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const exec = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, done: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.ok) { toast.success(res.message ?? "Saved"); done(); router.refresh(); } else toast.error(res.error);
    });
  return { pending, exec };
}

type ItemForm = { id?: string; name: string; category: "reagent" | "kit" | "consumable" | "media" | "control" | "other"; unit: string; reorderLevel: number; unitCost: number; supplier: string | null; testId: string | null; testsPerUnit: number | null; isActive: boolean };

export function ItemButton({ item, tests }: { item?: ItemForm; tests: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const { pending, exec } = useAction();
  const blank: ItemForm = { name: "", category: "reagent", unit: "kit", reorderLevel: 1, unitCost: 0, supplier: "", testId: null, testsPerUnit: null, isActive: true };
  const [f, setF] = useState<ItemForm>(item ?? blank);
  const set = <K extends keyof ItemForm>(k: K, v: ItemForm[K]) => setF((s) => ({ ...s, [k]: v }));
  return (
    <>
      {item ? <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit item"><Pencil className="size-3.5" /></Button> : <Button variant="outline" onClick={() => setOpen(true)}><Plus className="size-4" /> New item</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={item ? "Edit item" : "New inventory item"} size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => exec(() => saveInventoryItem({ ...f, id: item?.id ?? null }), () => { setOpen(false); if (!item) setF(blank); })}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Name" required><Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Glucose reagent · BS-240 (4 × 40 mL)" /></Field></div>
          <Field label="Category"><Select value={f.category} onChange={(e) => set("category", e.target.value as ItemForm["category"])}>{["reagent", "kit", "consumable", "media", "control", "other"].map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</Select></Field>
          <Field label="Stock unit" required hint="kit, box, can, pack…"><Input value={f.unit} onChange={(e) => set("unit", e.target.value)} /></Field>
          <Field label="Reorder at"><Input inputMode="decimal" value={f.reorderLevel} onChange={(e) => set("reorderLevel", Number(e.target.value))} /></Field>
          <Field label="Unit cost"><Input inputMode="decimal" value={f.unitCost} onChange={(e) => set("unitCost", Number(e.target.value))} /></Field>
          <div className="sm:col-span-2"><Field label="Supplier"><Input value={f.supplier ?? ""} onChange={(e) => set("supplier", e.target.value)} /></Field></div>
          <Field label="Used by test" hint="Approved results draw stock automatically">
            <Select value={f.testId ?? ""} onChange={(e) => set("testId", e.target.value || null)}>
              <option value="">— not linked —</option>
              {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Tests per unit"><Input inputMode="decimal" value={f.testsPerUnit ?? ""} disabled={!f.testId} onChange={(e) => set("testsPerUnit", e.target.value ? Number(e.target.value) : null)} placeholder="e.g. 160" /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Active</label>
        </div>
      </Modal>
    </>
  );
}

export function ReceiveStockButton({ items, itemId, compact }: { items: { id: string; name: string; unit: string; unitCost: number }[]; itemId?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const { pending, exec } = useAction();
  const [id, setId] = useState(itemId ?? items[0]?.id ?? "");
  const it = items.find((x) => x.id === id);
  const [lotNo, setLot] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  return (
    <>
      {compact ? (
        <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Receive stock" title="Receive stock"><PackagePlus className="size-3.5" /></Button>
      ) : (
        <Button onClick={() => setOpen(true)} disabled={items.length === 0}><PackagePlus className="size-4" /> Receive stock</Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Receive stock" size="md"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => exec(() => receiveStock({ itemId: id, lotNo, expiry: expiry || null, qty: Number(qty), unitCost: cost ? Number(cost) : null }), () => { setOpen(false); setLot(""); setExpiry(""); setQty(""); setCost(""); })}>Receive</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Item"><Select value={id} onChange={(e) => setId(e.target.value)} disabled={!!itemId}>{items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field></div>
          <Field label="Lot number" required><Input value={lotNo} onChange={(e) => setLot(e.target.value)} autoFocus /></Field>
          <Field label="Expiry"><Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
          <Field label={`Quantity (${it?.unit ?? "units"})`} required><Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Unit cost"><Input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder={String(it?.unitCost ?? "")} /></Field>
        </div>
      </Modal>
    </>
  );
}

export function IssueStockButton({ item, stock }: { item: { id: string; name: string; unit: string }; stock: number }) {
  const [open, setOpen] = useState(false);
  const { pending, exec } = useAction();
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  return (
    <>
      <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Issue stock" title="Issue to bench" disabled={stock <= 0}><PackageMinus className="size-3.5" /></Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Issue · ${item.name}`} size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => exec(() => issueStock({ itemId: item.id, qty: Number(qty), note }), () => setOpen(false))}>Issue</Button></>}>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">In stock: {Math.round(stock * 100) / 100} {item.unit}. The lot with the earliest expiry is used first.</p>
          <Field label={`Quantity (${item.unit})`}><Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
          <Field label="Issued to / note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Biochemistry bench" /></Field>
        </div>
      </Modal>
    </>
  );
}

export function AdjustLotButton({ lots, unit, name }: { lots: { id: string; lotNo: string; qty: number; expiry: string | null }[]; unit: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { pending, exec } = useAction();
  const [lotId, setLotId] = useState(lots[0]?.id ?? "");
  const lot = lots.find((l) => l.id === lotId);
  const [qty, setQty] = useState(String(lots[0]?.qty ?? 0));
  const [reason, setReason] = useState<"count" | "expired" | "damaged">("count");
  return (
    <>
      <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Adjust stock" title="Stock count / write-off"><SlidersHorizontal className="size-3.5" /></Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Adjust · ${name}`} size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => exec(() => adjustLot({ lotId, qty: Number(qty), reason }), () => setOpen(false))}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Lot"><Select value={lotId} onChange={(e) => { setLotId(e.target.value); setQty(String(lots.find((l) => l.id === e.target.value)?.qty ?? 0)); }}>{lots.map((l) => <option key={l.id} value={l.id}>{l.lotNo} · {Math.round(l.qty * 100) / 100} {unit}{l.expiry ? ` · exp ${l.expiry}` : ""}</option>)}</Select></Field>
          <Field label="Reason"><Select value={reason} onChange={(e) => { const r = e.target.value as typeof reason; setReason(r); if (r !== "count") setQty("0"); else setQty(String(lot?.qty ?? 0)); }}><option value="count">Physical stock count</option><option value="expired">Expired — discard</option><option value="damaged">Damaged — discard</option></Select></Field>
          <Field label={`Quantity now on shelf (${unit})`}><Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        </div>
      </Modal>
    </>
  );
}
