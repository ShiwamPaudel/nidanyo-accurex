import { requireUser } from "@/lib/auth/guard";
import { vapidPublicKey } from "@/lib/push";
import { ProfileView } from "@/components/profile/profile-view";

export const metadata = { title: "Profile" };

export default async function CollectorProfilePage() {
  const user = await requireUser();
  return <ProfileView user={{ name: user.name, email: user.email, roleName: user.roleName }} vapidKey={vapidPublicKey()} showLocation />;
}
