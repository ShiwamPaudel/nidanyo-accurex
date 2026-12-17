import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabLists } from "@/lib/queries/lab-lists";
import { NameListCard } from "../name-lists";
import { PanelsCard } from "./panels";

export const metadata = { title: "Microbiology" };

export default async function MicrobiologyPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const entries = await getLabLists(me.labId, ["antibiotic", "organism", "panel"]);
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <NameListCard kind="antibiotic" entries={entries} />
        <NameListCard kind="organism" entries={entries} />
      </div>
      <PanelsCard entries={entries} />
    </div>
  );
}
