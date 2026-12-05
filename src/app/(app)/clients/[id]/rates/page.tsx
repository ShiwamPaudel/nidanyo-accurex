import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { clientRateSheet } from "@/lib/queries/rates";
import { clientOptions, getClient } from "@/lib/queries/clients";
import { getDepartments } from "@/lib/queries/catalog";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { buttonVariants } from "@/components/ui/button";
import { RatesEditor } from "./rates-editor";

export const metadata = { title: "Client rate card" };

export default async function ClientRatesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission(PERMISSIONS.CLIENT_VIEW);
  const canManage = hasPermission(user, PERMISSIONS.CLIENT_MANAGE);
  const { id } = await params;
  const [sheet, client, others, depts, { settings }] = await Promise.all([
    clientRateSheet(user.labId, id),
    getClient(user.labId, id),
    clientOptions(user.labId),
    getDepartments(user.labId),
    getLab(user.labId),
  ]);
  if (!sheet || !client) notFound();

  return (
    <>
      <PageHeader
        title={`Rate card · ${sheet.card.name}`}
        description="What this client pays. Every item gets the flat discount on the catalogue rate; set an agreed rate on any test, profile or package to override it."
        actions={
          <>
            <Link href={`/clients/${id}`} className={buttonVariants({ variant: "outline" })}><ArrowLeft className="size-4" /> Client</Link>
            <a href={`/print/rate-card/${id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><Printer className="size-4" /> Print rate card</a>
          </>
        }
      />
      <RatesEditor
        clientId={id}
        canManage={canManage}
        currency={settings?.currency ?? "NPR"}
        initialDiscount={sheet.card.discountPercent}
        priceListName={client.client.priceListName ?? ""}
        rows={sheet.rows}
        departments={depts.map((d) => ({ id: d.id, name: d.name }))}
        otherClients={others.filter((o) => o.id !== id).map((o) => ({ id: o.id, name: o.name }))}
      />
    </>
  );
}
