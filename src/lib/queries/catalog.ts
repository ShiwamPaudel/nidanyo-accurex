import "server-only";
import { db } from "@/db/client";
import { tests, departments, sampleTypes, paymentModes, testParameters } from "@/db/schema";
import { loadCatalogCtx, catalogGroupPrice, groupMembers } from "@/lib/catalog-expand";
import { and, asc, eq } from "drizzle-orm";

/**
 * Orderable items for the billing selector: active tests, profiles and
 * packages. Group prices are the catalogue (walk-in) price, and `testIds` is
 * every test the group orders (a package's profiles included). A profile with
 * no tests yet has nothing to order, so it is left out unless asked for.
 */
export async function getOrderableCatalog(labId: string, opts: { includeEmpty?: boolean } = {}) {
  const ctx = await loadCatalogCtx(labId);
  const testRows = [...ctx.testById.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => ({ id: t.id, name: t.name, shortCode: t.shortCode, price: t.price, departmentId: t.departmentId, sampleTypeId: t.sampleTypeId }));
  const groups = [...ctx.groupById.values()]
    .filter((g) => g.isActive)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      price: catalogGroupPrice(ctx, g),
      pricingMode: g.pricingMode,
      departmentId: g.departmentId,
      testIds: groupMembers(ctx, g).map((m) => m.testId),
      childGroupIds: g.childGroupIds ?? [],
    }))
    .filter((g) => opts.includeEmpty || g.testIds.length > 0);
  return { tests: testRows, groups };
}

export async function getPaymentModes(labId: string) {
  return db
    .select()
    .from(paymentModes)
    .where(and(eq(paymentModes.labId, labId), eq(paymentModes.isActive, true)))
    .orderBy(asc(paymentModes.displayOrder));
}

export async function getDepartments(labId: string) {
  return db.select().from(departments).where(eq(departments.labId, labId)).orderBy(asc(departments.displayOrder));
}

export async function getSampleTypes(labId: string) {
  return db.select().from(sampleTypes).where(eq(sampleTypes.labId, labId)).orderBy(asc(sampleTypes.name));
}

export async function getTestWithParameters(labId: string, testId: string) {
  const test = (await db.select().from(tests).where(and(eq(tests.id, testId), eq(tests.labId, labId)))).at(0);
  if (!test) return null;
  const params = await db
    .select()
    .from(testParameters)
    .where(eq(testParameters.testId, testId))
    .orderBy(asc(testParameters.displayOrder));
  return { test, params };
}
