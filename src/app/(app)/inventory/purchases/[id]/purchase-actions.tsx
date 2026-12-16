"use client";

import { useState } from "react";
import { FileWarning, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cancelPurchase, closeNotice, issueNotice, receiveMissingGoods } from "@/lib/actions/inventory-actions";
import { fmtQty } from "@/lib/inventory";
import { ExpiryInput, useInventoryAction } from "../../inventory-ui";

export function IssueNoticeButton({ purchaseId }: { purchaseId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { pending, exec } = useInventoryAction();
  return (
    <>
      <Button onClick={() => setOpen(true)}><FileWarning className="size-4" /> Issue GNR</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Issue Goods Not Received notice" size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={() => exec(() => issueNotice({ purchaseId, note }), (d) => { setOpen(false); window.open(`/print/gnr/${d.id}`, "_blank"); })}>Issue</Button></>}>
        <Field label="Message to supplier"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional" autoFocus /></Field>
      </Modal>
    </>
  );
}

export function CancelPurchaseButton({ id, code }: { id: string; code: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, exec } = useInventoryAction();
  return (
    <>
      <Button variant="ghost" className="text-destructive" onClick={() => setOpen(true)}>Cancel purchase</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Cancel ${code}?`} description="Its stock will be removed." size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Back</Button><Button variant="danger" loading={pending} onClick={() => exec(() => cancelPurchase({ id, reason }), () => setOpen(false))}>Cancel purchase</Button></>}>
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}

export function CloseNoticeButton({ noticeId, how }: { noticeId: string; how: "credited" | "cancelled" }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { pending, exec } = useInventoryAction();
  const credit = how === "credited";
  return (
    <>
      <Button size="sm" variant={credit ? "outline" : "ghost"} className={credit ? undefined : "text-destructive"} onClick={() => setOpen(true)}>{credit ? "Credit note received" : "Cancel notice"}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={credit ? "Credit note received" : "Cancel notice"} size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Back</Button><Button variant={credit ? "primary" : "danger"} loading={pending} onClick={() => exec(() => closeNotice({ noticeId, how, note }), () => setOpen(false))}>{credit ? "Save" : "Cancel notice"}</Button></>}>
        <Field label={credit ? "Credit note no." : "Reason"} required><Input value={note} onChange={(e) => setNote(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}

type Pending = { id: string; itemName: string; unit: string; missing: number };

export function ReceiveMissingButton(props: { noticeId: string; code: string; lines: Pending[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><PackageCheck className="size-4" /> Goods delivered</Button>
      {open && <ReceiveMissingModal {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReceiveMissingModal({ noticeId, code, lines, onClose }: { noticeId: string; code: string; lines: Pending[]; onClose: () => void }) {
  const { pending, exec } = useInventoryAction();
  const [rows, setRows] = useState(() => lines.map((l) => ({ purchaseItemId: l.id, qty: fmtQty(l.missing), lotNo: "", expiry: "", noExpiry: false })));
  const patch = (i: number, p: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const save = () => exec(() => receiveMissingGoods({ noticeId, lines: rows.map((r) => ({ ...r, qty: Number(r.qty), expiry: r.noExpiry ? null : r.expiry || null })) }), onClose);
  return (
    <Modal open onClose={onClose} title={`Goods delivered · ${code}`} size="lg" footer={<><Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button><Button onClick={save} loading={pending}>Add to stock</Button></>}>
      <div className="space-y-4">
        {lines.map((l, i) => (
          <div key={l.id} className="border-b border-border pb-4 last:border-0 last:pb-0">
            <p className="mb-2 text-sm font-medium">{l.itemName} <span className="text-muted-foreground">· {fmtQty(l.missing)} {l.unit} pending</span></p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Quantity"><Input inputMode="decimal" value={rows[i].qty} onChange={(e) => patch(i, { qty: e.target.value })} /></Field>
              <Field label="Lot no."><Input value={rows[i].lotNo} onChange={(e) => patch(i, { lotNo: e.target.value })} /></Field>
              <Field label="Expiry"><ExpiryInput value={rows[i].expiry} noExpiry={rows[i].noExpiry} onChange={(v) => patch(i, v)} /></Field>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
