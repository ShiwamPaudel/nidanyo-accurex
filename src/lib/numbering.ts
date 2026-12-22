import "server-only";
import { db } from "@/db/client";
import { counters, labSettings } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { formatCode } from "@/lib/utils";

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
  // Ensure a row exists.
  await db
    .insert(counters)
    .values({ labId, entity, period: "all", value: 0 })
    .onConflictDoNothing();

  const rows = await db
    .update(counters)
    .set({ value: sql`${counters.value} + 1` })
    .where(and(eq(counters.labId, labId), eq(counters.entity, entity), eq(counters.period, "all")))
    .returning({ value: counters.value });

  const value = rows[0]?.value ?? 1;

  // Resolve configured prefix (cheap; cached by libSQL).
  const settings = (await db.select().from(labSettings).where(eq(labSettings.labId, labId))).at(0);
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
  return formatCode(prefix || PREFIX_FALLBACK[entity], value, WIDTH[entity]);
}
