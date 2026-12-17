import { Beaker } from "lucide-react";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { listTestsAdmin, TESTS_PER_PAGE } from "@/lib/queries/catalog-admin";
import { getSyncState } from "@/lib/catalog-sync";
import { getDepartments, getSampleTypes } from "@/lib/queries/catalog";
import { getLab } from "@/lib/queries/lab";
import { getUnitsAndMethods } from "@/lib/queries/lab-lists";
import { PageHeader } from "@/components/ui/page";
import { SearchBar } from "@/components/ui/search-bar";
import { UrlSelect } from "@/components/ui/url-select";
import { Pagination } from "@/components/ui/pagination";
import { SyncButton } from "@/components/catalog/sync-button";
import { TableWrap, Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { money } from "@/lib/utils";
import { NewTestButton, EditTestButton, ToggleTestButton } from "./test-manager";

export const metadata = { title: "Tests" };

export default async function TestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission(PERMISSIONS.CATALOG_VIEW);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const dept = typeof sp.dept === "string" ? sp.dept : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const canManage = hasPermission(user, PERMISSIONS.CATALOG_MANAGE);
  const canSync = canManage && hasPermission(user, PERMISSIONS.APPROVAL_ACT);
  const [{ rows, total }, departments, sampleTypes, { settings }, sync, lists] = await Promise.all([
    listTestsAdmin(user.labId, { q, departmentId: dept, page }),
    getDepartments(user.labId),
    getSampleTypes(user.labId),
    getLab(user.labId),
    canSync ? getSyncState(user.labId) : null,
    getUnitsAndMethods(user.labId),
  ]);
  const deptOpts = departments.map((d) => ({ id: d.id, name: d.name }));
  const sampleOpts = sampleTypes.map((s) => ({ id: s.id, name: s.name }));
  const currency = settings?.currency ?? "NPR";

  return (
    <>
      <PageHeader title="Tests" actions={canManage && <>{sync && <SyncButton changes={sync.changes} syncedAt={sync.syncedAt} />}<NewTestButton departments={deptOpts} sampleTypes={sampleOpts} lists={lists} /></>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SearchBar placeholder="Search test name or code…" />
        <UrlSelect param="dept" label="Department" options={[{ value: "all", label: "All departments" }, ...deptOpts.map((d) => ({ value: d.id, label: d.name }))]} />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Beaker} title="No tests" description={q || dept ? "Try a different search." : "Add your first test to start billing."} />
      ) : (
        <>
        <TableWrap>
          <Table>
            <THead>
              <TR>
                <TH>Test</TH>
                <TH>Code</TH>
                <TH>Department</TH>
                <TH>Sample</TH>
                <TH>Type</TH>
                <TH className="text-right">Price</TH>
                <TH>Status</TH>
                {canManage && <TH className="text-right">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {rows.map((t) => (
                <TR key={t.id}>
                  <TD className="font-medium">{t.name}</TD>
                  <TD>{t.shortCode ? <Badge tone="neutral">{t.shortCode}</Badge> : "—"}</TD>
                  <TD className="text-muted-foreground">{t.deptName ?? "—"}</TD>
                  <TD className="text-muted-foreground">{t.sampleName ?? "—"}</TD>
                  <TD>{t.paramCount > 0 ? <Badge tone="info">{t.paramCount} params</Badge> : <span className="text-xs capitalize text-muted-foreground">{t.resultType}</span>}</TD>
                  <TD className="whitespace-nowrap text-right tabular">{currency} {money(t.price)}</TD>
                  <TD>{t.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}</TD>
                  {canManage && (
                    <TD>
                      <div className="flex items-center justify-end gap-1">
                        <ToggleTestButton testId={t.id} active={t.isActive} />
                        <EditTestButton testId={t.id} departments={deptOpts} sampleTypes={sampleOpts} lists={lists} />
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
        <Pagination page={page} pageSize={TESTS_PER_PAGE} total={total} searchParams={sp} basePath="/tests" />
        </>
      )}
    </>
  );
}
