"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { splitResultNames } from "@/lib/result-choices";
import type { ActionResult } from "@/lib/action";
import { addListNames, loadCommonList, removeListName, renameListName } from "@/lib/actions/lab-list-actions";

type Kind = "unit" | "method" | "antibiotic" | "organism" | "result";
export interface ListEntry {
  id: string;
  kind: Kind | "panel";
  name: string;
  itemIds: string[];
}

const TEXT: Record<Kind, { title: string; example: string; editHint: string }> = {
  unit: { title: "Units", example: "mg/dL\nU/L\n%", editHint: "Tests using it change too. An existing name merges the two." },
  method: { title: "Methods", example: "ECLIA\nSpectrophotometry", editHint: "Tests using it change too. An existing name merges the two." },
  antibiotic: { title: "Antibiotics", example: "Amikacin (AK)\nAmpicillin (AMP)\nCiprofloxacin (CIP)", editHint: "Results already entered keep the old name." },
  result: { title: "Results", example: "Reactive\nNon Reactive\nPale Yellow", editHint: "Tests using it change too. Results already entered keep the old name." },
  organism: { title: "Organisms", example: "Escherichia coli\nKlebsiella pneumoniae", editHint: "Results already entered keep the old name." },
};

/** Run an action, say how it went, and refresh the list. */
export function useSubmit(onDone?: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const submit = (action: () => Promise<ActionResult>) =>
    start(async () => {
      const res = await action();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? "Saved");
      onDone?.();
      router.refresh();
    });
  return { pending, submit };
}

/** One list of names, with add, rename and remove. `use` shows how many tests use each. */
export function NameListCard({ kind, entries, use }: { kind: Kind; entries: ListEntry[]; use?: Record<string, number> }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ListEntry | null>(null);
  const { pending, submit } = useSubmit();
  const rows = entries.filter((e) => e.kind === kind);
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{TEXT[kind].title}{rows.length > 0 && <span className="ml-1.5 font-normal text-muted-foreground">{rows.length}</span>}</h2>
          <Button size="sm" onClick={() => setAdding(true)}><Plus className="size-4" /> Add</Button>
        </div>
        {rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {kind === "antibiotic" || kind === "organism" || kind === "result" ? (
              <>
                <p>{kind === "result" ? "Nothing added yet" : "Result entry offers a common list until you add your own."}</p>
                <Button size="sm" variant="outline" className="mt-3" loading={pending} onClick={() => submit(() => loadCommonList(kind))}>Start with the common list</Button>
              </>
            ) : (
              <p>Nothing added yet</p>
            )}
          </div>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rows.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setEditing(e)} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-left text-sm hover:border-brand-600/50 hover:bg-muted">
                  {e.name}
                  {use && <span className="ml-1.5 text-xs text-muted-foreground" title="Tests using it">{use[e.name] ?? 0}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {adding && <AddForm kind={kind} onClose={() => setAdding(false)} />}
      {editing && <EditForm kind={kind} entry={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function AddForm({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const { pending, submit } = useSubmit(onClose);
  const [text, setText] = useState("");
  const names = kind === "result" ? splitResultNames(text) : text.split("\n").map((n) => n.trim()).filter(Boolean);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Add ${TEXT[kind].title.toLowerCase()}`}
      footer={<><Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button><Button loading={pending} disabled={names.length === 0} onClick={() => submit(() => addListNames(kind, names))}>Add</Button></>}
    >
      <Field label="Names" hint={kind === "result" ? "One on each line, or separated by commas" : "One on each line, written as they should print"}>
        <Textarea autoFocus rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={TEXT[kind].example} />
      </Field>
    </Modal>
  );
}

function EditForm({ kind, entry, onClose }: { kind: Kind; entry: ListEntry; onClose: () => void }) {
  const { pending, submit } = useSubmit(onClose);
  const [name, setName] = useState(entry.name);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Edit ${kind}`}
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-destructive" disabled={pending} onClick={() => submit(() => removeListName(entry.id))}>Remove</Button>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => submit(() => renameListName(entry.id, name))}>Save</Button>
        </>
      }
    >
      <Field label="Name" hint={TEXT[kind].editHint}><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
    </Modal>
  );
}
