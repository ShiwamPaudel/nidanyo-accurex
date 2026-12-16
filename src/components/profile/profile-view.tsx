"use client";

import { useTransition } from "react";
import { LogOut, Palette } from "lucide-react";
import { ThemeChoice } from "@/components/theme/theme-choice";
import { initials } from "@/lib/utils";
import { signOutDevice } from "@/lib/push-client";
import { DeviceSettings } from "./device-settings";

/** Who is signed in, this device's permissions, and sign-out. Shared by the collector app and the main app. */
export function ProfileView({ user, vapidKey, showLocation }: { user: { name: string; email: string; roleName: string }; vapidKey: string | null; showLocation: boolean }) {
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <section className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-700 text-base font-semibold text-white">{initials(user.name)}</span>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{user.name}</p>
          <p className="truncate text-sm text-muted-foreground">{user.roleName}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 shadow-card">
        <div className="mb-3 flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Palette className="size-5" /></span>
          <p className="text-base font-semibold">Theme</p>
        </div>
        <ThemeChoice />
      </section>

      <DeviceSettings vapidKey={vapidKey} showLocation={showLocation} />

      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await signOutDevice();
          })
        }
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-destructive shadow-card active:bg-danger-50 disabled:opacity-60"
      >
        <LogOut className="size-4" /> Sign out
      </button>
    </div>
  );
}
