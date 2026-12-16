/* Nidanyo service worker — app-shell caching for an installable, resilient PWA.
   Static assets are cached. Pages hold patient data, so the only ones kept are
   the collector's own jobs (/m), for use without signal, and the app deletes
   those at sign-out and on the sign-in page (src/lib/offline-pages.ts). */
const VERSION = "nidanyo-v3"; // changing this deletes every older cache
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(["/icons/nidanyo-192.png", "/manifest.webmanifest"]).catch(() => {})),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache auth, API, or server-action responses.
  if (url.pathname.startsWith("/api") || url.pathname.startsWith("/login") || url.pathname.startsWith("/r/")) return;

  // Hashed static assets — cache first.
  if (url.pathname.startsWith("/_next/static") || url.pathname.startsWith("/uploads") || /\.(png|jpg|jpeg|svg|webp|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
        return res;
      })),
    );
    return;
  }

  // Collector pages — network first, last loaded copy when offline.
  if (request.mode === "navigate" && (url.pathname === "/m" || url.pathname.startsWith("/m/"))) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(PAGE_CACHE).then((c) => c.put(request, copy)));
          }
          return res;
        })
        .catch(async () => {
          const pages = await caches.open(PAGE_CACHE);
          return (await pages.match(request)) || (await pages.match("/m")) || Response.error();
        }),
    );
  }
});

/* ── Push notifications ─────────────────────────────────────────────────── */

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    /* unreadable payload — still show something, browsers require it */
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(msg.title || "Nidanyo", {
        body: msg.body || "",
        icon: "/icons/nidanyo-192.png",
        badge: "/icons/nidanyo-192.png",
        tag: msg.tag || undefined,
        renotify: !!msg.tag,
        requireInteraction: !!msg.urgent,
        vibrate: msg.urgent ? [200, 100, 200] : [120],
        data: { url: msg.url || "/" },
      });
      // Lets the Test button on the profile page confirm the message arrived.
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      pages.forEach((p) => p.postMessage({ type: "push-received", id: msg.id }));
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Reuse a page already showing it; otherwise open a new one, so a
      // half-typed result or bill in another tab is never navigated away.
      const same = pages.find((p) => p.url === url.href);
      if (same) return same.focus();
      return self.clients.openWindow(url.href);
    })(),
  );
});
