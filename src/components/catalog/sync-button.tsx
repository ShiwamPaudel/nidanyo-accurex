"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { syncCatalog } from "@/lib/actions/sync-actions";
import type { SyncStep } from "@/lib/catalog-sync";

type Totals = Omit<SyncStep, "next">;
const zero: Totals = { checked: 0, reports: 0, pending: 0, testsAdded: 0, testsRemoved: 0, flagged: [] };

/** Carries edits to tests, profiles and packages into existing reports and pending visits. */
export function SyncButton({ changes, syncedAt }: { changes: number; syncedAt: Date | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [totals, setTotals] = useState<Totals>(zero);

  async function start() {
    setState("running");
    let sum = zero;
    setTotals(sum);
    let after: string | null = null;
    let startedAt: number | null = null;
    try {
      do {
        const r: Awaited<ReturnType<typeof syncCatalog>> = await syncCatalog({ after, startedAt });
        if (!r.ok) throw new Error(r.error);
        const d = r.data;
        sum = {
          checked: sum.checked + d.checked,
          reports: sum.reports + d.reports,
          pending: sum.pending + d.pending,
          testsAdded: sum.testsAdded + d.testsAdded,
          testsRemoved: sum.testsRemoved + d.testsRemoved,
          flagged: [...sum.flagged, ...d.flagged],
        };
        setTotals(sum);
        after = d.next;
        startedAt = d.startedAt;
      } while (after);
      setState("done");
      router.refresh();
    } catch (e) {
      setState("idle");
      toast.error(e instanceof Error && e.message ? e.message : "Sync stopped. Please try again.");
    }
  }

  const running = state === "running";
  const rows: [string, number][] = [
    ["Approved reports updated", totals.reports],
    ["Pending visits updated", totals.pending],
    ["Tests added to pending visits", totals.testsAdded],
    ["Tests removed from pending visits", totals.testsRemoved],
  ];

  return (
    <>
      <Button variant="outline" onClick={() => { setState("idle"); setOpen(true); }}>
        <RefreshCw className="size-4" /> Sync{changes > 0 ? ` (${changes})` : ""}
      </Button>
      <Modal
        open={open}
        onClose={() => { if (!running) setOpen(false); }}
        title="Sync reports and pending visits"
        size="sm"
        footer={
          state === "done" ? (
            <Button onClick={() => setOpen(false)}>Close</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={running}>Cancel</Button>
              <Button onClick={start} loading={running}>{running ? `Checking… ${totals.checked}` : "Sync now"}</Button>
            </>
          )
        }
      >
        {state === "done" ? (
          <div className="space-y-3">
            <dl className="divide-y divide-border rounded-lg border border-border text-sm">
              {rows.map(([label, n]) => (
                <div key={label} className="flex justify-between px-3 py-2"><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular">{n}</dd></div>
              ))}
            </dl>
            {totals.flagged.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
                <p className="flex gap-2 font-semibold"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> High/Low marks changed on {totals.flagged.length} approved report{totals.flagged.length === 1 ? "" : "s"}. Please check:</p>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                  {totals.flagged.map((f) => (
                    <li key={f.visitId}><Link href={`/visits/${f.visitId}`} className="font-medium underline">{f.code}</Link> {f.patient}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p>Updates existing records to match the current tests, profiles and packages.</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li><span className="font-medium text-foreground">Approved reports:</span> names, units, reference ranges and High/Low marks.</li>
              <li><span className="font-medium text-foreground">Pending visits:</span> also tests added to or removed from a profile or package.</li>
              <li><span className="font-medium text-foreground">Bills</span> do not change.</li>
            </ul>
            {syncedAt && <p className="text-xs text-muted-foreground">Last synced {new Date(syncedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kathmandu" })}</p>}
          </div>
        )}
      </Modal>
    </>
  );
}
