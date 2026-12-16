import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });
import { drizzle } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import * as schema from "../src/db/schema";

/**
 * Creates (or resets the password of) the software provider's login.
 *
 *   npm run db:super-admin
 *
 * Reads SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD. Only this login sees
 * Interfacing, the patient portal key and message-provider details, and it is
 * hidden from the lab's Settings → Users. Run it after the version that hides
 * it is live.
 */
async function main() {
  const email = (process.env.SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? "";
  if (!email || password.length < 12) throw new Error("Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (12 characters or more).");

  const client = createClient({ url: process.env.DATABASE_URL || "file:local.db", authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
  const db = drizzle(client, { schema });
  const { users, roles, labs } = schema;
  const [lab] = await db.select({ id: labs.id, name: labs.name }).from(labs).limit(1);
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, "super_admin")).limit(1);
  if (!lab || !role) throw new Error("Run db:bootstrap first.");

  const passwordHash = await bcrypt.hash(password, 10);
  const [existing] = await db.select({ id: users.id, roleKey: users.roleKey }).from(users).where(eq(users.email, email)).limit(1);
  if (existing && existing.roleKey !== "super_admin") throw new Error("That email already belongs to a lab user.");
  if (existing) await db.update(users).set({ passwordHash, isActive: true }).where(eq(users.id, existing.id));
  else await db.insert(users).values({ labId: lab.id, name: "System Support", email, passwordHash, roleId: role.id, roleKey: "super_admin" });
  console.log(`${existing ? "Password reset for" : "Created"} ${email} at ${lab.name}.`);
  client.close();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
