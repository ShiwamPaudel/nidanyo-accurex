import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { roles, users } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/session";

/** The most this user's role may take off a bill, in % of its full price. Null = no limit (admins always). */
export async function discountLimitOf(user: Pick<SessionUser, "id" | "roleKey">): Promise<number | null> {
  if (user.roleKey === "super_admin" || user.roleKey === "lab_admin") return null;
  const row = (await db.select({ max: roles.maxDiscountPercent }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, user.id))).at(0);
  return row?.max ?? null;
}

/** Null when within the limit, otherwise the message to show. `off` is everything taken off `full`. */
export function discountOverLimit(limit: number | null, off: number, full: number): string | null {
  if (limit == null || full <= 0 || off <= 0) return null;
  const pct = (off / full) * 100;
  if (pct <= limit + 1e-9) return null;
  const most = Math.floor(full * limit) / 100;
  return `Your role can give at most ${limit}% off (${most.toFixed(2)} on this bill). Ask an admin for more.`;
}
