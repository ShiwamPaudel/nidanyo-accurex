import { requirePermission, hasPermission, isProvider } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabelConfig } from "@/lib/labels";
import { barcodeDataUrl } from "@/lib/barcode";
import { LabelSettingsForm } from "./label-settings-form";

export const metadata = { title: "Labels & Printing" };

export default async function LabelSettingsPage() {
  const user = await requirePermission(PERMISSIONS.SETTINGS_VIEW);
  const cfg = await getLabelConfig(user.labId);
  const sample = await barcodeDataUrl("S-000123", { height: 9, scale: 3 });
  return <LabelSettingsForm initial={cfg} canManage={hasPermission(user, PERMISSIONS.SETTINGS_MANAGE)} isProvider={isProvider(user)} sampleBarcode={sample} />;
}
