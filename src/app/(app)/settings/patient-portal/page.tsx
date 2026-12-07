import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLab } from "@/lib/queries/lab";
import { publicBaseUrl } from "@/lib/report-engine";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalKey } from "./portal-key";

export const metadata = { title: "Patient Portal" };

export default async function PatientPortalPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [{ settings }, base] = await Promise.all([getLab(me.labId), publicBaseUrl()]);
  const hint = settings?.portalKeyHint ?? null;

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Patient portal connection <Badge tone={hint ? "success" : "neutral"}>{hint ? "On" : "Off"}</Badge>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            For a separate website or app where patients sign in and see their past reports. That site connects here with a secret key. Until you
            create one, nothing is open.
          </p>
        </CardHeader>
        <CardContent>
          <PortalKey hint={hint} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>For the portal&rsquo;s developer</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Call these from the portal&rsquo;s server, with the header <code className="rounded bg-muted px-1">Authorization: Bearer &lt;key&gt;</code>.
            Full description: <code className="rounded bg-muted px-1">docs/patient-portal-api.md</code>.
          </p>
          <dl className="space-y-3">
            <div>
              <dt className="break-all font-mono text-xs">POST {base}/api/portal/v1/login</dt>
              <dd className="text-muted-foreground">Patient ID and phone number in, a one-hour patient token out.</dd>
            </div>
            <div>
              <dt className="break-all font-mono text-xs">GET {base}/api/portal/v1/reports</dt>
              <dd className="text-muted-foreground">
                With that token in the header <code className="rounded bg-muted px-1">X-Patient-Token</code>: the patient&rsquo;s reports and their links.
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
