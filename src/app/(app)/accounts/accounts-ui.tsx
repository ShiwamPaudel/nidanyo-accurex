"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRight, Banknote, Calculator, CircleMinus, CirclePlus, Landmark, Undo2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field, Textarea, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { NepaliDateInput } from "@/components/ui/nepali-date-input";
import { cn, money } from "@/lib/utils";
import {
  recordCashEntry,
  recordTransfer,
  countBalance,
  voidCashEntry,
  payDoctor,
  cancelDoctorPayout,
  paySupplier,
  cancelSupplierPayment,
} from "@/lib/actions/account-actions";

type Acc = "cash" | "bank";
export type Balances = Record<Acc, number>;
const LABEL: Record<Acc, string> = { cash: "Cash", bank: "Bank" };

/** Default headings for expenses; ones the lab has used are added to the list. */
const EXPENSE_HEADINGS = ["Rent", "Salary", "Electricity & water", "Internet & phone", "Tea & snacks", "Stationery & printing", "Repair & maintenance", "Transport", "Cleaning", "Bank charges", "Other"];

/** Cash or Bank, each with its balance now. */
function AccountPick({ value, onChange, balances }: { value: Acc; onChange: (a: Acc) => void; balances: Balances }) {
  return (
    <div role="group" aria-label="Account" className="grid grid-cols-2 gap-2">
      {(["cash", "bank"] as const).map((a) => {
        const Icon = a === "cash" ? Banknote : Landmark;
        const on = value === a;
        return (
          <button key={a} type="button" onClick={() => onChange(a)} aria-pressed={on}
            className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors", on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-border hover:border-brand-600")}>
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{LABEL[a]}</span>
              <span className="block text-xs text-muted-foreground tabular">Has {money(balances[a])}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function DateBox({ cal, value, onChange, today }: { cal: "AD" | "BS"; value: string; onChange: (v: string) => void; today: string }) {
  return cal === "BS" ? <NepaliDateInput value={value} onChange={onChange} ariaLabel="Date" /> : <Input type="date" value={value} max={today} onChange={(e) => onChange(e.target.value)} aria-label="Date" />;
}

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  function go(fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, done?: () => void) {
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        done?.();
        router.refresh();
      } else toast.error(res.error ?? "Something went wrong.");
    });
  }
  return { pending, go };
}

// ── Cash & Bank ────────────────────────────────────────────────────────────

/** Expense, other income, or an opening balance. */
export function CashEntryButton({ kind, balances, categories = [], cal, today, missingOpening = [] }: { kind: "expense" | "income" | "opening"; balances: Balances; categories?: string[]; cal: "AD" | "BS"; today: string; missingOpening?: Acc[] }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<Acc>(kind === "opening" ? missingOpening[0] ?? "cash" : "cash");
  const [amount, setAmount] = useState(0);
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const headings = useMemo(() => [...new Set([...EXPENSE_HEADINGS, ...categories])], [categories]);
  const reset = () => { setAmount(0); setCategory(""); setNote(""); setDate(today); setOpen(false); };
  const title = kind === "expense" ? "Record an expense" : kind === "income" ? "Record other income" : "Opening balance";
  const icon = kind === "expense" ? <CircleMinus className="size-4" /> : kind === "income" ? <CirclePlus className="size-4" /> : <Wallet className="size-4" />;
  return (
    <>
      <Button variant={kind === "expense" ? "primary" : "outline"} onClick={() => setOpen(true)}>{icon} {kind === "expense" ? "Expense" : kind === "income" ? "Income" : "Opening balance"}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="sm"
        description={kind === "opening" ? "What the account held when that day began, before any payment taken in the system. Set once per account." : kind === "expense" ? "Money paid out of the drawer or the bank." : "Money received that is not from a patient or client."}
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={() => go(() => recordCashEntry({ kind, account, amount, category: category || null, note: note || null, date }), reset)}>Save</Button></>}>
        <div className="space-y-3">
          {kind === "opening" ? (
            <Field label="Account">
              <Select value={account} onChange={(e) => setAccount(e.target.value as Acc)}>
                {(missingOpening.length ? missingOpening : (["cash", "bank"] as Acc[])).map((a) => <option key={a} value={a}>{a === "cash" ? "Cash in drawer" : "Bank balance"}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label={kind === "expense" ? "Paid from" : "Received into"}><AccountPick value={account} onChange={setAccount} balances={balances} /></Field>
          )}
          <Field label="Amount" required><Input type="number" min={0} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} className="tabular" autoFocus /></Field>
          {kind !== "opening" && (
            <Field label={kind === "expense" ? "For" : "From"} required={kind === "expense"}>
              <Input list={`headings-${kind}`} value={category} onChange={(e) => setCategory(e.target.value)} placeholder={kind === "expense" ? "Rent, Salary, Tea & snacks…" : "e.g. Sale of scrap"} />
              {kind === "expense" && <datalist id={`headings-${kind}`}>{headings.map((h) => <option key={h} value={h} />)}</datalist>}
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date"><DateBox cal={cal} value={date} onChange={setDate} today={today} /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Deposit drawer cash in the bank, or withdraw from the bank into the drawer. */
export function TransferButton({ balances, cal, today }: { balances: Balances; cal: "AD" | "BS"; today: string }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<Acc>("cash");
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><ArrowLeftRight className="size-4" /> Deposit / withdraw</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Move money between Cash and Bank" size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={() => go(() => recordTransfer({ from, amount, note: note || null, date }), () => { setAmount(0); setNote(""); setOpen(false); })}>Save</Button></>}>
        <div className="space-y-3">
          <div role="group" aria-label="Direction" className="grid grid-cols-2 gap-2">
            {(["cash", "bank"] as const).map((a) => (
              <button key={a} type="button" onClick={() => setFrom(a)} aria-pressed={from === a}
                className={cn("rounded-lg border px-3 py-2 text-left text-sm transition-colors", from === a ? "border-brand-600 bg-brand-50 text-brand-700" : "border-border hover:border-brand-600")}>
                <span className="block font-semibold">{a === "cash" ? "Deposit cash in bank" : "Withdraw from bank"}</span>
                <span className="block text-xs text-muted-foreground tabular">{LABEL[a]} has {money(balances[a])}</span>
              </button>
            ))}
          </div>
          <Field label="Amount" required><Input type="number" min={0} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} className="tabular" autoFocus /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date"><DateBox cal={cal} value={date} onChange={setDate} today={today} /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Deposit slip no." /></Field>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Count the drawer, or read the bank balance, and correct the system if it differs. */
export function CountButton({ balances }: { balances: Balances }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<Acc>("cash");
  const [counted, setCounted] = useState<string>("");
  const [reason, setReason] = useState("");
  const diff = counted === "" ? null : Math.round((Number(counted) - balances[account]) * 100) / 100;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><Calculator className="size-4" /> Count / check balance</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Check the balance" size="sm"
        description="Count the cash in the drawer, or read the balance in the bank, and enter it."
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button loading={pending} disabled={counted === ""} onClick={() => go(() => countBalance({ account, counted: Number(counted), reason: reason || null }), () => { setCounted(""); setReason(""); setOpen(false); })}>{diff ? "Record difference" : "Confirm"}</Button></>}>
        <div className="space-y-3">
          <AccountPick value={account} onChange={setAccount} balances={balances} />
          <Field label={account === "cash" ? "Cash counted in the drawer" : "Balance shown by the bank"} required><Input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} className="tabular" autoFocus /></Field>
          {diff !== null && (
            <div className={cn("rounded-lg px-3 py-2 text-sm", diff === 0 ? "bg-brand-50 text-brand-700" : "bg-danger-50 text-destructive")}>
              {diff === 0 ? "Matches the system." : <>{diff > 0 ? "More" : "Less"} than the system by <span className="font-semibold tabular">{money(Math.abs(diff))}</span>. The system will be corrected to {money(Number(counted))}.</>}
            </div>
          )}
          {!!diff && <Field label="Why is it different?" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Tea expense not entered, change given short…" className="min-h-[64px]" /></Field>}
        </div>
      </Modal>
    </>
  );
}

/** Take back a wrongly entered cash book row, with a reason. */
export function VoidEntryButton({ id }: { id: string }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant="ghost" size="icon-sm" onClick={() => setOpen(true)} aria-label="Take back this entry" title="Take back this entry"><Undo2 /></Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Take back this entry?" size="sm"
        description="It stays on the record, crossed out, and stops counting in the balance."
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Keep it</Button><Button variant="danger" loading={pending} onClick={() => go(() => voidCashEntry({ id, reason }), () => setOpen(false))}>Take back</Button></>}>
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice" autoFocus /></Field>
      </Modal>
    </>
  );
}

// ── Doctor payouts ─────────────────────────────────────────────────────────

export type PayableBill = { id: string; code: string; visitCode: string; patientName: string; date: string; net: number; percent: number; commission: number; earlier: boolean };

/** Tick the bills to settle, choose Cash or Bank, and pay. */
export function DoctorPayoutForm({ doctorId, doctorName, from, to, bills, balances, canPay }: { doctorId: string; doctorName: string; from: string; to: string; bills: PayableBill[]; balances: Balances; canPay: boolean }) {
  const { pending, go } = useAction();
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(bills.map((b) => b.id)));
  const [account, setAccount] = useState<Acc>("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const chosen = bills.filter((b) => ticked.has(b.id));
  const total = Math.round(chosen.reduce((s, b) => s + b.commission, 0) * 100) / 100;
  const all = chosen.length === bills.length;
  const toggle = (id: string) => setTicked((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const earlier = bills.filter((b) => b.earlier).length;

  return (
    <div className="space-y-3">
      {earlier > 0 && <p className="rounded-lg bg-info-50 px-3 py-2 text-sm text-info">{earlier} bill{earlier === 1 ? " is" : "s are"} from before these dates: the patient paid after that period was settled.</p>}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="w-10 px-3 py-2 text-left"><input type="checkbox" className="size-4" checked={all} onChange={() => setTicked(all ? new Set() : new Set(bills.map((b) => b.id)))} aria-label="Tick all bills" disabled={!canPay} /></th>
              <th className="px-2 py-2 text-left font-medium">Date</th>
              <th className="px-2 py-2 text-left font-medium">Bill</th>
              <th className="px-2 py-2 text-left font-medium">Patient</th>
              <th className="px-2 py-2 text-right font-medium">Net billed</th>
              <th className="px-2 py-2 text-right font-medium">%</th>
              <th className="px-3 py-2 text-right font-medium">Commission</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bills.map((b) => (
              <tr key={b.id} className={cn(!ticked.has(b.id) && "text-muted-foreground")} onClick={() => canPay && toggle(b.id)}>
                <td className="px-3 py-1.5"><input type="checkbox" className="size-4" checked={ticked.has(b.id)} onChange={() => toggle(b.id)} onClick={(e) => e.stopPropagation()} aria-label={`Pay commission on ${b.code}`} disabled={!canPay} /></td>
                <td className="whitespace-nowrap px-2 py-1.5">{b.date}{b.earlier && <span className="ml-1.5 rounded bg-info-50 px-1 text-[10px] font-medium text-info">Earlier</span>}</td>
                <td className="whitespace-nowrap px-2 py-1.5">{b.code}</td>
                <td className="px-2 py-1.5">{b.patientName}</td>
                <td className="px-2 py-1.5 text-right tabular">{money(b.net)}</td>
                <td className="px-2 py-1.5 text-right tabular">{b.percent}</td>
                <td className="px-3 py-1.5 text-right font-medium tabular">{money(b.commission)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-border bg-muted/30 font-semibold">
            <tr><td colSpan={6} className="px-3 py-2 text-right">{chosen.length} of {bills.length} bills</td><td className="px-3 py-2 text-right tabular text-brand-700">{money(total)}</td></tr>
          </tfoot>
        </table>
      </div>
      {canPay && (
        <div className="flex flex-wrap items-end justify-end gap-2">
          <Button size="lg" disabled={chosen.length === 0 || total <= 0} onClick={() => setConfirm(true)}><Wallet className="size-4" /> Pay {money(total)}</Button>
        </div>
      )}
      <Modal open={confirm} onClose={() => !pending && setConfirm(false)} title={`Pay ${doctorName}`} size="sm"
        description={`Commission on ${chosen.length} bill${chosen.length === 1 ? "" : "s"}. These bills can't be paid again.`}
        footer={<><Button variant="outline" onClick={() => setConfirm(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={() => go(() => payDoctor({ doctorId, from, to, billIds: chosen.map((b) => b.id), account, reference: reference || null, note: note || null }), () => setConfirm(false))}>Confirm payment</Button></>}>
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2.5 text-base font-semibold text-brand-700"><span>Amount</span><span className="tabular">{money(total)}</span></div>
          <Field label="Paid from"><AccountPick value={account} onChange={setAccount} balances={balances} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Cheque / transaction no." /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function CancelPayoutButton({ id, code }: { id: string; code: string }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>Cancel</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Cancel ${code}?`} size="sm"
        description="Use this only for a payout entered by mistake. Its bills become unpaid again and the amount goes back to Cash or Bank."
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Keep it</Button><Button variant="danger" loading={pending} onClick={() => go(() => cancelDoctorPayout({ id, reason }), () => setOpen(false))}>Cancel payout</Button></>}>
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}

// ── Supplier payments ──────────────────────────────────────────────────────

export type OwedBill = { id: string; label: string; owed: number };

/** Pay a supplier against one bill, or a lump sum over the oldest bills. */
export function SupplierPayButton({ supplierId, supplierName, bills, balances, cal, today, presetId, small }: { supplierId: string; supplierName: string; bills: OwedBill[]; balances: Balances; cal: "AD" | "BS"; today: string; presetId?: string; small?: boolean }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [purchaseId, setPurchaseId] = useState(presetId ?? "");
  const owedAll = Math.round(bills.reduce((s, b) => s + b.owed, 0) * 100) / 100;
  const owedNow = purchaseId ? bills.find((b) => b.id === purchaseId)?.owed ?? 0 : owedAll;
  const [amount, setAmount] = useState(0);
  const [account, setAccount] = useState<Acc>("bank");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  return (
    <>
      <Button size={small ? "sm" : "md"} variant={small ? "outline" : "primary"} disabled={owedAll <= 0} onClick={() => { setPurchaseId(presetId ?? ""); setAmount(presetId ? bills.find((b) => b.id === presetId)?.owed ?? 0 : 0); setOpen(true); }}><Wallet className="size-4" /> Pay{small ? "" : " supplier"}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Pay ${supplierName}`} size="sm"
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button><Button loading={pending} onClick={() => go(() => paySupplier({ supplierId, purchaseId: purchaseId || null, amount, account, reference: reference || null, note: note || null, date }), () => { setOpen(false); setAmount(0); setReference(""); setNote(""); })}>Record payment</Button></>}>
        <div className="space-y-3">
          <Field label="Against" hint={`Owed: ${money(owedNow)}`}>
            <Select value={purchaseId} onChange={(e) => { setPurchaseId(e.target.value); setAmount(0); }}>
              <option value="">Oldest bills first</option>
              {bills.filter((b) => b.owed > 0).map((b) => <option key={b.id} value={b.id}>{b.label} · owed {money(b.owed)}</option>)}
            </Select>
          </Field>
          <div className="flex items-end gap-2">
            <Field label="Amount" required className="flex-1"><Input type="number" min={0} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} className="tabular" autoFocus /></Field>
            <Button type="button" variant="outline" onClick={() => setAmount(owedNow)}>Full</Button>
          </div>
          <Field label="Paid from"><AccountPick value={account} onChange={setAccount} balances={balances} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date"><DateBox cal={cal} value={date} onChange={setDate} today={today} /></Field>
            <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Cheque / transaction no." /></Field>
          </div>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
        </div>
      </Modal>
    </>
  );
}

export function CancelSupplierPaymentButton({ code }: { code: string }) {
  const { pending, go } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>Cancel</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Cancel ${code}?`} size="sm"
        description="Use this only for a payment entered by mistake. The bills become owed again and the amount goes back to Cash or Bank."
        footer={<><Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Keep it</Button><Button variant="danger" loading={pending} onClick={() => go(() => cancelSupplierPayment({ code, reason }), () => setOpen(false))}>Cancel payment</Button></>}>
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}
