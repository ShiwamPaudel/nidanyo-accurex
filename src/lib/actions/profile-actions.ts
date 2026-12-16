"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { ActionResult, fail, ok, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/session";

const nameSchema = z.string().trim().min(2, "Name is required").max(120);

/** Changes the signed-in user's own name. Past bills, results and approvals keep the name they were made under. */
export async function saveMyName(name: string): Promise<ActionResult> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has expired. Please sign in again.");
    const next = nameSchema.parse(name);
    if (next === user.name) return ok(undefined);
    await db.update(users).set({ name: next }).where(eq(users.id, user.id));
    await audit(user, "user.rename", { entity: "user", entityId: user.id, summary: `Changed own name from ${user.name} to ${next}` });
    revalidatePath("/", "layout");
    return ok(undefined, "Name saved");
  });
}
