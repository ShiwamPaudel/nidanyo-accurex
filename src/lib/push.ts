import "server-only";
import { after } from "next/server";
import { sendNotification, WebPushError } from "web-push";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { pushSubscriptions, roles, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/rbac/permissions";

/**
 * Web Push (VAPID) delivery.
 *
 * Notifications show on lock screens, so a message must never carry a patient's
 * name, phone, address, result or diagnosis: visit / job codes and counts only.
 * The detail is behind the sign-in, one tap away.
 */
export interface PushMessage {
  title: string;
  body: string;
  /** In-app path opened on tap, e.g. "/approval/<visitId>". */
  url: string;
  /** Messages with the same tag replace each other instead of stacking up. */
  tag: string;
  /** Delivered at high priority and kept on screen until dismissed. */
  urgent?: boolean;
  /** Echoed back by the service worker so the Test button can confirm arrival. */
  id?: string;
}

type Target = { id: string; endpoint: string; p256dh: string; auth: string };
export type PushOutcome = "sent" | "gone" | "failed";

function vapidDetails() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const app = process.env.NEXT_PUBLIC_APP_URL?.trim();
  // Push services want a way to reach the sender. Apple rejects localhost.
  const subject = process.env.VAPID_SUBJECT?.trim() || (app?.startsWith("https://") ? app : "https://localhost");
  return { subject, publicKey, privateKey };
}

/** Public VAPID key for the browser, or null when push isn't configured. */
export function vapidPublicKey(): string | null {
  return vapidDetails()?.publicKey ?? null;
}

/** Send to one device. A device the push service no longer knows is forgotten. */
export async function sendToDevice(t: Target, msg: PushMessage): Promise<PushOutcome> {
  const details = vapidDetails();
  if (!details) return "failed";
  try {
    await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify(msg), {
      vapidDetails: details,
      TTL: msg.urgent ? 24 * 3600 : 12 * 3600,
      urgency: msg.urgent ? "high" : "normal",
      timeout: 10_000,
    });
    await db.update(pushSubscriptions).set({ lastSuccessAt: new Date() }).where(eq(pushSubscriptions.id, t.id));
    return "sent";
  } catch (err) {
    const status = err instanceof WebPushError ? err.statusCode : 0;
    if (status === 404 || status === 410) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, t.id));
      return "gone";
    }
    console.error("[push] delivery failed", status || (err instanceof Error ? err.message : err));
    return "failed";
  }
}

async function deliver(userIds: string[], msg: PushMessage) {
  if (userIds.length === 0) return;
  const targets = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.id, pushSubscriptions.userId))
    .where(and(inArray(pushSubscriptions.userId, userIds), eq(users.isActive, true)));
  await Promise.allSettled(targets.map((t) => sendToDevice(t, msg)));
}

/** Active staff of the lab whose role holds a permission. */
export async function usersWithPermission(labId: string, perm: PermissionKey): Promise<string[]> {
  const rows = await db
    .select({ id: users.id, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.labId, labId), eq(users.isActive, true)));
  return rows.filter((r) => (r.permissions ?? []).includes(perm)).map((r) => r.id);
}

/**
 * Queue a notification. Recipients are looked up and messages sent after the
 * response has gone out, so staff never wait on a push service, and a failure
 * here can never undo the lab work that triggered it. Whoever did the action is
 * not notified about it.
 */
export function push(msg: PushMessage, recipients: () => Promise<(string | null | undefined)[]>) {
  if (!vapidDetails()) return;
  const task = async () => {
    try {
      const [ids, actor] = await Promise.all([recipients(), getCurrentUser().catch(() => null)]);
      const unique = [...new Set(ids.filter((id): id is string => !!id))];
      await deliver(unique.filter((id) => id !== actor?.id), msg);
    } catch (err) {
      console.error("[push] could not notify", err);
    }
  };
  try {
    after(task);
  } catch {
    void task(); // outside a request (scripts)
  }
}
