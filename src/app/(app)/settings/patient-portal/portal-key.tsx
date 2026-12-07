"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setPortalKey } from "@/lib/actions/settings-actions";

export function PortalKey({ hint }: { hint: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key, setKey] = useState<string | null>(null);

  function change(on: boolean, question: string | null) {
    if (question && !confirm(question)) return;
    start(async () => {
      const res = await setPortalKey(on);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? "Saved");
      setKey(res.data.key);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {key && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="mb-2 text-sm font-medium text-amber-900">Copy this key now. It is not shown again.</p>
          <div className="flex gap-2">
            <Input readOnly value={key} onFocus={(e) => e.target.select()} className="font-mono text-xs" aria-label="Portal key" />
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                navigator.clipboard.writeText(key).then(
                  () => toast.success("Copied"),
                  () => toast.error("Could not copy. Select the key and copy it."),
                )
              }
            >
              <Copy className="size-4" /> Copy
            </Button>
          </div>
        </div>
      )}
      {hint && !key && (
        <p className="text-sm">
          Active key ending in <code className="rounded bg-muted px-1">{hint}</code>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={hint ? "outline" : "primary"}
          loading={pending}
          onClick={() => change(true, hint ? "Create a new key? The portal stops working until it is given the new one." : null)}
        >
          <KeyRound className="size-4" /> {hint ? "Replace key" : "Create key"}
        </Button>
        {hint && (
          <Button variant="ghost" className="text-destructive" loading={pending} onClick={() => change(false, "Turn the patient portal off? Patients can no longer sign in there.")}>
            Turn off
          </Button>
        )}
      </div>
    </div>
  );
}
