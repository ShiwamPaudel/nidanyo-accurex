"use client";

import { useState, useTransition } from "react";
import { LogOut, Palette, Pencil } from "lucide-react";
import { toast } from "sonner";
import { ThemeChoice } from "@/components/theme/theme-choice";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { saveMyName } from "@/lib/actions/profile-actions";
import { initials } from "@/lib/utils";
import { signOutDevice } from "@/lib/push-client";
import { DeviceSettings } from "./device-settings";

/** Who is signed in, this device's permissions, and sign-out. Shared by the collector app and the main app. */
export function ProfileView({ user, vapidKey, showLocation }: { user: { name: string; email: string; roleName: string }; vapidKey: string | null; showLocation: boolean }) {
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <NameCard user={user} />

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

function NameCard({ user }: { user: { name: string; email: string; roleName: string } }) {
  const [name, setName] = useState<string | null>(null);
  const [saving, start] = useTransition();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveMyName(name ?? "");
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Name saved");
      setName(null);
    });
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-700 text-base font-semibold text-white">{initials(user.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{user.name}</p>
          <p className="truncate text-sm text-muted-foreground">{user.roleName}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        {name === null && (
          <Button variant="outline" size="sm" onClick={() => setName(user.name)}>
            <Pencil className="size-4" /> Edit name
          </Button>
        )}
      </div>
      {name !== null && (
        <form onSubmit={save} className="mt-4 space-y-3 border-t border-border pt-4">
          <Field label="Name" htmlFor="my-name">
            <Input id="my-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setName(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={name.trim().length < 2}>
              Save
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
