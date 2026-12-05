"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Tag } from "lucide-react";
import { Button } from "@/components/ui/button";

type Sel = { visitId?: string; sampleIds?: string[] };

const query = (s: Sel) => (s.sampleIds?.length ? `samples=${s.sampleIds.join(",")}` : `visit=${s.visitId}`);

/**
 * Print tube labels the way the lab is set up:
 *  - bridge mode: fetch raw ZPL/TSPL and post it to the Nidanyo Bridge on this
 *    PC (http://127.0.0.1:9750), which sends it straight to the label printer;
 *  - browser mode (or if the bridge is unreachable): open the label print page.
 */
export async function printLabels(sel: Sel, mode: "browser" | "bridge") {
  if (mode === "bridge") {
    try {
      const res = await fetch(`/api/labels?${query(sel)}`, { cache: "no-store" });
      const job = await res.json();
      if (!res.ok) throw new Error(job.error ?? "Could not build labels");
      const r = await fetch(`${job.bridgeUrl.replace(/\/$/, "")}/print`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ printer: job.printer, language: job.language, data: job.data }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || out.ok === false) throw new Error(out.error ?? `Bridge answered ${r.status}`);
      toast.success(`${job.count} label${job.count === 1 ? "" : "s"} sent to ${out.printer ?? job.printer}`);
      return;
    } catch (e) {
      toast.error(`Label printer not reachable (${e instanceof Error ? e.message : "bridge offline"}). Opening the print page instead.`);
    }
  }
  window.open(`/print/labels?${query(sel)}&auto=1`, "_blank", "noopener");
}

/** Prints the visit's labels once on arrival (after "Create visit & bill" when auto-print is on). */
export function AutoPrintLabels({ visitId, mode }: { visitId: string; mode: "browser" | "bridge" }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done) return;
    setDone(true);
    printLabels({ visitId }, mode);
    const u = new URL(window.location.href);
    u.searchParams.delete("labels");
    window.history.replaceState(null, "", u.toString());
  }, [done, visitId, mode]);
  return null;
}

export function PrintLabelsButton({ visitId, sampleIds, mode, label = "Labels", variant = "outline", size, iconOnly }: Sel & { mode: "browser" | "bridge"; label?: string; variant?: "outline" | "ghost" | "subtle"; size?: "sm" | "icon-sm"; iconOnly?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      size={iconOnly ? "icon-sm" : size}
      loading={busy}
      aria-label="Print barcode labels"
      title={mode === "bridge" ? "Print on the label printer" : "Print barcode labels"}
      onClick={async () => {
        setBusy(true);
        await printLabels({ visitId, sampleIds }, mode);
        setBusy(false);
      }}
    >
      <Tag className="size-4" />
      {!iconOnly && label}
    </Button>
  );
}
