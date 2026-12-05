import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { hasAny } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabelConfig, loadLabels, toPrinterLanguage, visitLabel } from "@/lib/labels";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Raw printer commands for a visit's tube labels (or chosen tubes), for the
 * browser to hand to the Nidanyo Bridge. `?format=raw` returns the commands as
 * a downloadable .zpl / .prn file instead (useful for testing a printer).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !hasAny(user, [PERMISSIONS.LABEL_PRINT, PERMISSIONS.SAMPLE_VIEW, PERMISSIONS.SAMPLE_MANAGE, PERMISSIONS.FIELD_COLLECT])) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  const u = new URL(req.url);
  const visitId = u.searchParams.get("visit");
  const sampleIds = (u.searchParams.get("samples") ?? "").split(",").filter(Boolean);
  const cfg = await getLabelConfig(user.labId);
  const labels = await loadLabels(user.labId, { visitId, sampleIds });
  if (labels.length === 0) return NextResponse.json({ error: "No tubes to label." }, { status: 404 });
  if (cfg.extraVisitLabel && visitId) labels.push(visitLabel(labels[0]));
  const data = toPrinterLanguage(labels, cfg);
  await audit(user, "label.print", { summary: `Printed ${labels.length} label${labels.length === 1 ? "" : "s"} (${cfg.language.toUpperCase()}) ${labels.map((l) => l.code).join(", ")}` });
  if (u.searchParams.get("format") === "raw") {
    return new NextResponse(data, {
      headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="labels.${cfg.language === "zpl" ? "zpl" : "prn"}"` },
    });
  }
  return NextResponse.json({ language: cfg.language, printer: cfg.printerName, bridgeUrl: cfg.bridgeUrl, count: labels.length, data }, { headers: { "cache-control": "no-store" } });
}
