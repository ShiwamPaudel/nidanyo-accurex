"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Search, Save, Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { cn, money } from "@/lib/utils";
import { saveClientRates, copyClientRates } from "@/lib/actions/rate-actions";
import type { RateRow } from "@/lib/queries/rates";

type Tab = "all" | "package" | "profile" | "test" | "agreed";
const keyOf = (r: Pick<RateRow, "kind" | "refId">) => `${r.kind}:${r.refId}`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function RatesEditor({
  clientId,
  canManage,
  currency,
  initialDiscount,
  priceListName,
  rows,
  departments,
  otherClients,
}: {
  clientId: string;
  canManage: boolean;
  currency: string;
  initialDiscount: number;
  priceListName: string;
  rows: RateRow[];
  departments: { id: string; name: string }[];
  otherClients: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [discount, setDiscount] = useState(initialDiscount);
  const [listName, setListName] = useState(priceListName);
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  // Agreed rates being edited: key -> string ("" = use the flat discount)
  const initialAgreed = useMemo(() => Object.fromEntries(rows.map((r) => [keyOf(r), r.agreed == null ? "" : String(r.agreed)])), [rows]);
  const [agreed, setAgreed] = useState<Record<string, string>>(initialAgreed);

  const flat = (catalog: number) => r2((catalog * (100 - (discount || 0))) / 100);
  const changed = rows.filter((r) => (agreed[keyOf(r)] ?? "") !== (initialAgreed[keyOf(r)] ?? ""));
  const dirty = changed.length > 0 || discount !== initialDiscount || listName !== priceListName;
  const agreedCount = rows.filter((r) => (agreed[keyOf(r)] ?? "") !== "").length;

  const visible = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (tab === "package" && r.groupKind !== "package") return false;
      if (tab === "profile" && r.groupKind !== "profile") return false;
      if (tab === "test" && r.kind !== "test") return false;
      if (tab === "agreed" && (agreed[keyOf(r)] ?? "") === "") return false;
      if (dept && r.departmentId !== dept) return false;
      return !ql || r.name.toLowerCase().includes(ql) || (r.code ?? "").toLowerCase().includes(ql);
    });
  }, [rows, tab, q, dept, agreed]);

  function save() {
    start(async () => {
      const res = await saveClientRates({
        clientId,
        discountPercent: discount || 0,
        priceListName: listName || null,
        rates: changed.map((r) => {
          const v = (agreed[keyOf(r)] ?? "").trim();
          return { kind: r.kind, refId: r.refId, rate: v === "" ? null : Math.max(0, Number(v) || 0) };
        }),
      });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  function copy() {
    if (!copyFrom) return;
    start(async () => {
      const res = await copyClientRates({ fromClientId: copyFrom, toClientId: clientId });
      if (res.ok) {
        toast.success(res.message ?? "Copied");
        setCopyFrom("");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  const tabs: { value: Tab; label: string; n: number }[] = [
    { value: "all", label: "All", n: rows.length },
    { value: "package", label: "Packages", n: rows.filter((r) => r.groupKind === "package").length },
    { value: "profile", label: "Profiles", n: rows.filter((r) => r.groupKind === "profile").length },
    { value: "test", label: "Tests", n: rows.filter((r) => r.kind === "test").length },
    { value: "agreed", label: "Agreed rates", n: agreedCount },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-4 pt-5 md:grid-cols-[180px_220px_1fr]">
          <Field label="Flat discount on catalogue (%)" hint="Applies to every item without an agreed rate">
            <Input type="number" min={0} max={100} step="0.5" value={discount} onChange={(e) => setDiscount(Math.min(100, Math.max(0, Number(e.target.value))))} disabled={!canManage} />
          </Field>
          <Field label="Rate card name" hint="Shown on bills and invoices">
            <Input value={listName} onChange={(e) => setListName(e.target.value)} placeholder="e.g. Hospital rate 2083" disabled={!canManage} />
          </Field>
          {canManage && otherClients.length > 0 && (
            <Field label="Start from another client's rate card" hint="Replaces this client's current rates">
              <div className="flex gap-2">
                <Select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                  <option value="">Choose a client…</option>
                  {otherClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Button variant="outline" onClick={copy} disabled={!copyFrom || pending}><Copy className="size-4" /> Copy</Button>
              </div>
            </Field>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {tabs.map((t) => (
            <button key={t.value} type="button" onClick={() => setTab(t.value)} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", tab === t.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {t.label} <span className="text-xs text-muted-foreground">{t.n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="w-44">
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="w-56 pl-9" placeholder="Search item or code…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      <TableWrap>
        <Table>
          <THead>
            <TR>
              <TH>Item</TH>
              <TH>Type</TH>
              <TH className="text-right">Catalogue</TH>
              <TH className="text-right">After {discount || 0}%</TH>
              <TH className="w-40 text-right">Agreed rate</TH>
              <TH className="text-right">Client pays</TH>
              <TH className="text-right">vs catalogue</TH>
            </TR>
          </THead>
          <TBody>
            {visible.map((r) => {
              const k = keyOf(r);
              const v = agreed[k] ?? "";
              const pays = v.trim() === "" ? flat(r.catalog) : r2(Number(v) || 0);
              const diff = r.catalog > 0 ? Math.round(((pays - r.catalog) / r.catalog) * 1000) / 10 : 0;
              const edited = v !== (initialAgreed[k] ?? "");
              return (
                <TR key={k} className={cn(edited && "bg-amber-50/60")}>
                  <TD>
                    <span className="font-medium">{r.name}</span>
                    {r.code && <span className="ml-2 text-xs text-muted-foreground">{r.code}</span>}
                  </TD>
                  <TD>
                    {r.groupKind === "package" ? <Badge tone="brand">Package · {r.members}</Badge> : r.groupKind === "profile" ? <Badge tone="info">Profile · {r.members}</Badge> : <Badge tone="neutral">Test</Badge>}
                  </TD>
                  <TD className="text-right tabular text-muted-foreground">{money(r.catalog)}</TD>
                  <TD className={cn("text-right tabular", v.trim() !== "" && "text-muted-foreground line-through")}>{money(flat(r.catalog))}</TD>
                  <TD className="text-right">
                    {canManage ? (
                      <div className="flex items-center justify-end gap-1">
                        <Input
                          type="number"
                          min={0}
                          value={v}
                          placeholder="—"
                          onChange={(e) => setAgreed((a) => ({ ...a, [k]: e.target.value }))}
                          className="h-8 w-28 text-right tabular"
                          aria-label={`Agreed rate for ${r.name}`}
                        />
                        {v !== "" && (
                          <button type="button" className="text-muted-foreground hover:text-foreground" title="Use the flat discount" onClick={() => setAgreed((a) => ({ ...a, [k]: "" }))}>
                            <RotateCcw className="size-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="tabular">{v === "" ? "—" : money(Number(v))}</span>
                    )}
                  </TD>
                  <TD className="text-right font-semibold tabular">{money(pays)}</TD>
                  <TD className={cn("text-right tabular text-xs", diff < 0 ? "text-brand-700" : diff > 0 ? "text-destructive" : "text-muted-foreground")}>{diff === 0 ? "—" : `${diff > 0 ? "+" : ""}${diff}%`}</TD>
                </TR>
              );
            })}
            {visible.length === 0 && (
              <TR>
                <TD colSpan={7} className="py-10 text-center text-sm text-muted-foreground">Nothing matches this filter.</TD>
              </TR>
            )}
          </TBody>
        </Table>
      </TableWrap>

      {canManage && (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] lg:bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lift backdrop-blur">
          <p className="text-sm text-muted-foreground">
            {dirty ? (
              <>
                <span className="font-semibold text-foreground">{changed.length}</span> agreed rate{changed.length === 1 ? "" : "s"} changed{discount !== initialDiscount ? ` · flat discount ${initialDiscount}% → ${discount}%` : ""}
              </>
            ) : (
              <>{agreedCount} agreed rate{agreedCount === 1 ? "" : "s"} · everything else at {discount}% off ({currency})</>
            )}
          </p>
          <div className="flex gap-2">
            {dirty && <Button variant="outline" onClick={() => { setAgreed(initialAgreed); setDiscount(initialDiscount); setListName(priceListName); }} disabled={pending}>Discard</Button>}
            <Button onClick={save} loading={pending} disabled={!dirty}><Save className="size-4" /> Save rate card</Button>
          </div>
        </div>
      )}
    </div>
  );
}
