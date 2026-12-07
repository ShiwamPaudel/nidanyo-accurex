/** Delete the pages the service worker keeps for offline use (they show patient data). */
export async function clearOfflinePages() {
  if (!("caches" in window)) return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.endsWith("-pages")).map((k) => caches.delete(k)));
  } catch {
    /* storage blocked — nothing was cached either */
  }
}
