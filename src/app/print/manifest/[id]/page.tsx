import { notFound, redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getManifest } from "@/lib/queries/receiving";
import { SimplePrintPage } from "@/components/print/simple-print";
import { fmtDateTime } from "@/lib/datetime";

export const metadata = { title: "Manifest receipt" };

export default async function ManifestPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!hasPermission(user, PERMISSIONS.SAMPLE_RECEIVE)) redirect("/no-access");
  const { id } = await params;
  const data = await getManifest(user.labId, id);
  if (!data) notFound();
  const { manifest: m, client, items, stats } = data;
  return (
    <SimplePrintPage labId={user.labId} title="Sample Receipt" subtitle={`${m.code} · ${client?.name ?? ""}`}>
      <div className="grid grid-cols-2 gap-2 border-y border-[#0E1B14]/12 py-2 text-[12.5px]">
        <p><span className="text-[#647067]">Courier: </span>{m.courierName ?? "—"}</p>
        <p className="text-right"><span className="text-[#647067]">Packed: </span>{fmtDateTime(m.packedAt)}</p>
        <p><span className="text-[#647067]">Box temperature: </span>{m.temperatureC != null ? `${m.temperatureC} °C` : "—"}</p>
        <p className="text-right"><span className="text-[#647067]">Received: </span>{fmtDateTime(m.receivedAt)} {m.receivedByName ? `by ${m.receivedByName}` : ""}</p>
      </div>
      <table className="mt-3 w-full border-collapse">
        <thead><tr className="border-b border-[#0E1B14]/15 text-left text-[#647067]"><th className="py-1">Sample</th><th className="py-1">Patient</th><th className="py-1">Tube</th><th className="py-1">Tests</th><th className="py-1">Condition</th></tr></thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id} className="border-b border-[#F0F2F0]">
              <td className="py-0.5 font-mono">{s.code}</td><td className="py-0.5">{s.patientName}</td><td className="py-0.5">{s.sampleTypeName}</td>
              <td className="py-0.5">{s.tests}</td><td className="py-0.5">{s.receivedAt ? s.receiveCondition ?? "Good" : "Not received"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[12.5px]">Expected {stats.expected} · Received {stats.received} · Rejected {stats.rejected} · Missing {stats.missing}</p>
      {m.notes && <p className="mt-2 whitespace-pre-line text-[12px]">{m.notes}</p>}
      <div className="mt-10 grid grid-cols-2 gap-10 text-[12px]"><p className="border-t border-[#0E1B14]/30 pt-1">Handed over by (courier)</p><p className="border-t border-[#0E1B14]/30 pt-1">Received by (lab)</p></div>
    </SimplePrintPage>
  );
}
