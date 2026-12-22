import { fmtDate } from "@/lib/datetime";
import { flagSymbol, type ResultFlag } from "@/lib/result-flags";
import type { PreviousResult } from "@/lib/queries/previous-results";

/** "120 H · 3 Mangsir 2083" for showing next to a new result. */
export function previousLabel(p: PreviousResult | undefined | null): string | null {
  if (!p) return null;
  const sym = p.flag ? flagSymbol(p.flag as ResultFlag) : "";
  return `${p.value}${sym ? ` ${sym}` : ""}${p.at ? ` · ${fmtDate(p.at)}` : ""}`;
}
