"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/**
 * Front-desk alert for collector add-on requests. Polls a tiny endpoint and,
 * when a new request arrives, raises a toast (and refreshes the sidebar badge)
 * so the desk can approve while the collector is still at the patient's home.
 * (A push notification also arrives straight away, so once a minute is enough.)
 */
export function AddonAlerts() {
  const router = useRouter();
  const last = useRef<{ n: number; latest: number } | null>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await fetch("/api/home-collection/pending", { cache: "no-store" });
        if (!res.ok) return;
        const cur = (await res.json()) as { n: number; latest: number };
        const prev = last.current;
        last.current = cur;
        if (prev && cur.latest > prev.latest && cur.n > 0) {
          toast.info(`${cur.n} add-on request${cur.n === 1 ? "" : "s"} from collectors`, {
            description: "A patient asked the collector for more tests. Approve to add them to the bill.",
            duration: 15000,
            action: { label: "Review", onClick: () => router.push("/home-collection") },
          });
          router.refresh();
        } else if (prev && cur.n !== prev.n) {
          router.refresh();
        }
      } catch {
        // offline — try again next tick
      }
    }
    tick();
    const id = setInterval(() => !stop && document.visibilityState === "visible" && tick(), 60000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [router]);

  return null;
}
