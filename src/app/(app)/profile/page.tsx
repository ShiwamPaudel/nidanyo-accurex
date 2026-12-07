import { requireUser, hasPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { vapidPublicKey } from "@/lib/push";
import { PageHeader } from "@/components/ui/page";
import { ProfileView } from "@/components/profile/profile-view";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Profile" description="Your account, and what this device is allowed to do." />
      <ProfileView
        user={{ name: user.name, email: user.email, roleName: user.roleName }}
        vapidKey={vapidPublicKey()}
        showLocation={hasPermission(user, PERMISSIONS.FIELD_COLLECT)}
      />
    </div>
  );
}
