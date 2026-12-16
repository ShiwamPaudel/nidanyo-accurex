import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { requireUser, hasAny } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLab } from "@/lib/queries/lab";
import { vapidPublicKey } from "@/lib/push";
import { PushSync } from "@/components/profile/push-sync";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { MobileShell } from "./m-shell";

export const metadata: Metadata = {
  title: { default: "Collector", template: "%s · Collector" },
  manifest: "/collector.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Collector" },
};

export const viewport: Viewport = {
  themeColor: "#075323",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

/** Phone app for field collectors — no sidebar, thumb-sized controls. */
export default async function CollectorLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (!hasAny(user, [PERMISSIONS.FIELD_COLLECT, PERMISSIONS.HOME_COLLECTION_MANAGE])) redirect("/no-access");
  const { lab } = await getLab(user.labId);
  return (
    <ThemeProvider initial={user.theme}>
    <MobileShell userName={user.name} labName={lab?.name ?? "Nidanyo"} isDesk={!user.permissions.includes(PERMISSIONS.FIELD_COLLECT)}>
      <PushSync userId={user.id} vapidKey={vapidPublicKey()} />
      {children}
    </MobileShell>
    </ThemeProvider>
  );
}
