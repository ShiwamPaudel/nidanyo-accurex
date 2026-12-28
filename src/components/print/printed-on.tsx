"use client";

import { useEffect } from "react";
import { fmtReportDateTime, type CalendarSystem } from "@/lib/datetime";

/**
 * "Report printed on", at the end of a report. The time is set again at the
 * moment of printing, so a page left open does not print the time it was opened.
 */
export function PrintedOn({ cal }: { cal?: CalendarSystem }) {
  useEffect(() => {
    // By attribute, not ref: the paged print view works on copies of this line.
    const stamp = () => {
      document.querySelectorAll("[data-printed-on]").forEach((el) => {
        if (el.firstChild) el.firstChild.nodeValue = fmtReportDateTime(new Date(), cal);
      });
    };
    stamp();
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, [cal]);
  return (
    <p className="mt-1 break-inside-avoid text-center text-[10.5px] text-[#475467]">
      Report printed on:{" "}
      <span data-printed-on suppressHydrationWarning className="font-semibold text-[#0E1B14]">{fmtReportDateTime(new Date(), cal)}</span>
    </p>
  );
}
