"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { saveMachine } from "@/lib/actions/inventory-actions";

type MachineForm = { id?: string; name: string; departmentId: string | null; serialNo: string | null; serviceContact: string | null; notes: string | null; isActive: boolean };
type Dept = { id: string; name: string };

export function MachineButton({ machine, departments }: { machine?: MachineForm; departments: Dept[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {machine ? (
        <Button size="icon-sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Edit ${machine.name}`} title="Edit"><Pencil className="size-3.5" /></Button>
      ) : (
        <Button onClick={() => setOpen(true)}><Plus className="size-4" /> New machine</Button>
      )}
      {open && <MachineModal machine={machine} departments={departments} onClose={() => setOpen(false)} />}
    </>
  );
}

function MachineModal({ machine, departments, onClose }: { machine?: MachineForm; departments: Dept[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<MachineForm>(machine ?? { name: "", departmentId: null, serialNo: "", serviceContact: "", notes: "", isActive: true });
  const set = <K extends keyof MachineForm>(k: K, v: MachineForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = () =>
    start(async () => {
      const r = await saveMachine(f);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Saved");
      onClose();
      router.refresh();
    });
  return (
    <Modal open onClose={onClose} title={machine ? "Edit machine" : "New machine"} footer={<><Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button><Button onClick={save} loading={pending}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Machine name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Mindray BS-240" autoFocus /></Field>
        <Field label="Department">
          <Select value={f.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)}>
            <option value="">Not set</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Serial no."><Input value={f.serialNo ?? ""} onChange={(e) => set("serialNo", e.target.value)} /></Field>
        <Field label="Service contact" className="sm:col-span-2"><Input value={f.serviceContact ?? ""} onChange={(e) => set("serviceContact", e.target.value)} placeholder="Engineer's name and phone" /></Field>
        <Field label="Remarks" className="sm:col-span-2"><Input value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></Field>
        {machine && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#075323]" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> In use</label>}
      </div>
    </Modal>
  );
}
