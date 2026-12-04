/**
 * Westgard multirule QC evaluation for one control material.
 *
 * `history` holds the z-scores of the earlier runs (oldest first); `z` is the
 * new run. A 1-2s violation alone is a warning; every other rule rejects the
 * run, which holds that analyte's patient results until a control passes.
 */
export type QcStatus = "accepted" | "warning" | "rejected";

export const WESTGARD_RULES: { rule: string; action: "Warning" | "Reject"; meaning: string }[] = [
  { rule: "1-2s", action: "Warning", meaning: "One control beyond ±2 SD" },
  { rule: "1-3s", action: "Reject", meaning: "One control beyond ±3 SD" },
  { rule: "2-2s", action: "Reject", meaning: "Two in a row beyond 2 SD, same side" },
  { rule: "R-4s", action: "Reject", meaning: "Two in a row more than 4 SD apart" },
  { rule: "4-1s", action: "Reject", meaning: "Four in a row beyond 1 SD, same side" },
  { rule: "10x", action: "Reject", meaning: "Ten in a row on one side of the mean" },
];

export function evaluateWestgard(history: number[], z: number): { status: QcStatus; violations: string[] } {
  const seq = [...history, z];
  const last = (n: number) => seq.slice(-n);
  const v: string[] = [];

  if (Math.abs(z) > 3) v.push("1-3s");

  const prev = history.at(-1);
  if (prev != null) {
    if ((z > 2 && prev > 2) || (z < -2 && prev < -2)) v.push("2-2s");
    if (Math.abs(z - prev) > 4 && ((z > 2 && prev < -2) || (z < -2 && prev > 2))) v.push("R-4s");
  }
  if (seq.length >= 4) {
    const l4 = last(4);
    if (l4.every((x) => x > 1) || l4.every((x) => x < -1)) v.push("4-1s");
  }
  if (seq.length >= 10) {
    const l10 = last(10);
    if (l10.every((x) => x > 0) || l10.every((x) => x < 0)) v.push("10x");
  }

  if (v.length > 0) return { status: "rejected", violations: v };
  if (Math.abs(z) > 2) return { status: "warning", violations: ["1-2s"] };
  return { status: "accepted", violations: [] };
}

export const zScore = (value: number, mean: number, sd: number) => (sd > 0 ? (value - mean) / sd : 0);
