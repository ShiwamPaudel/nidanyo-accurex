import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser, isProvider } from "@/lib/auth/guard";
import { homeRouteFor } from "@/lib/auth/home-route";
import { getLab } from "@/lib/queries/lab";
import { getNavBadges } from "@/lib/queries/badges";
import { vapidPublicKey } from "@/lib/push";
import { AppShell } from "@/components/shell/app-shell";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { PushSync } from "@/components/profile/push-sync";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Field collectors work only in the phone app.
  if (homeRouteFor(user) === "/m") redirect("/m");
  const [{ lab }, badges] = await Promise.all([getLab(user.labId), getNavBadges(user.labId)]);

  const narrow = (await cookies()).get("nidanyo_menu")?.value === "narrow";

  return (
    <ThemeProvider initial={user.theme}>
    <AppShell
      user={{
        name: user.name,
        email: user.email,
        roleName: user.roleName,
        permissions: user.permissions,
        isProvider: isProvider(user),
      }}
      labName={lab?.name ?? "Nidanyo"}
      badges={badges}
      startCollapsed={narrow}
    >
      <PushSync userId={user.id} vapidKey={vapidPublicKey()} />
      {children}
    </AppShell>
    </ThemeProvider>
  );
}
