import { Badge } from "@/components/ui/badge";

export function PurchaseStatus({ status, notice }: { status: "complete" | "short" | "cancelled"; notice: { code: string; status: string } | null }) {
  if (status === "cancelled") return <Badge>Cancelled</Badge>;
  if (status === "short") return notice?.status === "open" ? <Badge tone="warning">{notice.code} issued</Badge> : <Badge tone="danger">Goods missing</Badge>;
  if (notice?.status === "credited") return <Badge tone="success">Credit note received</Badge>;
  return <Badge tone="success">Complete</Badge>;
}
