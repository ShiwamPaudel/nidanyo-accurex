import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { backupsEnabled, listBackups } from "@/lib/backup";
import { fmtDateTime } from "@/lib/datetime";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { BackupNowButton } from "./backup-ui";

export const metadata = { title: "Backups" };
export const dynamic = "force-dynamic";

function size(n: number) {
  return n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default async function BackupsPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const isAdmin = me.roleKey === "super_admin" || me.roleKey === "lab_admin";
  const enabled = backupsEnabled();
  const scheduled = !!process.env.CRON_SECRET;
  const files = enabled ? await listBackups() : [];
  const lastAuto = files.find((f) => f.how === "auto");
  const stale = scheduled && (!lastAuto || Date.now() - lastAuto.uploadedAt.getTime() > 36 * 3_600_000);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">A copy of all data, kept for 30 days. Download one to keep it somewhere safe as well.</p>
          {!enabled ? (
            <p className="text-destructive">Backups are off: file storage is not connected. Ask Infobytes Nepal.</p>
          ) : !scheduled ? (
            <p className="text-amber-700 dark:text-amber-400">The nightly copy is not switched on yet. Ask Infobytes Nepal. You can still make one by hand.</p>
          ) : stale ? (
            <p className="text-destructive">No nightly copy in the last day and a half. Ask Infobytes Nepal to check.</p>
          ) : (
            <p className="text-success">A copy is made every night at about 2:00 AM.</p>
          )}
        </div>
        {isAdmin && enabled && <BackupNowButton />}
      </div>
      {files.length === 0 ? (
        <EmptyState title="No backups yet" description={enabled ? "The first one appears after tonight, or make one now." : "Backups start once file storage is connected."} />
      ) : (
        <TableWrap>
          <Table>
            <THead><TR><TH>Made on</TH><TH>How</TH><TH className="text-right">Size</TH><TH className="text-right">File</TH></TR></THead>
            <TBody>
              {files.map((f) => (
                <TR key={f.pathname}>
                  <TD>{fmtDateTime(f.uploadedAt)}</TD>
                  <TD>{f.how === "auto" ? <Badge tone="neutral">Nightly</Badge> : <Badge tone="info">By hand</Badge>}</TD>
                  <TD className="text-right tabular">{size(f.size)}</TD>
                  <TD className="text-right">{isAdmin ? <a href={`/api/backups/${f.name}`} className="text-sm text-info hover:underline">Download</a> : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
