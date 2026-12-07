import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLab, getLabAsset } from "@/lib/queries/lab";
import { listSignatories } from "@/lib/queries/approval";
import { reportLayout } from "@/lib/report-layout";
import { ReportTextForm } from "./report-text-form";

export const metadata = { title: "Report Text" };

export default async function ReportTextPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [{ lab, settings }, header, footer, signatories] = await Promise.all([
    getLab(me.labId),
    getLabAsset(me.labId, "report_header"),
    getLabAsset(me.labId, "report_footer"),
    listSignatories(me.labId),
  ]);

  return (
    <ReportTextForm
      layout={reportLayout(settings)}
      preview={{
        lab: { name: lab?.name ?? "Laboratory", address: settings?.address, phone: settings?.phone, email: settings?.email, website: settings?.website, panVat: settings?.panVat },
        headerUrl: header?.url ?? null,
        footerUrl: footer?.url ?? null,
        marginTopMm: settings?.reportMarginTopMm,
        marginBottomMm: settings?.reportMarginBottomMm,
        marginXMm: settings?.reportMarginXMm,
        cal: settings?.calendarSystem,
        signatories: signatories.slice(0, 2),
      }}
      visitDate={Date.now()}
    />
  );
}
