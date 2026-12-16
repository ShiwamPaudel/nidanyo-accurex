import { Layers, Gift } from "lucide-react";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listGroupsAdmin } from "@/lib/queries/catalog-admin";
import { getSyncState } from "@/lib/catalog-sync";
import { SyncButton } from "@/components/catalog/sync-button";
import { getDepartments, getOrderableCatalog } from "@/lib/queries/catalog";
import { getLab } from "@/lib/queries/lab";
import { PageHeader } from "@/components/ui/page";
import { SearchBar } from "@/components/ui/search-bar";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { money } from "@/lib/utils";
import { NewGroupButton, EditGroupButton, ToggleGroupButton } from "./group-manager";

export const metadata = { title: "Test Groups" };

export default async function TestGroupsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.CATALOG_VIEW);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const kind = sp.kind === "package" || sp.kind === "profile" ? sp.kind : "all";
  const canManage = hasPermission(user, PERMISSIONS.CATALOG_MANAGE);
  const canSync = canManage && hasPermission(user, PERMISSIONS.APPROVAL_ACT);
  const [allRows, departments, catalog, { settings }, sync] = await Promise.all([
    listGroupsAdmin(user.labId, q),
    getDepartments(user.labId),
    getOrderableCatalog(user.labId, { includeEmpty: true }),
    getLab(user.labId),
    canSync ? getSyncState(user.labId) : null,
  ]);
  const deptOpts = departments.map((d) => ({ id: d.id, name: d.name }));
  const testOpts = catalog.tests.map((t) => ({ id: t.id, name: t.name, price: t.price, shortCode: t.shortCode }));
  const profileOpts = catalog.groups.filter((g) => g.kind === "profile").map((g) => ({ id: g.id, name: g.name, price: g.price, testCount: g.testIds.length }));
  const priceById = new Map(catalog.groups.map((g) => [g.id, g.price]));
  const rows = allRows.filter((g) => kind === "all" || g.kind === kind);
  const currency = settings?.currency ?? "NPR";

  return (
    <>
      <PageHeader title="Profiles & Packages" actions={canManage && <>{sync && <SyncButton changes={sync.changes} syncedAt={sync.syncedAt} />}<NewGroupButton departments={deptOpts} tests={testOpts} profiles={profileOpts} /></>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SearchBar placeholder="Search profile or package…" />
        <FilterTabs param="kind" options={[{ value: "all", label: "All" }, { value: "profile", label: "Profiles" }, { value: "package", label: "Packages" }]} />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Layers} title="No profiles" description={q ? "Try a different search." : "Create your first test profile."} />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Code</TH>
                <TH>Tests</TH>
                <TH>Pricing</TH>
                <TH className="text-right">Price</TH>
                <TH>Status</TH>
                {canManage && <TH className="text-right">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {rows.map((g) => (
                <TR key={g.id}>
                  <TD className="font-medium">{g.kind === "package" && <Gift className="mr-1.5 inline size-3.5 text-brand-700" />}{g.name}{g.kind === "package" && <Badge tone="brand" className="ml-2">Package</Badge>}</TD>
                  <TD>{g.shortCode ? <Badge tone="neutral">{g.shortCode}</Badge> : "—"}</TD>
                  <TD>{g.memberCount + g.profileCount === 0 ? <Badge tone="warning">No tests yet</Badge> : <Badge tone="info">{g.kind === "package" ? `${g.profileCount} profiles + ${g.memberCount} tests` : `${g.memberCount} tests`}</Badge>}</TD>
                  <TD className="capitalize text-muted-foreground">{g.pricingMode === "sum" ? "Sum of tests" : "Fixed"}</TD>
                  <TD className="whitespace-nowrap text-right tabular">{currency} {money(priceById.get(g.id) ?? g.groupPrice)}</TD>
                  <TD>{g.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}</TD>
                  {canManage && (
                    <TD>
                      <div className="flex items-center justify-end gap-1">
                        <ToggleGroupButton groupId={g.id} active={g.isActive} />
                        <EditGroupButton groupId={g.id} departments={deptOpts} tests={testOpts} profiles={profileOpts} />
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
