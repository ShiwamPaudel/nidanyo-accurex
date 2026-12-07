"use client";

import { useEffect } from "react";
import { SYNC_KEY, syncPush } from "@/lib/push-client";

/** Once per sign-in, re-attach this device's notifications to the signed-in user. */
export function PushSync({ userId, vapidKey }: { userId: string; vapidKey: string | null }) {
  useEffect(() => {
    if (!vapidKey || sessionStorage.getItem(SYNC_KEY) === userId) return;
    syncPush(vapidKey)
      .then((done) => done && sessionStorage.setItem(SYNC_KEY, userId))
      .catch(() => {
        /* offline — tried again on the next page load */
      });
  }, [userId, vapidKey]);
  return null;
}
