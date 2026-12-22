"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DatabaseBackup } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backupNow } from "@/lib/actions/backup-actions";

export function BackupNowButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button loading={pending} onClick={() => start(async () => { const r = await backupNow(); r.ok ? toast.success(r.message ?? "Backup saved") : toast.error(r.error); if (r.ok) router.refresh(); })}>
      <DatabaseBackup className="size-4" /> Back up now
    </Button>
  );
}
