"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bell, BellRing, CheckCircle2, Loader2, MapPin, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { sendTestPush } from "@/lib/actions/push-actions";
import { currentSubscription, disablePush, enablePush, pushSupport, syncPush } from "@/lib/push-client";

/** Phone permissions for the signed-in user: notifications (with a live test) and location. */
export function DeviceSettings({ vapidKey, showLocation }: { vapidKey: string | null; showLocation: boolean }) {
  return (
    <div className="space-y-3">
      <NotificationCard vapidKey={vapidKey} />
      {showLocation && <LocationCard />}
    </div>
  );
}

function Panel({ icon: Icon, title, status, on, children }: { icon: typeof Bell; title: string; status: string; on: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", on ? "bg-brand-50 text-brand-700" : "bg-muted text-muted-foreground")}>
          <Icon className="size-5" />
        </span>
        <p className="flex-1 text-base font-semibold">{title}</p>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", on ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground")}>{status}</span>
      </div>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function Action({ busy, outline, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; outline?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={busy || props.disabled}
      className={cn(
        "flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:opacity-60",
        outline ? "border border-border active:bg-muted" : "bg-brand-700 text-white active:bg-brand-600",
      )}
    >
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

function Note({ tone, children }: { tone: "ok" | "warn"; children: React.ReactNode }) {
  const Icon = tone === "ok" ? CheckCircle2 : TriangleAlert;
  return (
    <p role="status" className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-sm", tone === "ok" ? "bg-green-50 text-green-900" : "bg-amber-50 text-amber-900")}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// ── Notifications ─────────────────────────────────────────────────────────

type PushState = "loading" | "off" | "on" | "blocked" | "install" | "insecure" | "dev" | "unsupported" | "unconfigured";

const PUSH_HELP: Partial<Record<PushState, string>> = {
  blocked: "Notifications are blocked for this site. Open your browser's site settings, set Notifications to Allow, then reopen this page.",
  install: "On iPhone, add this app to your Home Screen first (Share, then Add to Home Screen), open it from there, and turn notifications on.",
  insecure: "Notifications need a secure (https) address.",
  dev: "Notifications work only in the production build.",
  unsupported: "This browser can't receive notifications. Please use Chrome, Edge, Firefox or Safari.",
  unconfigured: "Notifications are not set up on the server yet. Please tell your administrator.",
};

/** How long to wait for a test notification to reach the device. */
const TEST_WAIT_MS = 20_000;

function NotificationCard({ vapidKey }: { vapidKey: string | null }) {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState<"toggle" | "test" | null>(null);
  const [test, setTest] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      if (!vapidKey) return setState("unconfigured");
      const support = pushSupport();
      if (support !== "ok") return setState(support);
      if (Notification.permission === "denied") return setState("blocked");
      setState((await syncPush(vapidKey).catch(() => false)) ? "on" : "off");
    })();
  }, [vapidKey]);

  async function turnOn() {
    if (!vapidKey) return;
    setBusy("toggle");
    setTest(null);
    try {
      const r = await enablePush(vapidKey);
      if (r.ok) {
        setState("on");
        toast.success("Notifications are on");
      } else {
        if (Notification.permission === "denied") setState("blocked");
        toast.error(r.error);
      }
    } catch {
      toast.error("Could not turn notifications on. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function turnOff() {
    setBusy("toggle");
    setTest(null);
    try {
      await disablePush();
      setState("off");
      toast.success("Notifications are off on this device");
    } catch {
      toast.error("Could not turn notifications off. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    setTest(null);
    let stop = () => {};
    try {
      const sub = await currentSubscription();
      if (!sub) {
        setState("off");
        return;
      }
      const testId = crypto.randomUUID();
      // Start listening before sending: the push can beat the server's reply.
      const arrived = new Promise<boolean>((resolve) => {
        const onMessage = (e: MessageEvent) => {
          if (e.data?.type === "push-received" && e.data.id === testId) resolve(true);
        };
        navigator.serviceWorker.addEventListener("message", onMessage);
        const timer = setTimeout(() => resolve(false), TEST_WAIT_MS);
        stop = () => {
          clearTimeout(timer);
          navigator.serviceWorker.removeEventListener("message", onMessage);
        };
      });
      const r = await sendTestPush({ endpoint: sub.endpoint, testId });
      if (!r.ok) setTest({ tone: "warn", text: r.error });
      else if (await arrived) setTest({ tone: "ok", text: "Working. The test reached this device. If you didn't see it pop up, check your phone's notification and Do Not Disturb settings." });
      else setTest({ tone: "warn", text: "Sent, but it hasn't reached this device yet. Check your internet connection, and turn off battery saver for this browser or app." });
    } catch {
      setTest({ tone: "warn", text: "The test could not be sent. Check your connection and try again." });
    } finally {
      stop();
      setBusy(null);
    }
  }

  const on = state === "on";
  return (
    <Panel icon={on ? BellRing : Bell} title="Notifications" on={on} status={state === "loading" ? "Checking" : on ? "On" : state === "blocked" ? "Blocked" : "Off"}>
      {PUSH_HELP[state] ? (
        <Note tone="warn">{PUSH_HELP[state]}</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Get an alert on this device when there is work for you, even when the app is closed.</p>
          {state === "off" && <Action busy={busy === "toggle"} onClick={turnOn}>Turn on notifications</Action>}
          {on && (
            <div className="grid grid-cols-2 gap-2">
              <Action busy={busy === "test"} disabled={busy !== null} onClick={runTest}>Send a test</Action>
              <Action outline busy={busy === "toggle"} disabled={busy !== null} onClick={turnOff}>Turn off</Action>
            </div>
          )}
          {test && <Note tone={test.tone}>{test.text}</Note>}
        </>
      )}
    </Panel>
  );
}

// ── Location ──────────────────────────────────────────────────────────────

type LocationState = "loading" | "off" | "on" | "blocked" | "unsupported";

function LocationCard() {
  const [state, setState] = useState<LocationState>("loading");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => {
    if (!("geolocation" in navigator) || !window.isSecureContext) return setState("unsupported");
    let status: PermissionStatus | null = null;
    const read = () => status && setState(status.state === "granted" ? "on" : status.state === "denied" ? "blocked" : "off");
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((s) => {
        status = s;
        read();
        s.addEventListener("change", read);
      })
      .catch(() => setState("off"));
    if (!navigator.permissions) setState("off");
    return () => status?.removeEventListener("change", read);
  }, []);

  function locate() {
    setBusy(true);
    setResult(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        setState("on");
        setResult({ tone: "ok", text: `Working. Your position was found, accurate to about ${Math.round(p.coords.accuracy)} m.` });
      },
      (err) => {
        setBusy(false);
        if (err.code === err.PERMISSION_DENIED) setState("blocked");
        else setResult({ tone: "warn", text: "Your position couldn't be found. Turn on GPS / Location in your phone's settings and try again near a window or outside." });
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  const on = state === "on";
  return (
    <Panel icon={MapPin} title="Location" on={on} status={state === "loading" ? "Checking" : on ? "On" : state === "blocked" ? "Blocked" : "Off"}>
      {state === "blocked" ? (
        <Note tone="warn">Location is blocked for this site. Open your browser&apos;s site settings, set Location to Allow, then reopen this page.</Note>
      ) : state === "unsupported" ? (
        <Note tone="warn">This browser can&apos;t share location.</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Saved with a job when you start the trip, arrive and finish. You are not tracked in between.</p>
          {state !== "loading" && (
            <Action outline={on} busy={busy} onClick={locate}>{on ? "Check location" : "Turn on location"}</Action>
          )}
          {on && <p className="text-xs text-muted-foreground">To turn it off, use your browser&apos;s site settings.</p>}
          {result && <Note tone={result.tone}>{result.text}</Note>}
        </>
      )}
    </Panel>
  );
}
