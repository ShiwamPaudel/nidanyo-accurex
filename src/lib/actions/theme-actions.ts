"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { THEMES } from "@/components/theme/theme";
import { ActionResult, fail, ok, run } from "@/lib/action";
import { getCurrentUser } from "@/lib/auth/session";

/** Saves the signed-in user's own light / dark choice. Nobody else is affected. */
export async function saveTheme(theme: string): Promise<ActionResult> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has expired. Please sign in again.");
    await db.update(users).set({ theme: z.enum(THEMES).parse(theme) }).where(eq(users.id, user.id));
    return ok(undefined);
  });
}
