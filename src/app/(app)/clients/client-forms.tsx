"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, FileText, Pencil, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { saveClient, generateInvoices, receiveClientPayment, type ClientInput } from "@/lib/actions/client-actions";

type ClientValues = {
  id?: string | null;
  name: string;
  type: "hospital" | "clinic" | "collection_centre" | "corporate" | "insurance";
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  priceListName: string;
  discountPercent: number;
  creditLimit: number;
  paymentTermsDays: number;
  portalStatus: "none" | "invited" | "active";
  isActive: boolean;
};

const empty: ClientValues = {
  name: "",
  type: "clinic",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  priceListName: "",
  discountPercent: 10,
  creditLimit: 100000,
  paymentTermsDays: 30,
  portalStatus: "none",
  isActive: true,
};

/** "New client" button, or "Edit" when given an existing client. */
export function ClientFormButton({ client }: { client?: Partial<ClientValues> & { id: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState<ClientValues>({ ...empty, ...(client ?? {}) } as ClientValues);
  const set = <K extends keyof ClientValues>(k: K, val: ClientValues[K]) => setV((p) => ({ ...p, [k]: val }));

  function submit() {
    start(async () => {
      const res = await saveClient(v as ClientInput);
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        setOpen(false);
        if (!client) {
          setV(empty);
          router.push(`/clients/${res.data.id}`);
        }
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <>
      {client ? (
        <Button variant="outline" onClick={() => setOpen(true)}><Pencil className="size-4" /> Edit</Button>
      ) : (
        <Button onClick={() => setOpen(true)}><Plus className="size-4" /> New client</Button>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={client ? "Edit client" : "New client account"}
        description="Visits billed to this client are charged on credit at its price list and collected through monthly invoices."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} loading={pending}>{client ? "Save changes" : "Create client"}</Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client name" required className="sm:col-span-2"><Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Valley Care Hospital, Lalitpur" autoFocus /></Field>
          <Field label="Type">
            <Select value={v.type} onChange={(e) => set("type", e.target.value as ClientValues["type"])}>
              <option value="hospital">Hospital</option>
              <option value="clinic">Clinic</option>
              <option value="collection_centre">Collection centre</option>
              <option value="corporate">Corporate</option>
              <option value="insurance">Insurance</option>
            </Select>
          </Field>
          <Field label="Contact person"><Input value={v.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} /></Field>
          <Field label="Phone"><Input value={v.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="Email"><Input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={v.address} onChange={(e) => set("address", e.target.value)} /></Field>
          <Field label="Price list name" hint="Shown on bills and invoices"><Input value={v.priceListName} onChange={(e) => set("priceListName", e.target.value)} placeholder="e.g. Hospital A" /></Field>
          <Field label="Discount on catalogue rates (%)"><Input type="number" min={0} max={100} value={v.discountPercent} onChange={(e) => set("discountPercent", Number(e.target.value))} /></Field>
          <Field label="Credit limit"><Input type="number" min={0} value={v.creditLimit} onChange={(e) => set("creditLimit", Number(e.target.value))} /></Field>
          <Field label="Payment terms (days)"><Input type="number" min={0} value={v.paymentTermsDays} onChange={(e) => set("paymentTermsDays", Number(e.target.value))} /></Field>
          <Field label="Results portal">
            <Select value={v.portalStatus} onChange={(e) => set("portalStatus", e.target.value as ClientValues["portalStatus"])}>
              <option value="none">Not set up</option>
              <option value="invited">Invited</option>
              <option value="active">Active</option>
            </Select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} className="size-4 accent-[#075323]" /> Active account
          </label>
        </div>
      </Modal>
    </>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Generate statements for a month (all clients, or one). */
export function GenerateInvoicesButton({ clientId, label = "Generate monthly invoices" }: { clientId?: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  function submit() {
    start(async () => {
      const res = await generateInvoices({ year, month, clientId: clientId ?? null });
      if (res.ok) {
        toast.success(res.message ?? "Done");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><FileText className="size-4" /> {label}</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Generate invoices"
        description="Creates one statement per client for every credit bill in the month that is not on an invoice yet."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} loading={pending}>Generate</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Month">
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Year"><Input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></Field>
        </div>
      </Modal>
    </>
  );
}

/** Receive a lump-sum payment from a client (allocated oldest bills first). */
export function ClientPaymentButton({ clientId, outstanding, invoices }: { clientId: string; outstanding: number; invoices: { id: string; code: string; balance: number }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [amount, setAmount] = useState<number>(0);
  const [mode, setMode] = useState("Bank transfer");
  const [reference, setReference] = useState("");
  const [invoiceId, setInvoiceId] = useState("");

  function submit() {
    start(async () => {
      const res = await receiveClientPayment({ clientId, amount, mode, reference: reference || null, invoiceId: invoiceId || null });
      if (res.ok) {
        toast.success(res.message ?? "Payment recorded");
        setOpen(false);
        setAmount(0);
        setReference("");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={outstanding <= 0}><Banknote className="size-4" /> Receive payment</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Receive client payment"
        description="The amount is applied to this client's outstanding bills, oldest first."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} loading={pending}>Record payment</Button>
          </>
        }
      >
        <div className="space-y-3">
          {invoices.filter((i) => i.balance > 0).length > 0 && (
            <Field label="Against invoice (optional)">
              <Select
                value={invoiceId}
                onChange={(e) => {
                  setInvoiceId(e.target.value);
                  const inv = invoices.find((i) => i.id === e.target.value);
                  if (inv) setAmount(Math.round(inv.balance * 100) / 100);
                }}
              >
                <option value="">— Oldest bills first —</option>
                {invoices.filter((i) => i.balance > 0).map((i) => <option key={i.id} value={i.id}>{i.code} · balance {i.balance.toLocaleString("en-IN")}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Amount received" required hint={`Outstanding: ${outstanding.toLocaleString("en-IN")}`}>
            <Input type="number" min={0} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} autoFocus />
          </Field>
          <Field label="Mode">
            <Select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option>Bank transfer</option>
              <option>Cheque</option>
              <option>Cash</option>
              <option>eSewa / QR</option>
            </Select>
          </Field>
          <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Cheque / transaction no." /></Field>
        </div>
      </Modal>
    </>
  );
}
