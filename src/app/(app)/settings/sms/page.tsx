import { eq, desc } from "drizzle-orm";
import { requirePermission, isProvider } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { db } from "@/db/client";
import { smsLogs } from "@/db/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusChip } from "@/components/ui/status-chip";
import { EmptyState } from "@/components/ui/feedback";
import { fmtDateTime } from "@/lib/datetime";
import { SMS_ENABLED } from "@/lib/messaging";
import { SmsTest } from "./sms-test";

export const metadata = { title: "SMS" };

export default async function SmsSettingsPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const provider = process.env.SMS_PROVIDER || "mock";
  const senderId = process.env.SMS_SENDER_ID || "Nidanyo";
  const configured = SMS_ENABLED;
  const logs = await db.select().from(smsLogs).where(eq(smsLogs.labId, me.labId)).orderBy(desc(smsLogs.createdAt)).limit(25);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">SMS <Badge tone={configured ? "success" : "neutral"}>{configured ? "On" : "Off"}</Badge></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {isProvider(me) && <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted-foreground">Provider:</span>
            <Badge tone={configured ? "success" : "warning"}>{provider}</Badge>
            <span className="text-muted-foreground">Sender ID:</span>
            <Badge tone="neutral">{senderId}</Badge>
          </div>}
          <p className="text-sm text-muted-foreground">{configured ? "Patients get an SMS when their report is ready and the bill is paid." : "SMS is off. Contact Infobytes Nepal to turn it on."}</p>
          {configured && <SmsTest />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Recent messages</CardTitle></CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <EmptyState title="No messages yet" description="Sent messages will appear here." />
          ) : (
            <TableWrap>
              <Table>
                <THead><TR><TH>When</TH><TH>To</TH><TH>Purpose</TH><TH>Status</TH></TR></THead>
                <TBody>
                  {logs.map((l) => (
                    <TR key={l.id}>
                      <TD className="text-muted-foreground">{fmtDateTime(l.createdAt)}</TD>
                      <TD className="tabular">{l.toPhone}</TD>
                      <TD className="capitalize text-muted-foreground">{l.purpose.replace("_", " ")}</TD>
                      <TD><StatusChip status={l.status} /></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
