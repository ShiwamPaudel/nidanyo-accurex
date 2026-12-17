import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabLists, getUnitAndMethodUse } from "@/lib/queries/lab-lists";
import { NameListCard } from "../name-lists";

export const metadata = { title: "Units & Methods" };

export default async function UnitsMethodsPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [entries, use] = await Promise.all([getLabLists(me.labId, ["unit", "method"]), getUnitAndMethodUse(me.labId)]);
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <NameListCard kind="unit" entries={entries} use={use.unit} />
      <NameListCard kind="method" entries={entries} use={use.method} />
    </div>
  );
}
