import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { PageHeader } from "@/components/ui/page";
import { AccountsTabs } from "./accounts-tabs";

export default async function AccountsLayout({ children }: { children: React.ReactNode }) {
  await requirePermission(PERMISSIONS.ACCOUNTS_VIEW);
  return (
    <>
      <PageHeader title="Accounts" className="mb-3" />
      <AccountsTabs />
      {children}
    </>
  );
}
