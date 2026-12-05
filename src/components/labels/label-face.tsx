import type { LabelConfig, LabelData } from "@/lib/label-config";

/**
 * One sample label, drawn at its real size in millimetres. Used by the
 * browser print page (one label per page) and the settings preview.
 */
export function LabelFace({ label: l, cfg, barcode }: { label: LabelData; cfg: Pick<LabelConfig, "widthMm" | "heightMm" | "showPatient" | "showAgeSex" | "showVisit" | "showTests" | "showDate">; barcode: string }) {
  const small = cfg.heightMm <= 22;
  const second = [cfg.showAgeSex ? l.ageSex : "", cfg.showVisit ? l.visitCode : ""].filter(Boolean).join("  ");
  const bottom = [l.sampleType, cfg.showTests ? l.tests : "", cfg.showDate ? l.date : ""].filter(Boolean).join(" · ");
  return (
    <div
      className="label-face flex flex-col overflow-hidden bg-white text-black"
      style={{ width: `${cfg.widthMm}mm`, height: `${cfg.heightMm}mm`, padding: "1.2mm 1.6mm", fontFamily: "Arial, Helvetica, sans-serif", lineHeight: 1.1 }}
    >
      {cfg.showPatient && (
        <div className="flex items-start justify-between gap-1" style={{ fontSize: small ? "2.4mm" : "2.9mm", fontWeight: 700 }}>
          <span className="truncate">{l.patientName}</span>
          {l.urgent && <span style={{ background: "#000", color: "#fff", padding: "0 0.8mm", fontSize: "2.3mm" }}>STAT</span>}
        </div>
      )}
      {second && <div style={{ fontSize: small ? "2mm" : "2.3mm" }}>{second}</div>}
      <div className="flex min-h-0 flex-1 items-center justify-center" style={{ padding: "0.4mm 0" }}>
        {barcode ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={barcode} alt={l.code} style={{ maxHeight: "100%", maxWidth: "100%", imageRendering: "pixelated" }} />
        ) : (
          <span style={{ fontSize: "3.4mm", fontWeight: 700, letterSpacing: "0.3mm" }}>{l.code}</span>
        )}
      </div>
      {bottom && <div className="truncate" style={{ fontSize: small ? "1.9mm" : "2.1mm" }}>{bottom}</div>}
    </div>
  );
}
