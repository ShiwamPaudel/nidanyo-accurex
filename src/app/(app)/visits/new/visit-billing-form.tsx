"use client";

import { useMemo, useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Search, Plus, X, Trash2, Receipt, UserRound, UserPlus, Layers, FlaskConical, ArrowLeft, Gift, Bike, Tags, Banknote, Percent, QrCode, Eye, Stethoscope, CircleCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea, Field } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { cn, money, ageLabel } from "@/lib/utils";
import { searchPatientsSuggest } from "@/lib/actions/patient-actions";
import { createVisitWithBill } from "@/lib/actions/billing-actions";
import { getRateCardForBilling } from "@/lib/actions/rate-actions";

type CatTest = { id: string; name: string; shortCode: string; price: number };
type CatGroup = { id: string; name: string; kind: "profile" | "package"; price: number; pricingMode: string; testIds: string[] };
type Card = { discountPercent: number; overrides: Record<string, number> };
type Collector = { id: string; name: string };
type HomeCollection = { collectorId: string; scheduledAt: string; address: string; landmark: string; contactPhone: string; instructions: string };

/** Local "YYYY-MM-DDTHH:mm" an hour from now, on the half hour — the default slot. */
function defaultSlot() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
type Mode = { id: string; name: string; category?: string };
type Doctor = { id: string; name: string };
type SelPatient = { id: string; code: string; fullName: string; phone: string | null; gender: string; ageValue: number | null; ageUnit: string | null };
type NewPatient = { fullName: string; gender: "male" | "female" | "other"; ageValue: number | null; ageUnit: "years" | "months" | "days"; phone: string; email: string; address: string };

type Selected = { key: string; kind: "test" | "group"; refId: string; label: string; price: number; catalogPrice: number; isPackage?: boolean };

const emptyNewPatient = (): NewPatient => ({ fullName: "", gender: "male", ageValue: null, ageUnit: "years", phone: "", email: "", address: "" });

/** What was typed in the patient search, carried into the new-patient form: a number goes to Phone, anything else to Full name. */
function newPatientFrom(typed: string): NewPatient {
  const t = typed.trim();
  const np = emptyNewPatient();
  if (/^[+\d][\d\s-]{5,}$/.test(t)) np.phone = t.replace(/\s+/g, "");
  else np.fullName = t;
  return np;
}

const WALK_IN = "walkin";
const NO_REFERRER = "none";

export function VisitBillingForm({
  catalog,
  modes,
  doctors,
  clients = [],
  collectors = [],
  autoPrintLabels = false,
  currency,
  taxPercent,
  preselectedPatient,
  labName,
  maxDiscountPercent = null,
}: {
  labName?: string;
  /** The biller's role limit, in %; null = none. The server checks it too. */
  maxDiscountPercent?: number | null;
  clients?: { id: string; name: string; discountPercent: number; priceListName: string | null }[];
  collectors?: Collector[];
  autoPrintLabels?: boolean;
  catalog: { tests: CatTest[]; groups: CatGroup[] };
  modes: Mode[];
  doctors: Doctor[];
  currency: string;
  taxPercent: number;
  preselectedPatient?: SelPatient | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Patient: either an existing selection, or inline new-patient details.
  const [patient, setPatient] = useState<SelPatient | null>(preselectedPatient ?? null);
  const [newPatient, setNewPatient] = useState<NewPatient | null>(null);

  const [selected, setSelected] = useState<Selected[]>([]);
  const [search, setSearch] = useState("");
  // A doctor's id, WALK_IN or NO_REFERRER when the list is in use; otherwise the typed name.
  const [referrer, setReferrer] = useState(doctors.length > 0 ? WALK_IN : "Self / Walk-in");
  const doctor = doctors.find((d) => d.id === referrer) ?? null;
  const referredBy = doctors.length === 0 ? referrer.trim() : referrer === WALK_IN ? "Self / Walk-in" : doctor?.name ?? "";
  const [confirm, setConfirm] = useState<null | "confirm" | "preview">(null);
  const [discountType, setDiscountType] = useState<"amount" | "percent">("amount");
  const [discountValue, setDiscountValue] = useState(0);
  const [discountReason, setDiscountReason] = useState("");
  const [payAmount, setPayAmount] = useState(0);
  const [payModeId, setPayModeId] = useState(modes[0]?.id ?? "");
  const [payRef, setPayRef] = useState("");
  const [remarks, setRemarks] = useState("");
  const [clientId, setClientId] = useState("");
  const client = clients.find((c) => c.id === clientId) ?? null;
  const [card, setCard] = useState<Card | null>(null);
  const [home, setHome] = useState<HomeCollection | null>(null);

  /** What this bill charges for an item: the client's agreed rate, else catalogue less their flat discount. */
  function rateFor(kind: "test" | "group", refId: string, catalog: number, c: Card | null = card) {
    if (!c) return catalog;
    const o = c.overrides[`${kind}:${refId}`];
    return o != null ? o : Math.round(catalog * (100 - c.discountPercent)) / 100;
  }

  // Billing to a client account prices every line from its rate card and puts the bill on credit.
  async function chooseClient(id: string) {
    setClientId(id);
    setDiscountType("amount");
    setDiscountValue(0);
    setDiscountReason("");
    if (!id) {
      setCard(null);
      setSelected((s) => s.map((x) => ({ ...x, price: x.catalogPrice })));
      return;
    }
    setPayAmount(0);
    const res = await getRateCardForBilling(id);
    if (!res.ok) return toast.error(res.error);
    setCard(res.data);
    setSelected((s) => s.map((x) => ({ ...x, price: rateFor(x.kind, x.refId, x.catalogPrice, res.data) })));
  }

  const groupPrice = (g: CatGroup) => g.price;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return {
      packages: catalog.groups.filter((g) => g.kind === "package" && (!q || g.name.toLowerCase().includes(q))),
      groups: catalog.groups.filter((g) => g.kind !== "package" && (!q || g.name.toLowerCase().includes(q))),
      tests: catalog.tests.filter((t) => !q || t.name.toLowerCase().includes(q) || t.shortCode.toLowerCase().includes(q)),
    };
  }, [search, catalog]);

  const selectedKeys = new Set(selected.map((s) => s.key));
  function addItem(kind: "test" | "group", refId: string, label: string, catalogPrice: number, isPackage = false) {
    const key = `${kind}:${refId}`;
    if (selectedKeys.has(key)) return;
    setSelected((s) => [...s, { key, kind, refId, label, catalogPrice, price: rateFor(kind, refId, catalogPrice), isPackage }]);
  }
  function removeItem(key: string) { setSelected((s) => s.filter((x) => x.key !== key)); }
  // Per-bill rate edit for an individual test. Affects only this bill's line —
  // the test's catalog price is never changed.
  function setItemPrice(key: string, price: number) {
    setSelected((s) => s.map((x) => (x.key === key ? { ...x, price: Math.max(0, price || 0) } : x)));
  }

  const subtotal = selected.reduce((s, x) => s + x.price, 0);
  const disc = Math.min(discountType === "percent" ? (subtotal * (discountValue || 0)) / 100 : discountValue || 0, subtotal);
  const taxable = subtotal - disc;
  const tax = (taxable * taxPercent) / 100;
  const grand = taxable + tax;
  const due = Math.max(0, grand - (payAmount || 0));

  const hasPatient = !!patient || (!!newPatient && newPatient.fullName.trim().length >= 2);

  /** Check the form, then show the bill for the front desk to confirm with the patient. */
  function review(kind: "confirm" | "preview") {
    if (kind === "confirm") {
      if (!hasPatient) return toast.error("Select an existing patient or enter new patient details");
      if (selected.length === 0) return toast.error("Add at least one test or profile");
      if (home && !home.collectorId) return toast.error("Choose the collector for the home collection");
    }
    setConfirm(kind);
  }

  function submit() {
    if (!hasPatient) return toast.error("Select an existing patient or enter new patient details");
    if (selected.length === 0) return toast.error("Add at least one test or profile");
    if (home && !home.collectorId) return toast.error("Choose the collector for the home collection");
    startTransition(async () => {
      const res = await createVisitWithBill({
        patientId: patient?.id ?? null,
        newPatient: !patient && newPatient ? { ...newPatient, email: newPatient.email || null, phone: newPatient.phone || null, address: newPatient.address || null } : null,
        referredBy: referredBy || null,
        referringDoctorId: doctor?.id ?? null,
        clientId: clientId || null,
        items: selected.map((s) => ({ kind: s.kind, refId: s.refId, priceOverride: s.price })),
        discountAmount: Math.round(disc * 100) / 100,
        discountReason: discountReason || null,
        paymentAmount: payAmount || 0,
        paymentModeId: payAmount > 0 ? payModeId : null,
        paymentReference: payRef || null,
        remarks: remarks || null,
        homeCollection: home
          ? {
              collectorId: home.collectorId,
              scheduledAt: new Date(home.scheduledAt).toISOString(),
              address: home.address || newPatient?.address || null,
              landmark: home.landmark || null,
              contactPhone: home.contactPhone || newPatient?.phone || patient?.phone || null,
              instructions: home.instructions || null,
            }
          : null,
      });
      if (res.ok) {
        setConfirm(null);
        toast.success(res.message ?? "Saved");
        router.push(`/visits/${res.data.visitId}${autoPrintLabels ? "?labels=1" : ""}`);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <PatientSection
          patient={patient}
          newPatient={newPatient}
          onSelectExisting={(p) => { setPatient(p); setNewPatient(null); }}
          onStartNew={(typed) => { setPatient(null); setNewPatient(typed ? newPatientFrom(typed) : emptyNewPatient()); }}
          onChangeNew={setNewPatient}
          onClear={() => { setPatient(null); setNewPatient(null); }}
        />

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Select tests & profiles</CardTitle>
            <Badge tone="neutral">{selected.length} selected</Badge>
          </CardHeader>
          <CardContent>
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Search tests or profiles…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="scroll-thin max-h-[340px] space-y-4 overflow-y-auto pr-1">
              {filtered.packages.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Gift className="size-3.5" /> Health packages</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {filtered.packages.map((g) => {
                      const key = `group:${g.id}`;
                      const active = selectedKeys.has(key);
                      return <CatalogItem key={g.id} active={active} name={g.name} sub={`${g.testIds.length} tests`} price={rateFor("group", g.id, groupPrice(g))} catalogPrice={groupPrice(g)} onClick={() => (active ? removeItem(key) : addItem("group", g.id, g.name, groupPrice(g), true))} />;
                    })}
                  </div>
                </div>
              )}
              {filtered.groups.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Layers className="size-3.5" /> Profiles</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {filtered.groups.map((g) => {
                      const key = `group:${g.id}`;
                      const active = selectedKeys.has(key);
                      return <CatalogItem key={g.id} active={active} name={g.name} sub={`${g.testIds.length} tests`} price={rateFor("group", g.id, groupPrice(g))} catalogPrice={groupPrice(g)} onClick={() => (active ? removeItem(key) : addItem("group", g.id, g.name, groupPrice(g)))} />;
                    })}
                  </div>
                </div>
              )}
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><FlaskConical className="size-3.5" /> Individual tests</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {filtered.tests.map((t) => {
                    const key = `test:${t.id}`;
                    const active = selectedKeys.has(key);
                    return <CatalogItem key={t.id} active={active} name={t.name} sub={t.shortCode} price={rateFor("test", t.id, t.price)} catalogPrice={t.price} onClick={() => (active ? removeItem(key) : addItem("test", t.id, t.name, t.price))} />;
                  })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {collectors.length > 0 && (
          <HomeCollectionCard
            home={home}
            collectors={collectors}
            onToggle={(on) => setHome(on ? { collectorId: collectors.length === 1 ? collectors[0].id : "", scheduledAt: defaultSlot(), address: newPatient?.address ?? "", landmark: "", contactPhone: newPatient?.phone || patient?.phone || "", instructions: "" } : null)}
            onChange={setHome}
          />
        )}
      </div>

      {/* Bill summary */}
      <div className="lg:col-span-1">
        <Card className="lg:sticky lg:top-20">
          <CardHeader className="flex-row items-center gap-2"><Receipt className="size-4 text-brand-700" /><CardTitle>Bill summary</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {clients.length > 0 && (
              <Field label="Bill to">
                <Select value={clientId} onChange={(e) => chooseClient(e.target.value)}>
                  <option value="">Patient (walk-in / self-pay)</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.discountPercent > 0 ? ` (–${c.discountPercent}%)` : ""}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Referred by">
              {doctors.length > 0 ? (
                <div className="relative">
                  <Stethoscope className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Select value={referrer} onChange={(e) => setReferrer(e.target.value)} className="pl-9">
                    <option value={WALK_IN}>Self / Walk-in</option>
                    {doctors.map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
                    <option value={NO_REFERRER}>— None —</option>
                  </Select>
                </div>
              ) : (
                <Input value={referrer} onChange={(e) => setReferrer(e.target.value)} placeholder="Doctor / clinic name" />
              )}
            </Field>

            {selected.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No tests added yet. Pick them on the left.</p>
            ) : (
              <ul className="scroll-thin max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {selected.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm">
                    <span className="flex min-w-0 items-center gap-1.5">{s.isPackage ? <Gift className="size-3 shrink-0 text-brand-700" /> : s.kind === "group" && <Layers className="size-3 shrink-0 text-info" />}<span className="truncate" title={s.label}>{s.label}</span>{card && s.price !== s.catalogPrice && <span className="shrink-0 text-[10px] text-muted-foreground line-through tabular">{money(s.catalogPrice)}</span>}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Input
                        type="number"
                        min={0}
                        value={s.price || ""}
                        onChange={(e) => setItemPrice(s.key, Number(e.target.value))}
                        className="h-8 w-24 text-right tabular max-sm:h-9"
                        aria-label={`Rate for ${s.label}`}
                        title="Edit this item's rate for this bill only"
                      />
                      <button type="button" onClick={() => removeItem(s.key)} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label={`Remove ${s.label}`}><X className="size-3.5" /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="space-y-2.5 text-sm">
              <Row label="Subtotal" value={money(subtotal)} />
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Discount</span>
                <div className="flex items-center gap-1.5">
                  <Input type="number" min={0} value={discountValue || ""} onChange={(e) => setDiscountValue(Number(e.target.value))} className="h-9 w-24 text-right tabular max-sm:h-9" placeholder="0" aria-label={discountType === "percent" ? "Discount in percent" : `Discount in ${currency}`} />
                  <div role="group" aria-label="Discount type" className="flex h-9 shrink-0 overflow-hidden rounded-lg border border-input">
                    <SegButton active={discountType === "amount"} onClick={() => setDiscountType("amount")} label={`Discount in ${currency}`}><Banknote className="size-4" /></SegButton>
                    <SegButton active={discountType === "percent"} onClick={() => setDiscountType("percent")} label="Discount in percent"><Percent className="size-4" /></SegButton>
                  </div>
                </div>
              </div>
              {maxDiscountPercent != null && (
                <p className={cn("text-xs", subtotal > 0 && disc > (subtotal * maxDiscountPercent) / 100 + 0.001 ? "font-medium text-destructive" : "text-muted-foreground")}>
                  You can give up to {maxDiscountPercent}% off{subtotal > 0 ? ` (${money((subtotal * maxDiscountPercent) / 100)})` : ""}.
                </p>
              )}
              {disc > 0 && (
                <>
                  <div className="flex justify-between text-xs text-muted-foreground"><span>Discount applied{discountType === "percent" ? ` (${discountValue}%)` : ""}</span><span className="tabular">− {money(disc)}</span></div>
                  <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Discount reason" className="h-9 text-sm" />
                </>
              )}
              {taxPercent > 0 && <Row label={`Tax (${taxPercent}%)`} value={money(tax)} />}
              <div className="flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2.5 text-base font-semibold text-brand-700"><span>Grand total</span><span className="tabular">{currencySign(currency)} {money(grand)}</span></div>
            </div>

            {client ? (
              <div className="rounded-lg border border-info/30 bg-info-50 px-3 py-2 text-sm text-info">
                <span className="flex items-center gap-1.5 font-medium"><Tags className="size-3.5" /> {client.priceListName ?? "Client rate card"}{card ? ` · ${card.discountPercent}% flat${Object.keys(card.overrides).length ? ` + ${Object.keys(card.overrides).length} agreed rates` : ""}` : ""}</span>
                Billed on credit to <span className="font-semibold">{client.name}</span>.
              </div>
            ) : (
            <div className="space-y-2.5 border-t border-border pt-3">
              <div className="flex items-end gap-2">
                <Field label="Paying now" className="flex-1"><Input type="number" min={0} value={payAmount || ""} onChange={(e) => setPayAmount(Number(e.target.value))} placeholder="0" className="tabular" /></Field>
                <Button type="button" variant="outline" onClick={() => setPayAmount(grand)} disabled={grand <= 0} title="The patient pays the full amount">Full</Button>
              </div>
              {modes.length > 0 && modes.length <= 3 ? (
                <div role="group" aria-label="Payment mode" className={cn("grid gap-1.5", modes.length === 1 ? "grid-cols-1" : modes.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
                  {modes.map((m) => {
                    const Icon = m.category === "cash" ? Banknote : QrCode;
                    const on = payModeId === m.id;
                    return (
                      <button key={m.id} type="button" onClick={() => setPayModeId(m.id)} aria-pressed={on}
                        className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-sm font-medium transition-colors", on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-border text-muted-foreground hover:border-brand-600 hover:text-foreground")}>
                        <Icon className="size-4 shrink-0" /><span className="truncate">{m.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Field label="Mode"><Select value={payModeId} onChange={(e) => setPayModeId(e.target.value)}>{modes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
              )}
              {payAmount > 0 && modes.find((m) => m.id === payModeId)?.category !== "cash" && <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Transaction reference (optional)" className="h-9 text-sm" />}
              <div className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-sm"><span className="text-muted-foreground">Due after payment</span><span className={cn("font-semibold tabular", due > 0 ? "text-destructive" : "text-brand-700")}>{money(due)}</span></div>
            </div>
            )}

            <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks (optional)" className="min-h-[56px] text-sm" />
            <div className="space-y-2">
              <Button className="w-full" size="lg" onClick={() => review("confirm")} loading={pending} disabled={!hasPatient || selected.length === 0}><Plus className="size-4" /> Create visit & bill</Button>
              <Button type="button" variant="outline" className="w-full" onClick={() => review("preview")} disabled={selected.length === 0} title="See the bill before issuing it"><Eye className="size-4" /> Preview bill</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={!!confirm}
        onClose={() => !pending && setConfirm(null)}
        title={confirm === "preview" ? "Bill preview" : "Confirm before billing"}
        description={confirm === "preview" ? "Nothing is saved yet." : "Read the tests and prices to the patient, then issue the bill."}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(null)} disabled={pending}>{confirm === "preview" ? "Close" : "Cancel"}</Button>
            {hasPatient && selected.length > 0 && <Button onClick={submit} loading={pending}><CircleCheck className="size-4" /> Confirm & issue bill</Button>}
          </>
        }
      >
        <BillPreview
          labName={labName}
          currency={currency}
          patient={patient ? { name: patient.fullName, sub: [patient.code, patient.gender, ageLabel(patient.ageValue, patient.ageUnit), patient.phone].filter(Boolean).join(" · ") } : newPatient && newPatient.fullName.trim() ? { name: newPatient.fullName.trim(), sub: ["New patient", newPatient.gender, newPatient.ageValue != null ? ageLabel(newPatient.ageValue, newPatient.ageUnit) : null, newPatient.phone || null].filter(Boolean).join(" · ") } : null}
          referredBy={referredBy || "—"}
          billTo={client?.name ?? null}
          items={selected.map((s) => ({ label: s.label, price: s.price, kind: s.kind, isPackage: s.isPackage }))}
          subtotal={subtotal}
          discount={disc}
          discountReason={discountReason}
          taxPercent={taxPercent}
          tax={tax}
          grand={grand}
          paying={client ? 0 : Math.min(payAmount || 0, grand)}
          payMode={client ? null : modes.find((m) => m.id === payModeId)?.name ?? null}
          due={client ? grand : due}
          credit={!!client}
        />
      </Modal>
    </div>
  );
}

function CatalogItem({ active, name, sub, price, catalogPrice, onClick }: { active: boolean; name: string; sub: string; price: number; catalogPrice?: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex items-center justify-between gap-2 rounded-lg border p-2.5 text-left transition-colors", active ? "border-brand-600 bg-brand-50" : "border-border hover:border-brand-600 hover:bg-surface")}>
      <span className="min-w-0"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{sub}</span></span>
      <span className="flex flex-col items-end"><span className="text-sm font-semibold tabular">{catalogPrice != null && catalogPrice !== price && <span className="mr-1 text-[10px] font-normal text-muted-foreground line-through">{money(catalogPrice)}</span>}{money(price)}</span><span className={cn("text-[10px] font-medium", active ? "text-brand-700" : "text-info")}>{active ? "Added" : "Add +"}</span></span>
    </button>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between"><span className="text-muted-foreground">{label}</span><span className="tabular">{value}</span></div>;
}

/** "Rs." for Nepali rupees, else the currency code. */
function currencySign(currency: string) {
  return currency === "NPR" ? "Rs." : currency;
}

function SegButton({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} aria-label={label} title={label}
      className={cn("flex w-9 items-center justify-center transition-colors first:border-r first:border-input", active ? "bg-brand-700 text-white" : "bg-card text-muted-foreground hover:text-foreground")}>
      {children}
    </button>
  );
}

/** The bill as it will be issued, for the front desk to read out before saving. */
function BillPreview({
  labName, currency, patient, referredBy, billTo, items, subtotal, discount, discountReason, taxPercent, tax, grand, paying, payMode, due, credit,
}: {
  labName?: string;
  currency: string;
  patient: { name: string; sub: string } | null;
  referredBy: string;
  billTo: string | null;
  items: { label: string; price: number; kind: "test" | "group"; isPackage?: boolean }[];
  subtotal: number;
  discount: number;
  discountReason: string;
  taxPercent: number;
  tax: number;
  grand: number;
  paying: number;
  payMode: string | null;
  due: number;
  credit: boolean;
}) {
  const cur = currencySign(currency);
  return (
    <div className="space-y-4 text-sm">
      {labName && <p className="text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{labName}</p>}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-surface px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Patient</p>
          {patient ? <><p className="font-semibold">{patient.name}</p><p className="text-xs capitalize text-muted-foreground">{patient.sub}</p></> : <p className="font-medium text-destructive">Not chosen yet</p>}
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Referred by</p>
          <p className="font-medium">{referredBy}</p>
          {billTo && <p className="text-xs text-info">Credit: {billTo}</p>}
        </div>
      </div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground"><th className="w-8 py-1.5 text-left font-medium">#</th><th className="py-1.5 text-left font-medium">Test</th><th className="py-1.5 text-right font-medium">Amount ({cur})</th></tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="border-b border-border/60">
              <td className="py-1.5 align-top text-muted-foreground tabular">{i + 1}</td>
              <td className="py-1.5 pr-2">{it.label}{it.isPackage ? <span className="ml-1.5 text-xs text-brand-700">Package</span> : it.kind === "group" ? <span className="ml-1.5 text-xs text-info">Profile</span> : null}</td>
              <td className="py-1.5 text-right font-medium tabular">{money(it.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto max-w-xs space-y-1.5">
        <Row label="Subtotal" value={money(subtotal)} />
        {discount > 0 && <Row label={discountReason ? `Discount (${discountReason})` : "Discount"} value={`− ${money(discount)}`} />}
        {taxPercent > 0 && <Row label={`Tax (${taxPercent}%)`} value={money(tax)} />}
        <div className="flex items-center justify-between border-t border-border pt-1.5 text-base font-semibold"><span>Grand total</span><span className="tabular">{cur} {money(grand)}</span></div>
        {credit ? (
          <p className="text-xs text-info">Billed on credit, nothing collected now.</p>
        ) : (
          <>
            <Row label={paying > 0 && payMode ? `Paying now · ${payMode}` : "Paying now"} value={money(paying)} />
            <div className={cn("flex items-center justify-between font-semibold", due > 0 ? "text-destructive" : "text-brand-700")}><span>{due > 0 ? "Due" : "Fully paid"}</span><span className="tabular">{money(due)}</span></div>
          </>
        )}
      </div>
    </div>
  );
}

/** Patient section: search existing, or register a new patient inline. */
function PatientSection({
  patient, newPatient, onSelectExisting, onStartNew, onChangeNew, onClear,
}: {
  patient: SelPatient | null;
  newPatient: NewPatient | null;
  onSelectExisting: (p: SelPatient) => void;
  /** Gets what was typed in the search, if anything, to start the form with. */
  onStartNew: (typed?: string) => void;
  onChangeNew: (p: NewPatient) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SelPatient[]>([]);
  const [open, setOpen] = useState(false);
  // The search the current results belong to, so "no match" shows only once it has run.
  const [searched, setSearched] = useState("");

  useEffect(() => {
    if (patient || newPatient) return;
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearched(""); return; }
    const t = setTimeout(async () => {
      const res = await searchPatientsSuggest(q);
      if (res.ok) { setResults(res.data as SelPatient[]); setSearched(q); setOpen(true); }
    }, 300);
    return () => clearTimeout(t);
  }, [query, patient, newPatient]);

  // Selected existing patient
  if (patient) {
    return (
      <Card>
        <CardContent className="flex items-center justify-between gap-3 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-brand-700 text-white"><UserRound className="size-5" /></span>
            <div>
              <p className="font-semibold">{patient.fullName}</p>
              <p className="text-sm capitalize text-muted-foreground">{patient.code} · {patient.gender} · {ageLabel(patient.ageValue, patient.ageUnit)} · {patient.phone ?? "no phone"}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={onClear}><Trash2 className="size-4" /> Change</Button>
        </CardContent>
      </Card>
    );
  }

  // Inline new patient form
  if (newPatient) {
    const set = (k: keyof NewPatient, v: string | number | null) => onChangeNew({ ...newPatient, [k]: v });
    return (
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2"><UserPlus className="size-4 text-brand-700" /> New patient details</CardTitle>
          <Button variant="ghost" size="sm" onClick={onClear}><ArrowLeft className="size-4" /> Search instead</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <Field label="Full name" required><Input value={newPatient.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="e.g. Ram Bahadur Thapa" autoFocus /></Field>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Gender" required><Select value={newPatient.gender} onChange={(e) => set("gender", e.target.value as NewPatient["gender"])}><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Select></Field>
            <Field label="Age"><Input type="number" min={0} value={newPatient.ageValue ?? ""} onChange={(e) => set("ageValue", e.target.value === "" ? null : Number(e.target.value))} /></Field>
            <Field label="Unit"><Select value={newPatient.ageUnit} onChange={(e) => set("ageUnit", e.target.value as NewPatient["ageUnit"])}><option value="years">Years</option><option value="months">Months</option><option value="days">Days</option></Select></Field>
            <Field label="Phone"><Input value={newPatient.phone} onChange={(e) => set("phone", e.target.value)} placeholder="98XXXXXXXX" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email (optional)"><Input type="email" value={newPatient.email} onChange={(e) => set("email", e.target.value)} placeholder="patient@email.com" /></Field>
            <Field label="Address"><Input value={newPatient.address} onChange={(e) => set("address", e.target.value)} /></Field>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Search / choose
  const typed = query.trim();
  const noMatch = open && typed.length >= 2 && searched === typed && results.length === 0;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between"><CardTitle>Patient</CardTitle><Button variant="subtle" size="sm" onClick={() => onStartNew(typed)} title={typed ? `New patient, starting with “${typed}”` : undefined}><UserPlus className="size-4" /> New patient</Button></CardHeader>
      <CardContent>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search existing patient by name or phone…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && noMatch) onStartNew(typed); }} />
          {open && results.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-card shadow-lift">
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => { onSelectExisting(r); setOpen(false); setQuery(""); }} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50">
                    <span><span className="font-medium">{r.fullName}</span><span className="ml-2 text-xs capitalize text-muted-foreground">{r.gender} · {ageLabel(r.ageValue, r.ageUnit)} · {r.phone ?? "—"}</span></span>
                    <Badge tone="neutral">{r.code}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {noMatch && (
            <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-card shadow-lift">
              <button type="button" onClick={() => onStartNew(typed)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-brand-50">
                <UserPlus className="size-4 shrink-0 text-brand-700" />
                <span>No patient found. <span className="font-medium text-brand-700">Add “{typed}” as a new patient</span></span>
              </button>
            </div>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Not found? <span className="font-medium text-brand-700">New patient</span> keeps what you typed.</p>
      </CardContent>
    </Card>
  );
}

function HomeCollectionCard({ home, collectors, onToggle, onChange }: { home: HomeCollection | null; collectors: Collector[]; onToggle: (on: boolean) => void; onChange: (h: HomeCollection) => void }) {
  const set = (k: keyof HomeCollection, v: string) => home && onChange({ ...home, [k]: v });
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-y-2">
        <CardTitle className="flex items-center gap-2"><Bike className="size-4 text-brand-700" /> Home / collection-point visit</CardTitle>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!home} onChange={(e) => onToggle(e.target.checked)} className="size-4 rounded border-border" />
          Send a collector
        </label>
      </CardHeader>
      {home && (
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Collector" required>
              <Select value={home.collectorId} onChange={(e) => set("collectorId", e.target.value)}>
                <option value="">Choose…</option>
                {collectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Visit time" required><Input type="datetime-local" value={home.scheduledAt} onChange={(e) => set("scheduledAt", e.target.value)} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Address" hint="Defaults to the patient's address"><Input value={home.address} onChange={(e) => set("address", e.target.value)} placeholder="Tole, ward, city" /></Field>
            <Field label="Landmark"><Input value={home.landmark} onChange={(e) => set("landmark", e.target.value)} placeholder="Near ... chowk" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact phone"><Input value={home.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} placeholder="98XXXXXXXX" /></Field>
            <Field label="Instructions"><Input value={home.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="Fasting since 10 pm, 3rd floor…" /></Field>
          </div>
          <p className="text-xs text-muted-foreground">The collector sees this job on their phone.</p>
        </CardContent>
      )}
    </Card>
  );
}
