"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { homeRouteFor } from "@/lib/auth/home-route";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { rateLimit } from "@/lib/rate-limit";
import { sendToDevice, vapidPublicKey } from "@/lib/push";

const EXPIRED = "Your session has expired. Please sign in again.";

/**
 * The browser hands us the URL we will later POST to, so only real push
 * services are accepted — never an arbitrary or internal address.
 */
const PUSH_HOSTS = ["googleapis.com", "google.com", "mozilla.com", "push.apple.com", "notify.windows.com"];
function isPushEndpoint(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((h) => u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const deviceSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint),
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{16,40}$/),
});

/** Register this device for the signed-in user (takes it over from whoever had it before). */
export async function savePushDevice(input: z.input<typeof deviceSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return fail(EXPIRED);
    const parsed = deviceSchema.safeParse(input);
    if (!parsed.success) return fail("This browser's notification service isn't supported. Please use Chrome, Edge, Firefox or Safari.");
    const userAgent = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
    const values = { ...parsed.data, userId: user.id, userAgent };
    await db.insert(pushSubscriptions).values(values).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { ...values, updatedAt: new Date() } });
    return ok(undefined);
  });
}

/** Stop sending to this device. */
export async function removePushDevice(endpoint: string): Promise<ActionResult> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return fail(EXPIRED);
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
    return ok(undefined);
  });
}

/** Send a test notification to this device only. */
export async function sendTestPush(input: { endpoint: string; testId: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return fail(EXPIRED);
    if (!vapidPublicKey()) return fail("Notifications are not set up on the server yet.");
    const limit = await rateLimit(`push-test:${user.id}`, 10, 60);
    if (!limit.ok) return fail(`Too many tests. Try again in ${limit.retryAfter} seconds.`);
    const device = (await db.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, input.endpoint), eq(pushSubscriptions.userId, user.id)))).at(0);
    if (!device) return fail("This device isn't registered. Turn notifications off and on again.");
    const outcome = await sendToDevice(device, {
      title: "Test notification",
      body: "Notifications are working on this device.",
      url: homeRouteFor(user) === "/m" ? "/m/profile" : "/profile",
      tag: "test",
      urgent: true,
      id: input.testId.slice(0, 64),
    });
    if (outcome === "gone") return fail("This device's registration has expired. Turn notifications off and on again.");
    if (outcome === "failed") return fail("The notification service refused the message. Turn notifications off and on again; if it keeps failing, tell your administrator.");
    return ok(undefined);
  });
}
