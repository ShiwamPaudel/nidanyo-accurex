import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { homeRouteFor } from "@/lib/auth/home-route";
import { getLab } from "@/lib/queries/lab";
import { getNavBadges } from "@/lib/queries/badges";
import { AppShell } from "@/components/shell/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Field collectors work only in the phone app.
  if (homeRouteFor(user) === "/m") redirect("/m");
  const [{ lab }, badges] = await Promise.all([getLab(user.labId), getNavBadges(user.labId)]);

  return (
    <AppShell
      user={{
        name: user.name,
        email: user.email,
        roleName: user.roleName,
        permissions: user.permissions,
      }}
      labName={lab?.name ?? "Nidanyo"}
      badges={badges}
    >
      {children}
    </AppShell>
  );
}
