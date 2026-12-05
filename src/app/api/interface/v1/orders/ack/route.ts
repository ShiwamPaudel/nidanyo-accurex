import { bridgeRoute, json, readJson } from "@/lib/interface/http";
import { bridgeAnalyzer, logInterface, markSentByCodes } from "@/lib/interface/core";

export const dynamic = "force-dynamic";

/** POST { analyzerId, sampleCodes[] } — batch orders were delivered to the analyzer. */
export const POST = bridgeRoute(async (req, bridge) => {
  const b = await readJson<{ analyzerId?: string; sampleCodes?: string[] }>(req);
  const analyzer = await bridgeAnalyzer(bridge, b?.analyzerId);
  if (!analyzer) return json({ ok: false, error: "Analyzer not assigned to this bridge" }, 404);
  const codes = (b?.sampleCodes ?? []).filter((c) => typeof c === "string" && c.trim()).slice(0, 500);
  const n = await markSentByCodes(analyzer, codes);
  if (n) await logInterface({ labId: bridge.labId, bridgeId: bridge.id, analyzerId: analyzer.id, direction: "out", kind: "order", sampleCode: codes.join(", ").slice(0, 120), summary: `${n} tube order${n === 1 ? "" : "s"} sent to ${analyzer.name}` });
  return json({ ok: true, marked: n });
});
