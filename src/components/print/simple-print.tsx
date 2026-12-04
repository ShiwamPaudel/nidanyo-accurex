import { getLab, getLabAsset } from "@/lib/queries/lab";
import { PrintToolbar } from "@/components/print/print-sheet";
import { PrintHeader } from "@/components/print/letterhead";

/**
 * A plain A4 print page with the lab letterhead — used by invoices, worklists,
 * purchase orders and QC/TAT reports. Height follows the content.
 */
export async function SimplePrintPage({ labId, title, subtitle, children }: { labId: string; title: string; subtitle?: string; children: React.ReactNode }) {
  const { lab, settings } = await getLab(labId);
  const headerAsset = await getLabAsset(labId, "report_header");
  const labInfo = {
    name: lab?.name ?? "Laboratory",
    address: settings?.address,
    phone: settings?.phone,
    email: settings?.email,
    website: settings?.website,
    panVat: settings?.panVat,
  };
  const mx = settings?.reportMarginXMm ?? 12;
  return (
    <div className="min-h-screen bg-[#eef1ee] print-root">
      <PrintToolbar />
      <div className="py-6 print-page-wrap">
        <div className="a4-sheet shadow-card print-sheet print-fit" style={{ padding: 0 }}>
          {headerAsset?.url && <PrintHeader headerUrl={headerAsset.url} lab={labInfo} />}
          <div style={{ padding: headerAsset?.url ? `4mm ${mx}mm 10mm` : `${settings?.reportMarginTopMm ?? 14}mm ${mx}mm 10mm` }}>
            {!headerAsset?.url && <PrintHeader lab={labInfo} />}
            <div className="mt-3 text-center">
              <h2 className="inline-block rounded bg-brand-50 px-4 py-0.5 text-[13px] font-bold uppercase tracking-wider text-brand-700">{title}</h2>
              {subtitle && <p className="mt-1 text-[12px] text-[#647067]">{subtitle}</p>}
            </div>
            <div className="mt-4 text-[12px]">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
