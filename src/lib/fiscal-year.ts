import { labYmd } from "@/lib/datetime";
import { adToBs } from "@/lib/nepali-date";

/**
 * Nepal's fiscal year runs from 1 Shrawan (BS month 4) to the end of Ashadh.
 * `start` is the BS year it begins in: 2082 for 2082/83.
 */
export function fiscalYearOf(at = new Date()): { start: number; label: string; key: string } {
  const { y, m, d } = labYmd(at);
  const bs = adToBs(new Date(y, m - 1, d));
  // Past the BS table (2090) fall back to mid-July, close to 1 Shrawan.
  const start = bs ? (bs.month >= 4 ? bs.year : bs.year - 1) : (m > 7 || (m === 7 && d >= 16) ? y + 57 : y + 56);
  const two = (n: number) => String(n % 100).padStart(2, "0");
  return { start, label: `${two(start)}/${two(start + 1)}`, key: `fy${start}` };
}
