"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, KeyRound, Copy, Ban, CheckCircle2, Save, Trash2, Wand2, Pencil, X, Play, Search, FlaskConical, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  createBridge,
  rotateBridgeKey,
  setBridgeActive,
  saveAnalyzerInterface,
  saveTestMap,
  deleteTestMap,
  autoMapTests,
  previewOrder,
  simulateAnalyzerResult,
} from "@/lib/actions/interface-actions";

// ── Bridge key display ────────────────────────────────────────────────────

function KeyReveal({ bridgeKey, serverUrl, onClose }: { bridgeKey: string; serverUrl: string; onClose: () => void }) {
  const config = JSON.stringify({ server: serverUrl, key: bridgeKey }, null, 2);
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Copied"));
  return (
    <Modal open onClose={onClose} title="Bridge key — copy it now" description="This key is shown only once. Paste it into the bridge's config.json on the lab PC." size="lg"
      footer={<Button onClick={onClose}>I have saved it</Button>}>
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-3 font-mono text-sm break-all">
          <span className="flex-1">{bridgeKey}</span>
          <Button size="icon-sm" variant="ghost" onClick={() => copy(bridgeKey)} aria-label="Copy key"><Copy /></Button>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">config.json (top part)</p>
          <pre className="overflow-x-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100">{config}</pre>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => copy(config)}><Copy /> Copy config</Button>
        </div>
        <p className="text-xs text-muted-foreground">Lost the key? Issue a new one from the bridge row — the old key stops working at once.</p>
      </div>
    </Modal>
  );
}

export function RegisterBridgeButton({ serverUrl }: { serverUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Main lab PC");
  const [key, setKey] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><KeyRound /> Register bridge</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Register a bridge PC" description="The bridge is a small program on the PC the analyzers are cabled to. It talks ASTM / HL7 to the instruments and HTTPS to this system."
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={() => start(async () => {
          const r = await createBridge({ name });
          if (!r.ok) return void toast.error(r.error);
          setOpen(false);
          setKey(r.data.key);
          router.refresh();
        })}>Create key</Button></>}>
        <Field label="Name" hint="Where the PC is — e.g. “Biochemistry bench PC”"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      </Modal>
      {key && <KeyReveal bridgeKey={key} serverUrl={serverUrl} onClose={() => setKey(null)} />}
    </>
  );
}

export function BridgeActions({ bridge, serverUrl }: { bridge: { id: string; name: string; isActive: boolean }; serverUrl: string }) {
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "rotate" | "revoke">(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" onClick={() => setConfirm("rotate")}><KeyRound /> New key</Button>
      {bridge.isActive ? (
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirm("revoke")}><Ban /> Revoke</Button>
      ) : (
        <Button size="sm" variant="ghost" loading={pending} onClick={() => start(async () => {
          const r = await setBridgeActive({ bridgeId: bridge.id, active: true });
          if (r.ok) { toast.success(r.message ?? "Enabled"); router.refresh(); } else toast.error(r.error);
        })}><CheckCircle2 /> Enable</Button>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === "rotate" ? `Issue a new key for ${bridge.name}?` : `Revoke ${bridge.name}?`}
        description={confirm === "rotate" ? "The current key stops working immediately. Update config.json on the bridge PC with the new key." : "The bridge will be refused until it is enabled again. Analyzer results stop arriving."}
        confirmLabel={confirm === "rotate" ? "Issue new key" : "Revoke"}
        destructive={confirm === "revoke"}
        loading={pending}
        onConfirm={() => start(async () => {
          if (confirm === "rotate") {
            const r = await rotateBridgeKey({ bridgeId: bridge.id });
            if (!r.ok) return void toast.error(r.error);
            setKey(r.data.key);
          } else {
            const r = await setBridgeActive({ bridgeId: bridge.id, active: false });
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Revoked");
          }
          setConfirm(null);
          router.refresh();
        })}
      />
      {key && <KeyReveal bridgeKey={key} serverUrl={serverUrl} onClose={() => setKey(null)} />}
    </div>
  );
}

// ── Analyzer settings ─────────────────────────────────────────────────────

export type AnalyzerFormValues = {
  id?: string | null;
  name: string;
  departmentId: string | null;
  protocol: "astm" | "hl7" | "file";
  bridgeId: string | null;
  direction: "uni" | "bi";
  orderMode: "query" | "batch";
  transport: "tcp_client" | "tcp_server" | "serial";
  host: string | null;
  port: number | null;
  serialPort: string | null;
  baudRate: number | null;
  autoVerify: boolean;
  qcPrefix: string | null;
  driverOptions: string | null;
  notes: string | null;
  isActive: boolean;
};

export const EMPTY_ANALYZER: AnalyzerFormValues = {
  name: "",
  departmentId: null,
  protocol: "astm",
  bridgeId: null,
  direction: "bi",
  orderMode: "query",
  transport: "tcp_client",
  host: null,
  port: null,
  serialPort: null,
  baudRate: 9600,
  autoVerify: false,
  qcPrefix: "QC",
  driverOptions: null,
  notes: null,
  isActive: true,
};

type Opt = { id: string; name: string };

export function AnalyzerForm({ initial, departments, bridges, onSaved, compact }: { initial: AnalyzerFormValues; departments: Opt[]; bridges: Opt[]; onSaved?: (id: string) => void; compact?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<AnalyzerFormValues>(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof AnalyzerFormValues>(k: K, val: AnalyzerFormValues[K]) => setV((x) => ({ ...x, [k]: val }));
  const linked = v.protocol !== "file";

  function save() {
    start(async () => {
      const r = await saveAnalyzerInterface({ ...v, port: v.port ?? null, baudRate: v.baudRate ?? null });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Saved");
      router.refresh();
      onSaved?.(r.data.id);
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Analyzer" required><Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Mindray BS-240" /></Field>
        <Field label="Bench">
          <Select value={v.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)}>
            <option value="">—</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Protocol">
          <Select value={v.protocol} onChange={(e) => set("protocol", e.target.value as AnalyzerFormValues["protocol"])}>
            <option value="astm">ASTM E1381 / E1394 (LIS2-A2)</option>
            <option value="hl7">HL7 v2.x over MLLP</option>
            <option value="file">File import only (CSV)</option>
          </Select>
        </Field>
      </div>

      {linked && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Bridge PC" hint={bridges.length ? undefined : "Register a bridge first"}>
              <Select value={v.bridgeId ?? ""} onChange={(e) => set("bridgeId", e.target.value || null)}>
                <option value="">Not connected yet</option>
                {bridges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Direction">
              <Select value={v.direction} onChange={(e) => set("direction", e.target.value as "uni" | "bi")}>
                <option value="bi">Bi-directional (orders + results)</option>
                <option value="uni">Uni-directional (results only)</option>
              </Select>
            </Field>
            {v.direction === "bi" && (
              <Field label="How orders reach it">
                <Select value={v.orderMode} onChange={(e) => set("orderMode", e.target.value as "query" | "batch")}>
                  <option value="query">Host query — analyzer asks when it reads the barcode</option>
                  <option value="batch">Batch — LIS pushes orders ahead</option>
                </Select>
              </Field>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Connection">
              <Select value={v.transport} onChange={(e) => set("transport", e.target.value as AnalyzerFormValues["transport"])}>
                <option value="tcp_client">TCP/IP — bridge connects to analyzer</option>
                <option value="tcp_server">TCP/IP — analyzer connects to bridge</option>
                <option value="serial">RS-232 serial (COM port)</option>
              </Select>
            </Field>
            {v.transport === "serial" ? (
              <>
                <Field label="COM port"><Input value={v.serialPort ?? ""} onChange={(e) => set("serialPort", e.target.value || null)} placeholder="COM3" /></Field>
                <Field label="Baud rate">
                  <Select value={v.baudRate ?? 9600} onChange={(e) => set("baudRate", Number(e.target.value))}>
                    {[2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => <option key={b} value={b}>{b}</option>)}
                  </Select>
                </Field>
              </>
            ) : (
              <>
                {v.transport === "tcp_client" && <Field label="Analyzer IP"><Input value={v.host ?? ""} onChange={(e) => set("host", e.target.value || null)} placeholder="192.168.1.50" /></Field>}
                <Field label={v.transport === "tcp_client" ? "Analyzer port" : "Listen on port"}><Input type="number" value={v.port ?? ""} onChange={(e) => set("port", e.target.value ? Number(e.target.value) : null)} placeholder="5100" /></Field>
              </>
            )}
            <Field label="QC sample prefix" hint="Control IDs starting with this go to QC"><Input value={v.qcPrefix ?? ""} onChange={(e) => set("qcPrefix", e.target.value || null)} /></Field>
          </div>
        </>
      )}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[#075323]" checked={v.autoVerify} onChange={(e) => set("autoVerify", e.target.checked)} />
        <span>
          <b>Auto-verify</b> — a complete test with every value in range, no critical value and no instrument flag skips technician review and goes straight to approval. Failed QC still holds results.
        </span>
      </label>

      {!compact && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Driver options (JSON, optional)" hint={'Model quirks, e.g. {"sampleIdField":"O3"} or {"encoding":"latin1"}'}>
            <Textarea rows={3} className="font-mono text-xs" value={v.driverOptions ?? ""} onChange={(e) => set("driverOptions", e.target.value || null)} placeholder="{}" />
          </Field>
          <div className="space-y-3">
            <Field label="Notes"><Input value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} placeholder="Serial no., service engineer…" /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} /> In use</label>
          </div>
        </div>
      )}

      <Button onClick={save} loading={pending}><Save /> {v.id ? "Save settings" : "Add analyzer"}</Button>
    </div>
  );
}

export function AddAnalyzerButton({ departments, bridges, defaultDepartmentId }: { departments: Opt[]; bridges: Opt[]; defaultDepartmentId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus /> Add analyzer</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add analyzer" size="xl">
        <AnalyzerForm
          compact
          initial={{ ...EMPTY_ANALYZER, departmentId: defaultDepartmentId ?? null, bridgeId: bridges[0]?.id ?? null }}
          departments={departments}
          bridges={bridges}
          onSaved={(id) => { setOpen(false); router.push(`/analyzers/${id}`); }}
        />
      </Modal>
    </>
  );
}

// ── Channel map ───────────────────────────────────────────────────────────

export type MapRow = {
  id: string;
  analyzerCode: string;
  testId: string;
  parameterId: string | null;
  testName: string;
  testCode: string;
  paramName: string | null;
  unit: string | null;
  factor: number;
  decimals: number | null;
  sendInOrders: boolean;
  isActive: boolean;
};
export type MappableTest = { id: string; name: string; shortCode: string; onBench: boolean; unit: string | null; params: { id: string; name: string; unit: string | null }[] };

type Draft = { id?: string; analyzerCode: string; testId: string; parameterId: string; factor: string; decimals: string; sendInOrders: boolean; isActive: boolean };

function MapEditor({ analyzerId, tests, initial, onDone }: { analyzerId: string; tests: MappableTest[]; initial: Draft; onDone: () => void }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(initial);
  const [pending, start] = useTransition();
  const test = tests.find((t) => t.id === d.testId);
  return (
    <tr className="bg-brand-50/40">
      <td className="p-2"><Input value={d.analyzerCode} onChange={(e) => setD({ ...d, analyzerCode: e.target.value.toUpperCase() })} placeholder="GLU" className="h-8 font-mono" autoFocus /></td>
      <td className="p-2">
        <Select value={d.testId} onChange={(e) => setD({ ...d, testId: e.target.value, parameterId: "" })} className="h-8">
          <option value="">Choose test…</option>
          <optgroup label="On this bench">{tests.filter((t) => t.onBench).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.shortCode})</option>)}</optgroup>
          <optgroup label="Other benches">{tests.filter((t) => !t.onBench).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.shortCode})</option>)}</optgroup>
        </Select>
      </td>
      <td className="p-2">
        {test && test.params.length > 0 ? (
          <Select value={d.parameterId} onChange={(e) => setD({ ...d, parameterId: e.target.value })} className="h-8">
            <option value="">{test.params.length === 1 ? "(only parameter)" : "Choose…"}</option>
            {test.params.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        ) : <span className="text-xs text-muted-foreground">single value</span>}
      </td>
      <td className="p-2"><Input value={d.factor} onChange={(e) => setD({ ...d, factor: e.target.value })} className="h-8 w-20" inputMode="decimal" /></td>
      <td className="p-2"><Input value={d.decimals} onChange={(e) => setD({ ...d, decimals: e.target.value })} className="h-8 w-16" placeholder="as is" inputMode="numeric" /></td>
      <td className="p-2 text-center"><input type="checkbox" className="size-4 accent-[#075323]" checked={d.sendInOrders} onChange={(e) => setD({ ...d, sendInOrders: e.target.checked })} /></td>
      <td className="p-2">
        <div className="flex justify-end gap-1">
          <Button size="icon-sm" variant="ghost" onClick={onDone} aria-label="Cancel"><X /></Button>
          <Button size="icon-sm" loading={pending} aria-label="Save" onClick={() => start(async () => {
            const r = await saveTestMap({
              id: d.id ?? null,
              analyzerId,
              analyzerCode: d.analyzerCode,
              testId: d.testId,
              parameterId: d.parameterId || null,
              factor: Number(d.factor) || 1,
              decimals: d.decimals === "" ? null : Number(d.decimals),
              sendInOrders: d.sendInOrders,
              isActive: d.isActive,
            });
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Saved");
            onDone();
            router.refresh();
          })}><Save /></Button>
        </div>
      </td>
    </tr>
  );
}

export function ChannelMap({ analyzerId, maps, tests }: { analyzerId: string; maps: MapRow[]; tests: MappableTest[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null); // map id or "new"
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const [del, setDel] = useState<MapRow | null>(null);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? maps.filter((m) => `${m.analyzerCode} ${m.testName} ${m.paramName ?? ""} ${m.testCode}`.toLowerCase().includes(s)) : maps;
  }, [maps, q]);
  const blank: Draft = { analyzerCode: "", testId: "", parameterId: "", factor: "1", decimals: "", sendInOrders: true, isActive: true };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find code or test" className="h-9 w-56 pl-8" />
        </div>
        <div className="flex-1" />
        <Button size="sm" variant="outline" loading={pending} onClick={() => start(async () => {
          const r = await autoMapTests({ analyzerId });
          if (r.ok) { toast.success(r.message ?? "Done"); router.refresh(); } else toast.error(r.error);
        })}><Wand2 /> Auto-map bench tests</Button>
        <Button size="sm" onClick={() => setEditing("new")}><Plus /> Add channel</Button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-2 pl-3">Analyzer code</th>
              <th className="p-2">LIS test</th>
              <th className="p-2">Parameter</th>
              <th className="p-2" title="Instrument value × factor (unit conversion)">Factor</th>
              <th className="p-2">Decimals</th>
              <th className="p-2 text-center" title="Sent to the analyzer in orders">In orders</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {editing === "new" && <MapEditor analyzerId={analyzerId} tests={tests} initial={blank} onDone={() => setEditing(null)} />}
            {shown.map((m) =>
              editing === m.id ? (
                <MapEditor key={m.id} analyzerId={analyzerId} tests={tests} onDone={() => setEditing(null)}
                  initial={{ id: m.id, analyzerCode: m.analyzerCode, testId: m.testId, parameterId: m.parameterId ?? "", factor: String(m.factor), decimals: m.decimals == null ? "" : String(m.decimals), sendInOrders: m.sendInOrders, isActive: m.isActive }} />
              ) : (
                <tr key={m.id} className={cn(!m.isActive && "opacity-50")}>
                  <td className="p-2 pl-3 font-mono font-semibold">{m.analyzerCode}</td>
                  <td className="p-2">{m.testName} <span className="text-xs text-muted-foreground">({m.testCode})</span></td>
                  <td className="p-2">{m.paramName ?? <span className="text-xs text-muted-foreground">—</span>}{m.unit && <span className="ml-1 text-xs text-muted-foreground">{m.unit}</span>}</td>
                  <td className="p-2">{m.factor === 1 ? <span className="text-muted-foreground">1</span> : <b>×{m.factor}</b>}</td>
                  <td className="p-2">{m.decimals ?? <span className="text-muted-foreground">as is</span>}</td>
                  <td className="p-2 text-center">{m.sendInOrders ? <CheckCircle2 className="mx-auto size-4 text-brand-700" /> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="p-2">
                    <div className="flex justify-end gap-1">
                      <Button size="icon-sm" variant="ghost" onClick={() => setEditing(m.id)} aria-label="Edit"><Pencil /></Button>
                      <Button size="icon-sm" variant="ghost" className="text-destructive" onClick={() => setDel(m)} aria-label="Remove"><Trash2 /></Button>
                    </div>
                  </td>
                </tr>
              ),
            )}
            {shown.length === 0 && editing !== "new" && (
              <tr><td colSpan={7} className="p-6 text-center text-sm text-muted-foreground">{maps.length ? "No channel matches." : "No channels mapped yet. Use Auto-map to start from the bench's tests, then check each code against the analyzer's own channel list."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={`Remove ${del?.analyzerCode}?`}
        description="Results for this channel will be logged as unmapped until it is mapped again."
        confirmLabel="Remove"
        destructive
        loading={pending}
        onConfirm={() => start(async () => {
          if (!del) return;
          const r = await deleteTestMap({ id: del.id, analyzerId });
          if (r.ok) { toast.success(r.message ?? "Removed"); setDel(null); router.refresh(); } else toast.error(r.error);
        })}
      />
    </div>
  );
}

// ── Test console ──────────────────────────────────────────────────────────

export function TestConsole({ analyzerId, bidirectional }: { analyzerId: string; bidirectional: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [order, setOrder] = useState<null | { patient: string; tests: { code: string; name: string }[] } | "none">(null);
  const [pending, start] = useTransition();
  const sample = code.trim().toUpperCase();
  return (
    <div className="space-y-3">
      <Field label="Tube barcode" hint="Any collected tube with tests on this analyzer">
        <Input value={code} onChange={(e) => { setCode(e.target.value); setOrder(null); }} placeholder="S-000123" className="font-mono" />
      </Field>
      <div className="flex flex-wrap gap-2">
        {bidirectional && (
          <Button size="sm" variant="outline" disabled={!sample} loading={pending} onClick={() => start(async () => {
            const r = await previewOrder({ analyzerId, sampleCode: sample });
            if (!r.ok) return void toast.error(r.error);
            setOrder(r.data ?? "none");
          })}><Search /> Host query</Button>
        )}
        <Button size="sm" variant="outline" disabled={!sample} loading={pending} onClick={() => start(async () => {
          const r = await simulateAnalyzerResult({ analyzerId, sampleCode: sample });
          if (r.ok) { toast.success(r.message ?? "Received"); router.refresh(); } else toast.error(r.error);
        })}><Play /> Send normal result</Button>
        <Button size="sm" variant="outline" disabled={!sample} loading={pending} onClick={() => start(async () => {
          const r = await simulateAnalyzerResult({ analyzerId, sampleCode: sample, abnormal: true });
          if (r.ok) { toast.success(r.message ?? "Received"); router.refresh(); } else toast.error(r.error);
        })}><FlaskConical /> Send with a high value</Button>
      </div>
      {order === "none" && <p className="text-sm text-muted-foreground">No pending mapped tests on this tube — the analyzer would get an empty order.</p>}
      {order && order !== "none" && (
        <div className="rounded-lg border border-border p-3 text-sm">
          <p className="font-medium">{order.patient}</p>
          <div className="mt-2 flex flex-wrap gap-1">{order.tests.map((t) => <Badge key={t.code} tone="info" title={t.name}>{t.code}</Badge>)}</div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Results go through the same path as the real analyzer (mapping, unit factor, flags, QC and auto-verify) and are marked as analyzer results.</p>
    </div>
  );
}

// ── Message log ───────────────────────────────────────────────────────────

export type LogRow = { id: string; at: string; direction: "in" | "out"; kind: string; status: string; sampleCode: string | null; summary: string | null; raw: string | null; analyzerName: string | null };

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { ok: "success", partial: "warning", error: "danger", ignored: "neutral" };

export function MessageLog({ rows, showAnalyzer }: { rows: LogRow[]; showAnalyzer?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (rows.length === 0) return <p className="p-6 text-center text-sm text-muted-foreground">No interface traffic yet.</p>;
  return (
    <div className="divide-y divide-border">
      {rows.map((m) => (
        <div key={m.id} className="px-3 py-2 text-sm">
          <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(open === m.id ? null : m.id)} disabled={!m.raw}>
            {m.raw ? (open === m.id ? <ChevronDown className="mt-0.5 size-4 shrink-0" /> : <ChevronRight className="mt-0.5 size-4 shrink-0" />) : <span className="w-4 shrink-0" />}
            <span className="w-32 shrink-0 text-xs text-muted-foreground tabular-nums">{m.at}</span>
            <span className={cn("w-10 shrink-0 text-xs font-semibold", m.direction === "in" ? "text-info" : "text-brand-700")}>{m.direction === "in" ? "IN" : "OUT"}</span>
            <Badge tone={STATUS_TONE[m.status] ?? "neutral"} className="shrink-0">{m.kind}</Badge>
            {showAnalyzer && m.analyzerName && <span className="shrink-0 font-medium">{m.analyzerName}</span>}
            {m.sampleCode && <span className="shrink-0 font-mono text-xs">{m.sampleCode}</span>}
            <span className="min-w-0 flex-1 text-muted-foreground">{m.summary}</span>
          </button>
          {open === m.id && m.raw && <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100 whitespace-pre-wrap">{m.raw.replace(/\r/g, "\n")}</pre>}
        </div>
      ))}
    </div>
  );
}
