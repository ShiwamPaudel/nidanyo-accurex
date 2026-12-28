import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getLabLists, getResultUse } from "@/lib/queries/lab-lists";
import { NameListCard } from "../name-lists";

export const metadata = { title: "Result Master" };

export default async function ResultMasterPage() {
  const me = await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [entries, use] = await Promise.all([getLabLists(me.labId, ["result"]), getResultUse(me.labId)]);
  return <NameListCard kind="result" entries={entries} use={use} />;
}
