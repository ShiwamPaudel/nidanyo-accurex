import { requireUser } from "@/lib/auth/guard";
import { settingsSections } from "./sections";
import { SettingsHome } from "./settings-nav";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  return <SettingsHome sections={settingsSections(await requireUser())} />;
}
