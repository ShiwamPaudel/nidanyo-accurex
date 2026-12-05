import { bridgeRoute, json, readJson } from "@/lib/interface/http";
import { bridgeAnalyzer, ingestResults, logInterface, type IncomingResult } from "@/lib/interface/core";

export const dynamic = "force-dynamic";

/**
 * POST { analyzerId, results: [{ sampleCode, analyzerCode, value, unit?, flags?, status?, measuredAt? }], raw? }
 * One message from the analyzer (an ASTM/HL7 result transmission), already parsed by the bridge.
 */
export const POST = bridgeRoute(async (req, bridge) => {
  const b = await readJson<{ analyzerId?: string; results?: IncomingResult[]; raw?: string }>(req);
  const analyzer = await bridgeAnalyzer(bridge, b?.analyzerId);
  if (!analyzer) return json({ ok: false, error: "Analyzer not assigned to this bridge" }, 404);
  const results = Array.isArray(b?.results) ? b!.results.slice(0, 2000) : [];
  if (results.length === 0) {
    await logInterface({ labId: bridge.labId, bridgeId: bridge.id, analyzerId: analyzer.id, direction: "in", kind: "result", status: "ignored", summary: "Message without results", raw: b?.raw ?? null });
    return json({ ok: true, tests: 0 });
  }
  const out = await ingestResults(bridge, analyzer, results, typeof b?.raw === "string" ? b.raw : null);
  return json({ ok: true, ...out });
});
