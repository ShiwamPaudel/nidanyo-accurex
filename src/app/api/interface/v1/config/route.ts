import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { analyzers, analyzerTestMaps, labs } from "@/db/schema";
import { bridgeRoute, json } from "@/lib/interface/http";

export const dynamic = "force-dynamic";

/** GET — the analyzers this bridge runs, their links and channel codes. */
export const GET = bridgeRoute(async (_req, bridge) => {
  const lab = (await db.select({ name: labs.name }).from(labs).where(eq(labs.id, bridge.labId))).at(0);
  const list = await db.select().from(analyzers).where(and(eq(analyzers.labId, bridge.labId), eq(analyzers.bridgeId, bridge.id), eq(analyzers.isActive, true)));
  const maps = list.length
    ? await db.select().from(analyzerTestMaps).where(and(inArray(analyzerTestMaps.analyzerId, list.map((a) => a.id)), eq(analyzerTestMaps.isActive, true)))
    : [];
  return json({
    ok: true,
    bridge: { id: bridge.id, name: bridge.name },
    lab: lab?.name ?? null,
    pollSeconds: 20,
    analyzers: list
      .filter((a) => a.protocol !== "file")
      .map((a) => ({
        id: a.id,
        name: a.name,
        protocol: a.protocol,
        direction: a.direction,
        orderMode: a.orderMode,
        transport: a.transport,
        host: a.host,
        port: a.port,
        serialPort: a.serialPort,
        baudRate: a.baudRate ?? 9600,
        qcPrefix: a.qcPrefix ?? "QC",
        options: a.driverOptions ?? {},
        codes: [...new Set(maps.filter((m) => m.analyzerId === a.id).map((m) => m.analyzerCode))],
      })),
  });
});
