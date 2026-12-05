import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { publicServerUrl } from "@/lib/interface/server-url";
import { PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Bridge setup" };

const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100">{children}</pre>;

export default async function BridgeSetupPage() {
  await requirePermission(PERMISSIONS.ANALYZER_MANAGE);
  const server = await publicServerUrl();
  return (
    <>
      <Link href="/analyzers" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Analyzers & Interface</Link>
      <PageHeader title="Set up Nidanyo Bridge" description="One bridge PC per site runs every analyzer link and the label printers. The program is in the bridge/ folder of the Nidanyo source." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>1 · Install on the lab PC</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Install <b>Node.js 18 LTS</b> or newer, then copy the <code>bridge</code> folder to <code>C:\nidanyo-bridge</code>. Serial (COM port) analyzers also need:</p>
            <Code>{`cd C:\nidanyo-bridge\nnpm install serialport`}</Code>
            <p>Register the bridge on the previous page, then create <code>config.json</code>:</p>
            <Code>{JSON.stringify({ server, key: "nbk_…shown once…", printers: { labels: { type: "windows", share: "\\localhost\ZebraLabels" } } }, null, 2)}</Code>
            <p>Run it once to check — the bridge turns <b>online</b> within 30 seconds:</p>
            <Code>{"node src\index.js"}</Code>
            <p>Then install it as a Windows service with NSSM so it starts with the PC:</p>
            <Code>{`nssm install NidanyoBridge "C:\Program Files\nodejs\node.exe" "C:\nidanyo-bridge\src\index.js"\nnssm set NidanyoBridge AppDirectory C:\nidanyo-bridge\nnssm start NidanyoBridge`}</Code>
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>2 · Connect each analyzer</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p><b>Serial:</b> null-modem cable to a COM port (USB-RS232 adapters are fine). Set the same baud rate on both sides — usually 9600, 8-N-1.</p>
              <p><b>Network:</b> give the analyzer a fixed IP. If the analyzer is the TCP <i>server</i>, choose “bridge connects to analyzer” and enter its IP and port; if it dials out, choose “analyzer connects to bridge” and point it at the bridge PC&apos;s IP and the port.</p>
              <p><b>On the analyzer&apos;s LIS screen:</b> enable the host / LIS connection, choose ASTM or HL7 to match, turn on <i>host query</i> (bi-directional) and use the barcode as sample ID.</p>
              <p><b>In Nidanyo:</b> map channels (Auto-map, then check codes), test with <i>Host query</i> and a simulated result, then run a real tube and a control.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>3 · Label printer</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>USB printer: install the Windows driver, share it (Printer properties → Sharing) and use <code>\localhost\ShareName</code>. Network printer: <code>{`{ "type": "tcp", "host": "192.168.1.60", "port": 9100 }`}</code>.</p>
              <p>Then in <Link className="text-brand-700 underline" href="/settings/labels">Settings → Labels</Link> choose <i>Direct (Nidanyo Bridge)</i>, the language (ZPL for Zebra; TSPL for TSC / Xprinter / Gprinter) and press <i>Test bridge</i>.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Commissioning without an instrument</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Code>{`node tools\selftest.js\nnode tools\simulate-analyzer.js --listen 5100\n  > scan S-000123`}</Code>
              <p>Set the analyzer in Nidanyo to “bridge connects to analyzer”, IP <code>127.0.0.1</code>, port <code>5100</code>. Add <code>--hl7</code> to simulate an HL7 instrument. Turn on <code>{`{"trace": true}`}</code> in the analyzer&apos;s driver options to log every byte while commissioning a new model.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
