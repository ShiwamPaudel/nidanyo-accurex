"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { TickList } from "@/components/ui/tick-list";
import { removeListName, savePanel } from "@/lib/actions/lab-list-actions";
import { useSubmit, type ListEntry } from "../name-lists";

export function PanelsCard({ entries }: { entries: ListEntry[] }) {
  const [open, setOpen] = useState<{ panel?: ListEntry } | null>(null);
  const antibiotics = entries.filter((e) => e.kind === "antibiotic");
  const panels = entries.filter((e) => e.kind === "panel");
  const nameById = new Map(antibiotics.map((a) => [a.id, a.name]));
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Panels</h2>
            <p className="text-sm text-muted-foreground">Antibiotics usually tested together</p>
          </div>
          <Button size="sm" onClick={() => setOpen({})} disabled={antibiotics.length === 0}><Plus className="size-4" /> Add panel</Button>
        </div>
        {panels.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{antibiotics.length ? "No panels yet" : "Add antibiotics first"}</p>
        ) : (
          <ul className="divide-y divide-border">
            {panels.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen({ panel: p })} className="w-full rounded-lg px-2 py-2.5 text-left hover:bg-muted">
                  <span className="block text-sm font-medium">{p.name}</span>
                  <span className="block text-sm text-muted-foreground">{p.itemIds.flatMap((id) => nameById.get(id) ?? []).join(", ") || "No antibiotics"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open && <PanelForm panel={open.panel} antibiotics={antibiotics} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function PanelForm({ panel, antibiotics, onClose }: { panel?: ListEntry; antibiotics: ListEntry[]; onClose: () => void }) {
  const { pending, submit } = useSubmit(onClose);
  const [name, setName] = useState(panel?.name ?? "");
  const [itemIds, setItemIds] = useState(() => (panel?.itemIds ?? []).filter((id) => antibiotics.some((a) => a.id === id)));
  return (
    <Modal
      open
      onClose={onClose}
      title={panel ? "Edit panel" : "Add panel"}
      footer={
        <>
          {panel && <Button variant="ghost" className="mr-auto text-destructive" disabled={pending} onClick={() => submit(() => removeListName(panel.id))}>Remove</Button>}
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => submit(() => savePanel({ id: panel?.id, name, itemIds }))}>Save panel</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Panel name" required><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Urine culture" /></Field>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Antibiotics ({itemIds.length})</p>
          <TickList options={antibiotics} value={itemIds} onChange={setItemIds} />
        </div>
      </div>
    </Modal>
  );
}
