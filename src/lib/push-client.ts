import { removePushDevice, savePushDevice } from "@/lib/actions/push-actions";
import { logoutAction } from "@/lib/actions/auth-actions";
import { clearOfflinePages } from "@/lib/offline-pages";

/** Browser side of web push. Import from client components only. */

export type PushSupport = "ok" | "install" | "insecure" | "dev" | "unsupported";

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return "insecure";
  // The service worker is production-only (it would cache dev bundles).
  if (process.env.NODE_ENV !== "production") return "dev";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ok";
  // iPhone / iPad offer push only to apps added to the Home Screen.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios ? "install" : "unsupported";
}

function toBytes(base64url: string) {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

function toBase64url(buf: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
}

async function subscribeAndSave(vapidKey: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older server key can never be delivered to.
  const key = sub?.options.applicationServerKey;
  if (sub && key && toBase64url(key) !== vapidKey.replace(/=+$/, "")) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(vapidKey) });
  const p256dh = sub.getKey("p256dh");
  const auth = sub.getKey("auth");
  if (!p256dh || !auth) return { ok: false, error: "This browser can't receive notifications." };
  const r = await savePushDevice({ endpoint: sub.endpoint, p256dh: toBase64url(p256dh), auth: toBase64url(auth) });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/** Ask permission and register this device. Must run from a tap. */
export async function enablePush(vapidKey: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return { ok: false, error: "Notifications are blocked for this site in your browser settings." };
  if (permission !== "granted") return { ok: false, error: "Permission wasn't given." };
  return subscribeAndSave(vapidKey);
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await removePushDevice(sub.endpoint);
  await sub.unsubscribe();
}

/**
 * A device that has notifications on belongs to whoever is signed in. Signing
 * out detaches it (see signOutDevice); this attaches it again at sign-in.
 */
export async function syncPush(vapidKey: string): Promise<boolean> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  if (!(await currentSubscription())) return false;
  return (await subscribeAndSave(vapidKey)).ok;
}

export const SYNC_KEY = "nidanyo-push-sync";

/**
 * Sign out, stop this device receiving the user's notifications, and leave no
 * patient data behind. Loads the sign-in page fresh rather than through the
 * router, which would keep visited pages in memory for the Back button.
 */
export async function signOutDevice() {
  const sub = await currentSubscription().catch(() => null);
  sessionStorage.removeItem(SYNC_KEY);
  await clearOfflinePages();
  await logoutAction(sub?.endpoint);
  window.location.replace("/login");
}
