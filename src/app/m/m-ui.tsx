"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bike, MapPinCheck, Check, ScanBarcode, Undo2, Plus, Search, X, Send, Truck, Gift, Layers, FlaskConical, CheckCircle2 } from "lucide-react";
import { cn, money } from "@/lib/utils";
import { setJobStep, collectTube, undoTube, requestAddon, completeCollection, handOverAtLab } from "@/lib/actions/home-collection-actions";

/** Best-effort GPS fix (5 s), so the desk can see where a step happened. */
function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    const t = setTimeout(() => resolve(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t);
        resolve({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 });
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 },
    );
  });
}

function BigButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold shadow-card transition active:scale-[0.99] disabled:opacity-60", className)} />;
}

export function JobStepButton({ jobId, status }: { jobId: string; status: "assigned" | "en_route" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const next = status === "assigned" ? "en_route" : "arrived";
  return (
    <BigButton
      disabled={pending}
      className={next === "en_route" ? "bg-info text-white" : "bg-amber-500 text-white"}
      onClick={() =>
        start(async () => {
          const pos = await getPosition();
          const r = await setJobStep({ jobId, status: next, lat: pos?.lat, lng: pos?.lng });
          if (r.ok) {
            toast.success(r.message ?? "Updated");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {next === "en_route" ? <><Bike className="size-5" /> Start trip</> : <><MapPinCheck className="size-5" /> I&apos;ve arrived</>}
    </BigButton>
  );
}

type Tube = { id: string; code: string; typeName: string; colorHex: string | null; status: string; tests: string[]; collectedAt: string | null; received: boolean };

export function TubeCard({ jobId, tube, canAct }: { jobId: string; tube: Tube; canAct: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [scan, setScan] = useState(false);
  const collected = !["waiting", "recollection"].includes(tube.status);

  function collect(barcode?: string) {
    start(async () => {
      const r = await collectTube({ jobId, sampleId: tube.id, barcode: barcode ?? null });
      if (r.ok) {
        toast.success(r.message ?? "Collected");
        if (navigator.vibrate) navigator.vibrate(60);
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className={cn("rounded-2xl bg-card p-4 shadow-card", collected && "ring-1 ring-brand-600/40")}>
      <div className="flex items-start gap-3">
        <span className="mt-1 size-4 shrink-0 rounded-full border border-black/10" style={{ background: tube.colorHex ?? "#cbd5d1" }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{tube.typeName}</p>
            {collected ? (
              <span className="flex items-center gap-1 text-xs font-semibold text-brand-700"><CheckCircle2 className="size-4" /> {tube.received ? "At lab" : `Collected ${tube.collectedAt ?? ""}`}</span>
            ) : tube.status === "recollection" ? (
              <span className="text-xs font-semibold text-destructive">Recollect</span>
            ) : null}
          </div>
          <p className="font-mono text-xs text-muted-foreground">{tube.code}</p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {tube.tests.map((t) => <span key={t} className="rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700">{t}</span>)}
          </div>
        </div>
      </div>
      {canAct && !tube.received && (
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          {collected ? (
            <button
              disabled={pending}
              onClick={() => start(async () => { const r = await undoTube({ jobId, sampleId: tube.id }); if (r.ok) { toast.success(r.message ?? ""); router.refresh(); } else toast.error(r.error); })}
              className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-border text-sm font-medium text-muted-foreground active:bg-muted"
            >
              <Undo2 className="size-4" /> Undo
            </button>
          ) : (
            <>
              <button disabled={pending} onClick={() => collect()} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-semibold text-white active:bg-brand-600 disabled:opacity-60">
                <Check className="size-5" /> Collected
              </button>
              <button disabled={pending} onClick={() => setScan(true)} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold active:bg-muted" aria-label="Scan pre-printed label">
                <ScanBarcode className="size-5" /> Label
              </button>
            </>
          )}
        </div>
      )}
      {scan && (
        <BarcodeScanner
          title={`Label for ${tube.typeName}`}
          hint="Scan the pre-printed sticker you put on this tube. Its number becomes the sample ID."
          onClose={() => setScan(false)}
          onCode={(code) => {
            setScan(false);
            collect(code);
          }}
        />
      )}
    </div>
  );
}

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/**
 * Camera barcode reader (Chrome on Android has BarcodeDetector built in). A
 * typed / Bluetooth-scanner entry box is always offered as well.
 */
export function BarcodeScanner({ title, hint, onClose, onCode }: { title: string; hint?: string; onClose: () => void; onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [manual, setManual] = useState("");
  const [camState, setCamState] = useState<"starting" | "on" | "unsupported" | "denied">("starting");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike };
    if (!W.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
      setCamState("unsupported");
      return;
    }
    const detector = new W.BarcodeDetector({ formats: ["code_128", "code_39", "codabar", "ean_13", "itf", "qr_code", "data_matrix"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setCamState("on");
        const loop = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(v);
            const hit = codes.find((c) => c.rawValue && c.rawValue.trim().length >= 4);
            if (hit) {
              if (navigator.vibrate) navigator.vibrate(80);
              onCode(hit.rawValue.trim());
              return;
            }
          } catch {
            /* frame not ready */
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch {
        setCamState("denied");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90">
      <div className="flex items-center justify-between p-4 text-white">
        <p className="font-semibold">{title}</p>
        <button onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Close"><X className="size-5" /></button>
      </div>
      <div className="relative mx-4 overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: "4 / 3" }}>
        <video ref={videoRef} className="size-full object-cover" playsInline muted />
        {camState === "on" && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />}
        {camState !== "on" && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">
            {camState === "starting" ? "Starting camera…" : camState === "denied" ? "Camera permission was refused. Type the label number below." : "This phone's browser can't read barcodes with the camera. Type the number, or use a Bluetooth scanner."}
          </p>
        )}
      </div>
      {hint && <p className="px-5 pt-3 text-center text-sm text-white/70">{hint}</p>}
      <form
        className="mt-auto flex gap-2 p-4"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim().length >= 4) onCode(manual.trim());
        }}
      >
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value.toUpperCase())}
          placeholder="Type or scan label number"
          className="h-12 flex-1 rounded-xl border-0 bg-white px-4 font-mono text-base text-black outline-none"
          autoCapitalize="characters"
          inputMode="text"
        />
        <button className="h-12 rounded-xl bg-brand-600 px-5 font-semibold text-white">Use</button>
      </form>
    </div>
  );
}

type Offer = { kind: "test" | "group"; refId: string; name: string; sub: string; price: number; isPackage: boolean };

export function AddonSheet({ jobId, offer, currency }: { jobId: string; offer: Offer[]; currency: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Offer[]>([]);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const keys = new Set(picked.map((p) => `${p.kind}:${p.refId}`));
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = ql ? offer.filter((o) => o.name.toLowerCase().includes(ql) || o.sub.toLowerCase().includes(ql)) : offer;
    return list.slice(0, 60);
  }, [q, offer]);
  const total = picked.reduce((s, p) => s + p.price, 0);

  function send() {
    start(async () => {
      const r = await requestAddon({ jobId, items: picked.map((p) => ({ kind: p.kind, refId: p.refId })), note: note || null });
      if (r.ok) {
        toast.success(r.message ?? "Sent");
        setOpen(false);
        setPicked([]);
        setNote("");
        setQ("");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700 active:bg-brand-100"><Plus className="size-4" /> Patient wants more</button>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-surface">
          <div className="flex items-center justify-between bg-card px-4 pb-3 shadow-sm" style={{ paddingTop: "max(env(safe-area-inset-top), 0.75rem)" }}>
            <p className="text-base font-semibold">Suggest extra tests</p>
            <button onClick={() => setOpen(false)} className="rounded-full p-2 active:bg-muted" aria-label="Close"><X className="size-5" /></button>
          </div>
          <div className="px-3 pt-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search test, profile or package" className="h-12 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-base outline-none focus:border-brand-600" autoFocus />
            </div>
          </div>
          <ul className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
            {shown.map((o) => {
              const k = `${o.kind}:${o.refId}`;
              const on = keys.has(k);
              const Icon = o.isPackage ? Gift : o.kind === "group" ? Layers : FlaskConical;
              return (
                <li key={k}>
                  <button
                    onClick={() => setPicked((p) => (on ? p.filter((x) => `${x.kind}:${x.refId}` !== k) : [...p, o]))}
                    className={cn("flex w-full items-center gap-3 rounded-xl border bg-card px-3 py-3 text-left", on ? "border-brand-600 bg-brand-50" : "border-border")}
                  >
                    <Icon className={cn("size-4 shrink-0", on ? "text-brand-700" : "text-muted-foreground")} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{o.name}</span><span className="block truncate text-xs text-muted-foreground">{o.sub}</span></span>
                    <span className="text-sm font-semibold tabular">{money(o.price)}</span>
                    <span className={cn("flex size-6 items-center justify-center rounded-full border", on ? "border-brand-700 bg-brand-700 text-white" : "border-border")}>{on && <Check className="size-4" />}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">No match.</li>}
          </ul>
          <div className="space-y-2 border-t border-border bg-card p-3" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.75rem)" }}>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the desk (optional)" className="h-11 w-full rounded-xl border border-border px-3 text-sm outline-none" />
            <BigButton disabled={pending || picked.length === 0} onClick={send} className="bg-brand-700 text-white">
              <Send className="size-5" /> Send {picked.length || ""} for approval{picked.length ? ` · ${currency} ${money(total)}` : ""}
            </BigButton>
            <p className="text-center text-xs text-muted-foreground">You can&apos;t bill — the front desk approves and updates the bill.</p>
          </div>
        </div>
      )}
    </>
  );
}

export function CompleteButton({ jobId, missing }: { jobId: string; missing: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState("");
  function done(withNote?: string) {
    start(async () => {
      const pos = await getPosition();
      const r = await completeCollection({ jobId, note: withNote ?? null, lat: pos?.lat, lng: pos?.lng });
      if (r.ok) {
        toast.success(r.message ?? "Done");
        setAsk(false);
        router.refresh();
      } else toast.error(r.error);
    });
  }
  return (
    <>
      <BigButton disabled={pending} className="bg-brand-700 text-white" onClick={() => (missing.length ? setAsk(true) : done())}>
        <CheckCircle2 className="size-5" /> Finish collection
      </BigButton>
      {ask && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setAsk(false)}>
          <div className="w-full rounded-t-3xl bg-card p-4" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }} onClick={(e) => e.stopPropagation()}>
            <p className="text-base font-semibold">Not collected: {missing.join(", ")}</p>
            <p className="mt-1 text-sm text-muted-foreground">Say why, so the desk can follow up (e.g. patient not fasting, will bring urine to the lab).</p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} className="mt-3 min-h-24 w-full rounded-xl border border-border p-3 text-base outline-none" autoFocus />
            <BigButton disabled={pending || note.trim().length < 3} className="mt-3 bg-brand-700 text-white" onClick={() => done(note)}>Finish with note</BigButton>
          </div>
        </div>
      )}
    </>
  );
}

export function HandOverButton({ jobs }: { jobs: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <BigButton
      disabled={pending}
      className="mt-3 bg-brand-700 text-white"
      onClick={() =>
        start(async () => {
          const r = await handOverAtLab();
          if (r.ok) {
            toast.success(r.message ?? "Handed over", { duration: 8000 });
            router.push("/m?tab=done");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      <Truck className="size-5" /> Hand over {jobs} collection{jobs === 1 ? "" : "s"}
    </BigButton>
  );
}
