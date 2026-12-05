/** Labels and tones for home-collection job states (client-safe). */
export const JOB_STATUS: Record<string, { label: string; tone: "neutral" | "info" | "warning" | "brand" | "success" | "danger" }> = {
  assigned: { label: "Assigned", tone: "neutral" },
  en_route: { label: "On the way", tone: "info" },
  arrived: { label: "At patient", tone: "warning" },
  collected: { label: "Collected", tone: "brand" },
  delivered: { label: "At lab", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
};
