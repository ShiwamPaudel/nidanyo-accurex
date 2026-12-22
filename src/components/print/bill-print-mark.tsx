"use client";

import { useEffect, useRef, useState } from "react";
import { markBillPrinted } from "@/lib/actions/billing-actions";

/**
 * "Copy of original" on every print after the first. The count goes up after
 * the print dialog closes (Print button or Ctrl+P), so the sheet that prints
 * always shows what the count was when it was opened.
 */
export function BillPrintMark({ billId, initialCount }: { billId: string; initialCount: number }) {
  const [count, setCount] = useState(initialCount);
  const busy = useRef(false);
  useEffect(() => {
    const after = () => {
      if (busy.current) return;
      busy.current = true;
      markBillPrinted(billId)
        .then((r) => { if (r.ok && r.data) setCount(r.data.count); })
        .finally(() => { busy.current = false; });
    };
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, [billId]);
  if (count <= 0) return null;
  return <p className="mt-1 text-center text-[11px] font-semibold uppercase tracking-wide text-[#647067]">Copy of original{count > 1 ? ` (${count})` : ""}</p>;
}
