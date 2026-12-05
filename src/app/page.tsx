import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { homeRouteFor } from "@/lib/auth/home-route";

export default async function Home() {
  const user = await getCurrentUser();
  redirect(user ? homeRouteFor(user) : "/login");
}
