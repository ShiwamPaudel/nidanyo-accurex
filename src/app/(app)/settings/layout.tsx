import { requireUser } from "@/lib/auth/guard";
import { settingsSections } from "./sections";
import { SettingsFrame } from "./settings-nav";

/** Open to everyone for their own appearance; every other screen checks its own permission. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <SettingsFrame sections={settingsSections(user)}>{children}</SettingsFrame>;
}
