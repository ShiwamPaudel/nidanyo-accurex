"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { newId } from "@/db/schema/_shared";
import { cashClosings } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { round2 } from "@/lib/billing-engine";
import { getOpenShift } from "@/lib/queries/day-close";

const schema = z.object({
  counted: z.coerce.number({ message: "Enter the cash you have" }).min(0, "Enter the cash you have").max(100_000_000, "Enter the cash you have"),
  handedTo: z.string().trim().max(80).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

/**
 * Close the day for the person signed in: what they took in and paid out since
 * their last closing, the cash they counted, and who they handed it to. It is
 * a record only; the cash book is not changed.
 */
export async function closeMyDay(input: z.input<typeof schema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.PAYMENT_RECEIVE);
    const p = schema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
    const d = p.data;
    const shift = await getOpenShift(user.labId, user.id);
    if (shift.rows.length === 0) return fail("You have not taken in or paid out any money since your last closing.");
    const counted = round2(d.counted);
    const difference = round2(counted - shift.expected);
    if (difference !== 0 && (!d.note || d.note.length < 3)) return fail("The cash is different from the system. Write why.");
    const id = newId();
    await db.insert(cashClosings).values({
      id,
      labId: user.labId,
      userId: user.id,
      userName: user.name,
      fromAt: shift.fromAt,
      toAt: shift.toAt,
      cashIn: shift.cashIn,
      cashOut: shift.cashOut,
      expected: shift.expected,
      counted,
      difference,
      bankIn: shift.bankIn,
      handedTo: d.handedTo || null,
      note: d.note || null,
    });
    await audit(user, "cash.day_close", { entity: "cash_closing", entityId: id, summary: `Day closed: expected ${shift.expected}, counted ${counted}${difference ? `, difference ${difference}` : ""}` });
    revalidatePath("/day-close");
    revalidatePath("/accounts/closings");
    return ok({ id }, difference === 0 ? "Day closed. The cash matches." : `Day closed. Cash is ${difference > 0 ? "more" : "less"} by ${Math.abs(difference).toLocaleString("en-IN")}.`);
  });
}
