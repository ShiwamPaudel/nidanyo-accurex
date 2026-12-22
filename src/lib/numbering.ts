import "server-only";
import { db } from "@/db/client";
import { counters, labSettings } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { formatCode } from "@/lib/utils";
import { fiscalYearOf } from "@/lib/fiscal-year";

type Entity = "patient" | "visit" | "bill" | "sample" | "payment" | "client" | "manifest" | "sendout" | "invoice" | "histo" | "job" | "purchase" | "gnr" | "doctor_payout" | "supplier_payment";

const PREFIX_FALLBACK: Record<Entity, string> = {
  patient: "P",
  visit: "V",
  bill: "B",
  sample: "S",
  payment: "R",
  client: "CL",
  manifest: "MF",
  sendout: "SO",
  invoice: "INV",
  histo: "HP",
  job: "HC",
  purchase: "PUR",
  gnr: "GNR",
  doctor_payout: "DP",
  supplier_payment: "SP",
};

/** Digits per entity (reference-lab records use shorter numbers). */
const WIDTH: Partial<Record<Entity, number>> = { client: 4, manifest: 5, sendout: 5, invoice: 5, histo: 4, job: 5, purchase: 5, gnr: 5, doctor_payout: 5, supplier_payment: 5 };

/**
 * Atomically increment the per-lab counter for an entity and return the next
 * human-readable code (e.g. "V-000123"). Uses an UPSERT + UPDATE…RETURNING so
 * concurrent callers never collide.
 */
export async function nextCode(labId: string, entity: Entity): Promise<string> {
  // Resolve configured prefix (cheap; cached by libSQL).
  const settings = (await db.select().from(labSettings).where(eq(labSettings.labId, labId))).at(0);

  // Bills can restart every fiscal year: each year counts in its own row.
  const fy = entity === "bill" && settings?.billNumbering === "fiscal_year" ? fiscalYearOf() : null;
  const period = fy?.key ?? "all";

  // Ensure a row exists.
  await db
    .insert(counters)
    .values({ labId, entity, period, value: 0 })
    .onConflictDoNothing();

  const rows = await db
    .update(counters)
    .set({ value: sql`${counters.value} + 1` })
    .where(and(eq(counters.labId, labId), eq(counters.entity, entity), eq(counters.period, period)))
    .returning({ value: counters.value });

  const value = rows[0]?.value ?? 1;
  const prefix =
    entity === "patient"
      ? settings?.patientPrefix
      : entity === "visit"
        ? settings?.visitPrefix
        : entity === "bill"
          ? settings?.billPrefix
          : entity === "sample"
            ? settings?.samplePrefix
            : PREFIX_FALLBACK[entity];

  if (entity === "histo") {
    // Histopathology case numbers carry the year: HP-26-0412.
    const yy = String(new Date().getFullYear()).slice(-2);
    return formatCode(`HP-${yy}`, value, WIDTH.histo);
  }
  if (fy) return formatCode(`${prefix || PREFIX_FALLBACK.bill}-${fy.label}`, value, WIDTH[entity]);
  return formatCode(prefix || PREFIX_FALLBACK[entity], value, WIDTH[entity]);
}

/** What the next bill number will look like, without using one up. */
export async function previewNextBillCode(labId: string, mode: "continuous" | "fiscal_year"): Promise<string> {
  const settings = (await db.select().from(labSettings).where(eq(labSettings.labId, labId))).at(0);
  const prefix = settings?.billPrefix || PREFIX_FALLBACK.bill;
  const fy = mode === "fiscal_year" ? fiscalYearOf() : null;
  const row = (
    await db
      .select({ value: counters.value })
      .from(counters)
      .where(and(eq(counters.labId, labId), eq(counters.entity, "bill"), eq(counters.period, fy?.key ?? "all")))
  ).at(0);
  return formatCode(fy ? `${prefix}-${fy.label}` : prefix, (row?.value ?? 0) + 1);
}
