import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { benchDepartments, getWorklist } from "@/lib/queries/worklists";
import { SimplePrintPage } from "@/components/print/simple-print";
import { fmtDateTime } from "@/lib/datetime";

export const metadata = { title: "Worklist" };

export default async function WorklistPrintPage({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.WORKLIST_VIEW)) redirect("/no-access");
  const sp = await searchParams;
  const depts = await benchDepartments(user.labId);
  const dept = depts.find((d) => d.id === sp.dept) ?? depts[0];
  const rows = dept ? (await getWorklist(user.labId, dept.id)).filter((r) => r.status === "queued" || r.status === "on_analyzer" || r.status === "draft") : [];
  return (
    <SimplePrintPage labId={user.labId} title={`${dept?.name ?? ""} Worklist`} subtitle={`Printed ${fmtDateTime(new Date())} · ${rows.length} tubes`}>
      <table className="w-full border-collapse">
        <thead><tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]"><th className="py-1">Pos</th><th className="py-1">Sample</th><th className="py-1">Patient</th><th className="py-1">Tests</th><th className="py-1">Priority</th><th className="py-1 w-[35%]">Results / remarks</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.sample.sampleId} className="border-b border-[#E5E8E6] align-top">
              <td className="py-1.5">{String(r.pos).padStart(2, "0")}</td>
              <td className="py-1.5 font-mono">{r.sample.sampleCode}</td>
              <td className="py-1.5">{r.sample.patientName} · {r.sample.gender?.[0]?.toUpperCase()} {r.sample.ageValue ?? ""}</td>
              <td className="py-1.5">{r.tests.join(", ")}</td>
              <td className="py-1.5">{r.sample.priority === "urgent" ? "STAT" : "Routine"}</td>
              <td className="py-1.5"></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-8 text-[11px] text-[#647067]">Run by: ____________________ &nbsp; Checked by: ____________________</p>
    </SimplePrintPage>
  );
}
