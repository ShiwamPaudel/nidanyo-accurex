import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { analyzers, interfaceBridges } from "@/db/schema";
import { bridgeRoute, json, readJson } from "@/lib/interface/http";
import { logInterface } from "@/lib/interface/core";

export const dynamic = "force-dynamic";

type Body = {
  version?: string;
  hostname?: string;
  analyzers?: { id: string; state: "connected" | "idle" | "offline"; error?: string | null }[];
};

/** POST — the bridge is alive; report each analyzer link's state. */
export const POST = bridgeRoute(async (req, bridge) => {
  const b = (await readJson<Body>(req)) ?? {};
  const now = new Date();
  await db
    .update(interfaceBridges)
    .set({ lastSeenAt: now, version: b.version?.slice(0, 40) ?? bridge.version, hostname: b.hostname?.slice(0, 80) ?? bridge.hostname })
    .where(eq(interfaceBridges.id, bridge.id));
  for (const a of b.analyzers ?? []) {
    if (!a?.id || !["connected", "idle", "offline"].includes(a.state)) continue;
    const prev = (await db.select({ connection: analyzers.connection, lastError: analyzers.lastError }).from(analyzers).where(and(eq(analyzers.id, a.id), eq(analyzers.bridgeId, bridge.id)))).at(0);
    if (!prev) continue;
    const err = a.error ? String(a.error).slice(0, 300) : null;
    await db.update(analyzers).set({ connection: a.state, lastSeenAt: now, lastError: err }).where(eq(analyzers.id, a.id));
    if (prev.connection !== a.state || (err && err !== prev.lastError)) {
      await logInterface({ labId: bridge.labId, bridgeId: bridge.id, analyzerId: a.id, direction: "in", kind: err ? "error" : "status", status: err ? "error" : "ok", summary: err ? `${a.state}: ${err}` : `Link ${a.state}` });
    }
  }
  return json({ ok: true, serverTime: now.toISOString() });
});
