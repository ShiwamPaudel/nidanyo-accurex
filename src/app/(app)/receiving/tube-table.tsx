import Link from "next/link";
import { Check, RotateCcw } from "lucide-react";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { fmtTime } from "@/lib/datetime";
import type { ReceivingSample } from "@/lib/queries/receiving";
import { ReceiveRowActions } from "./receiving-ui";

const sexAge = (g: string | null, a: number | null) => `${g ? g[0].toUpperCase() : ""}${a != null ? ` ${a}` : ""}`;

/** Tubes with patient, tube colour, tests, condition and receive actions. */
export function TubeTable({ rows, canAct, closed, focusId }: { rows: ReceivingSample[]; canAct: boolean; closed?: boolean; focusId?: string }) {
  return (
    <TableWrap>
      <Table>
        <THead>
          <TR>
            <TH>Sample ID</TH>
            <TH>Patient</TH>
            <TH>Tube</TH>
            <TH>Tests</TH>
            <TH>Condition</TH>
            <TH>Status</TH>
            {canAct && <TH className="text-right">Actions</TH>}
          </TR>
        </THead>
        <TBody>
          {rows.map((s) => {
            const rejected = s.status === "recollection" || s.status === "rejected";
            const received = !!s.receivedAt;
            return (
              <TR key={s.id} className={focusId === s.id ? "bg-brand-50" : ""}>
                <TD className="font-mono font-semibold">
                  {s.code}
                  <Link href={`/visits/${s.visitId}`} className="ml-2 font-sans text-xs font-normal text-info hover:underline">{s.visitCode}</Link>
                  {s.priority === "urgent" && <Badge tone="danger" className="ml-1">STAT</Badge>}
                </TD>
                <TD>{s.patientName} <span className="text-muted-foreground">· {sexAge(s.gender, s.ageValue)}</span></TD>
                <TD>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block size-2.5 rounded-full border border-black/10" style={{ background: s.colorHex ?? "#9ca3af" }} />
                    {s.sampleTypeName}
                  </span>
                </TD>
                <TD className="max-w-[260px] text-sm">{s.tests ?? "—"}</TD>
                <TD>{rejected ? <span className="font-semibold text-destructive">{s.receiveCondition ?? s.rejectionReason}</span> : received ? s.receiveCondition ?? "Good" : "—"}</TD>
                <TD>
                  {rejected ? (
                    <Badge tone="danger"><RotateCcw className="size-3" /> Recollect</Badge>
                  ) : received ? (
                    <Badge tone="brand"><Check className="size-3" /> Received {fmtTime(s.receivedAt)}</Badge>
                  ) : closed ? (
                    <Badge tone="warning">Not in box</Badge>
                  ) : (
                    <Badge tone="neutral">Awaiting scan</Badge>
                  )}
                </TD>
                {canAct && <TD><ReceiveRowActions sampleId={s.id} code={s.code} received={received || closed === true} /></TD>}
              </TR>
            );
          })}
        </TBody>
      </Table>
    </TableWrap>
  );
}
