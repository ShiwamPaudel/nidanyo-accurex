import { redirect } from "next/navigation";
import { requireUser, hasAny } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabelConfig, loadLabels, visitLabel } from "@/lib/labels";
import { barcodeDataUrl } from "@/lib/barcode";
import { PrintToolbar } from "@/components/print/print-sheet";
import { LabelFace } from "@/components/labels/label-face";

export const metadata = { title: "Sample labels" };

/**
 * Browser label printing: each label is its own page at the exact label size,
 * so a thermal printer's driver feeds one label per page. Pick the same label
 * size in the printer driver once and keep the print dialog's margins at None.
 */
export default async function LabelsPrintPage({ searchParams }: { searchParams: Promise<{ visit?: string; samples?: string; auto?: string }> }) {
  const user = await requireUser();
  if (!hasAny(user, [PERMISSIONS.LABEL_PRINT, PERMISSIONS.SAMPLE_VIEW, PERMISSIONS.SAMPLE_MANAGE])) redirect("/no-access");
  const sp = await searchParams;
  const cfg = await getLabelConfig(user.labId);
  const labels = await loadLabels(user.labId, { visitId: sp.visit, sampleIds: (sp.samples ?? "").split(",").filter(Boolean) });
  if (cfg.extraVisitLabel && sp.visit && labels.length) labels.push(visitLabel(labels[0]));
  const copies = labels.flatMap((l) => Array.from({ length: cfg.copies }, () => l));
  const barH = Math.max(5, Math.round(cfg.heightMm * 0.36));
  const codes = await Promise.all(labels.map((l) => barcodeDataUrl(l.code, { height: barH, scale: 3, includetext: true })));
  const byCode = new Map(labels.map((l, i) => [l.code, codes[i]]));

  return (
    <div className="min-h-screen bg-[#eef1ee] print:bg-white">
      <style>{`@page { size: ${cfg.widthMm}mm ${cfg.heightMm}mm; margin: 0; } @media print { .label-page { break-after: page; } .label-page:last-child { break-after: auto; } body { margin: 0; } }`}</style>
      <PrintToolbar autoPrint={sp.auto === "1"} />
      <div className="flex flex-wrap justify-center gap-4 p-8 print:block print:p-0">
        {copies.length === 0 && <p className="text-sm text-[#647067]">No tubes to label.</p>}
        {copies.map((l, i) => (
          <div key={`${l.code}-${i}`} className="label-page shadow-card print:shadow-none">
            <LabelFace label={l} cfg={cfg} barcode={byCode.get(l.code) ?? ""} />
          </div>
        ))}
      </div>
    </div>
  );
}
