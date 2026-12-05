import { bridgeRoute, json } from "@/lib/interface/http";
import { bridgeAnalyzer, logInterface, ordersForSample, pendingBatch } from "@/lib/interface/core";

export const dynamic = "force-dynamic";

/**
 * GET ?analyzerId=…&sample=CODE  — host query: the tests to run on this tube
 * GET ?analyzerId=…              — batch: tubes waiting for this analyzer
 */
export const GET = bridgeRoute(async (req, bridge) => {
  const url = new URL(req.url);
  const analyzer = await bridgeAnalyzer(bridge, url.searchParams.get("analyzerId"));
  if (!analyzer) return json({ ok: false, error: "Analyzer not assigned to this bridge" }, 404);
  if (analyzer.direction !== "bi") return json({ ok: true, orders: [] });
  const sample = url.searchParams.get("sample")?.trim();
  if (sample) {
    const order = await ordersForSample(analyzer, sample);
    await logInterface({
      labId: bridge.labId,
      bridgeId: bridge.id,
      analyzerId: analyzer.id,
      direction: "out",
      kind: "query",
      sampleCode: sample.toUpperCase(),
      status: order ? "ok" : "ignored",
      summary: order ? `Host query → ${order.tests.map((t) => t.code).join(", ")}` : "Host query → no pending tests for this tube",
    });
    return json({ ok: true, orders: order ? [order] : [] });
  }
  const orders = await pendingBatch(analyzer, Math.min(200, Number(url.searchParams.get("limit")) || 50));
  return json({ ok: true, orders });
});
