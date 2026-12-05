import Link from "next/link";
import { MapPin, Clock, ChevronRight, TestTube, Truck, CalendarX2, PlusCircle } from "lucide-react";
import { requireUser } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { collectorJobs, listJobs, type JobListRow } from "@/lib/queries/home-collection";
import { fmtDate, fmtTime } from "@/lib/datetime";
import { ageLabel, cn } from "@/lib/utils";
import { JOB_STATUS } from "@/lib/job-status";
import { HandOverButton } from "./m-ui";

export const metadata = { title: "My collections" };

const TONE: Record<string, string> = {
  neutral: "bg-muted text-foreground",
  info: "bg-info-50 text-info",
  warning: "bg-amber-100 text-amber-800",
  brand: "bg-brand-50 text-brand-700",
  success: "bg-green-100 text-green-800",
  danger: "bg-danger-50 text-destructive",
};

export default async function CollectorHome({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = (["today", "upcoming", "done", "handover"].includes(sp.tab ?? "") ? sp.tab : "today") as "today" | "upcoming" | "done" | "handover";
  const isCollector = user.permissions.includes(PERMISSIONS.FIELD_COLLECT);
  const jobs = isCollector
    ? await collectorJobs(user.labId, user.id, tab === "handover" ? "today" : tab)
    : await listJobs(user.labId, { status: tab === "done" ? "delivered" : tab === "handover" ? "collected" : "all" });
  const toHandOver = jobs.filter((j) => j.job.status === "collected");
  const list = tab === "handover" ? toHandOver : tab === "today" ? jobs.filter((j) => j.job.status !== "delivered") : jobs;
  const delivered = tab === "today" ? jobs.filter((j) => j.job.status === "delivered").length : 0;

  return (
    <div className="space-y-3">
      {tab === "handover" ? (
        <div className="rounded-2xl bg-card p-4 shadow-card">
          <p className="flex items-center gap-2 text-base font-semibold"><Truck className="size-5 text-brand-700" /> Hand over at the lab</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {toHandOver.length === 0
              ? "Nothing to hand over. Completed collections appear here."
              : `${toHandOver.length} collection${toHandOver.length === 1 ? "" : "s"} · ${toHandOver.reduce((s, j) => s + j.tubesCollected, 0)} tubes. Tap when you give the box to Sample Receiving — they scan each tube in.`}
          </p>
          {isCollector && toHandOver.length > 0 && <HandOverButton jobs={toHandOver.length} />}
        </div>
      ) : (
        <div className="flex items-end justify-between px-1">
          <div>
            <p className="text-lg font-bold">{tab === "today" ? "Today" : tab === "upcoming" ? "Upcoming" : "Recently completed"}</p>
            <p className="text-xs text-muted-foreground">{fmtDate(new Date())}{tab === "today" && delivered ? ` · ${delivered} already at lab` : ""}</p>
          </div>
          {tab === "today" && toHandOver.length > 0 && (
            <Link href="/m?tab=handover" className="rounded-full bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">{toHandOver.length} to hand over</Link>
          )}
        </div>
      )}

      {list.length === 0 && tab !== "handover" && (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-12 text-center shadow-card">
          <CalendarX2 className="size-10 text-muted-foreground" />
          <p className="font-semibold">No collections {tab === "today" ? "for today" : tab === "upcoming" ? "booked ahead" : "yet"}</p>
          <p className="text-sm text-muted-foreground">New jobs from the front desk show up here automatically.</p>
        </div>
      )}

      {list.map((j) => (
        <JobCard key={j.job.id} j={j} showDate={tab !== "today"} />
      ))}
    </div>
  );
}

function JobCard({ j, showDate }: { j: JobListRow; showDate: boolean }) {
  const st = JOB_STATUS[j.job.status];
  const late = ["assigned", "en_route"].includes(j.job.status) && j.job.scheduledAt.getTime() < Date.now() - 30 * 60 * 1000;
  return (
    <Link href={`/m/jobs/${j.job.id}`} className="block rounded-2xl bg-card p-4 shadow-card active:scale-[0.99]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn("flex items-center gap-1.5 text-sm font-semibold tabular", late ? "text-destructive" : "text-brand-700")}>
            <Clock className="size-4" /> {showDate ? `${fmtDate(j.job.scheduledAt)} · ` : ""}{fmtTime(j.job.scheduledAt)}{late ? " · late" : ""}
          </p>
          <p className="mt-1 truncate text-base font-semibold">{j.patientName}</p>
          <p className="text-xs capitalize text-muted-foreground">{j.gender} · {ageLabel(j.ageValue, j.ageUnit)} · {j.visitCode}{j.priority === "urgent" ? " · URGENT" : ""}</p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", TONE[st?.tone ?? "neutral"])}>{st?.label ?? j.job.status}</span>
      </div>
      <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" /><span className="line-clamp-2">{j.job.address ?? "No address — call the patient"}{j.job.landmark ? ` · ${j.job.landmark}` : ""}</span></p>
      <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-sm">
        <span className="flex items-center gap-1.5"><TestTube className="size-4 text-muted-foreground" /> {j.tubesCollected}/{j.tubesTotal} tubes</span>
        <span className="flex items-center gap-2">
          {j.pendingAddons > 0 && <span className="flex items-center gap-1 text-xs font-medium text-amber-700"><PlusCircle className="size-3.5" /> add-on pending</span>}
          <ChevronRight className="size-4 text-muted-foreground" />
        </span>
      </div>
    </Link>
  );
}
