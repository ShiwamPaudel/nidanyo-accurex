import type { ItemCategory, ShortReason } from "@/db/schema";

/** Words and small sums shared by the inventory screens, prints and actions. */

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  reagent: "Reagent",
  kit: "Kit",
  consumable: "Consumable",
  media: "Culture media",
  control: "Control",
  calibrator: "Calibrator",
  other: "Other",
};

export const REASON_LABEL: Record<ShortReason, string> = {
  not_received: "Not received",
  damaged: "Damaged",
  wrong_item: "Wrong item",
  expired: "Expired / near expiry",
};

export const NOTICE_STATUS: Record<"open" | "delivered" | "credited" | "cancelled", { label: string; tone: "warning" | "success" | "neutral" }> = {
  open: { label: "Pending", tone: "warning" },
  delivered: { label: "Delivered", tone: "success" },
  credited: { label: "Credit note", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const MOVEMENT_LABEL = { receive: "Received", issue: "Issued", usage: "Used", adjust: "Adjusted", expire: "Discarded" } as const;

/** Where goods without a machine are used. */
export const GENERAL_USE = "General use";

/** Stock is kept to four decimals, so part-used packs never leave 0.30000000000000004. */
export const roundQty = (n: number) => Math.round(n * 10000) / 10000;
export const fmtQty = (n: number) => String(Math.round(n * 100) / 100);
export const roundMoney = (n: number) => Math.round(n * 100) / 100;

/** Billed goods still missing on a purchase line. */
export const missingQty = (l: { billedQty: number; receivedQty: number; laterQty: number }) => Math.max(0, roundQty(l.billedQty - l.receivedQty - l.laterQty));
