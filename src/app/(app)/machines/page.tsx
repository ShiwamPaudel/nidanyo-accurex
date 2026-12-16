import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { Cpu } from "lucide-react";
import { requireUser, hasAny, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { departments } from "@/db/schema";
import { listMachines } from "@/lib/queries/inventory";
import { PageHeader } from "@/components/ui/page";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { MachineButton } from "./machine-ui";

export const metadata = { title: "Machines" };

export default async function MachinesPage() {
  const user = await requireUser();
  if (!hasAny(user, [PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.ANALYZER_MANAGE])) redirect("/no-access");
  const canManage = hasPermission(user, PERMISSIONS.INVENTORY_MANAGE);
  const seesStock = hasPermission(user, PERMISSIONS.INVENTORY_VIEW);
  const [rows, depts] = await Promise.all([
    listMachines(user.labId),
    db
      .select({ id: departments.id, name: departments.name })
      .from(departments)
      .where(and(eq(departments.labId, user.labId), eq(departments.isActive, true), eq(departments.billingOnly, false)))
      .orderBy(asc(departments.displayOrder)),
  ]);
  return (
    <>
      <PageHeader title="Machines" actions={canManage && <MachineButton departments={depts} />} />
      {rows.length === 0 ? (
        <EmptyState icon={Cpu} title="No machines yet" description={canManage ? "Add the lab's machines to record their reagents and consumables." : undefined} />
      ) : (
        <TableWrap>
          <Table>
            <THead><TR><TH>Machine</TH><TH>Department</TH><TH>Serial no.</TH><TH>Service contact</TH><TH>Stock items</TH><TH>Status</TH>{canManage && <TH />}</TR></THead>
            <TBody>
              {rows.map((m) => (
                <TR key={m.id} className={m.isActive ? undefined : "opacity-60"}>
                  <TD><span className="font-medium">{m.name}</span>{m.notes && <span className="block text-xs text-muted-foreground">{m.notes}</span>}</TD>
                  <TD>{m.departmentName ?? "—"}</TD>
                  <TD>{m.serialNo ?? "—"}</TD>
                  <TD>{m.serviceContact ?? "—"}</TD>
                  <TD className="tabular">{seesStock ? <Link href={`/inventory?machine=${m.id}`} className="font-medium text-brand-700 hover:underline">{m.itemCount} item{m.itemCount === 1 ? "" : "s"}</Link> : m.itemCount}</TD>
                  <TD>
                    {!m.isActive ? <Badge>Not in use</Badge> : m.connection === "connected" ? <Badge tone="success" dot>Connected</Badge> : m.connection ? <Badge tone="warning" dot>Not connected</Badge> : <Badge tone="success">In use</Badge>}
                  </TD>
                  {canManage && <TD className="text-right"><MachineButton departments={depts} machine={{ id: m.id, name: m.name, departmentId: m.departmentId, serialNo: m.serialNo, serviceContact: m.serviceContact, notes: m.notes, isActive: m.isActive }} /></TD>}
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
