"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/db/client";
import { tests, testParameters, testGroups, testGroupItems } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { addTestNames } from "@/lib/lab-lists";
import { keptBold, keptDefault } from "@/lib/result-choices";
import { testSchema, groupSchema, type TestInput, type GroupInput } from "@/lib/validators/catalog";

function fieldErrors(issues: { path: (string | number)[]; message: string }[]) {
  const fe: Record<string, string> = {};
  for (const i of issues) fe[String(i.path[0] ?? "form")] = i.message;
  return fe;
}

export async function saveTest(input: TestInput & { id?: string }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_MANAGE);
    const parsed = testSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.", fieldErrors(parsed.error.issues));
    const d = parsed.data;
    const isMulti = d.parameters.length > 0;
    const choices = (isMulti ? d.parameters : [d]).flatMap((x) => (x.resultType === "select" ? (x.selectOptions ?? []) : []));
    await addTestNames(user.labId, [d.unit, ...d.parameters.map((p) => p.unit)], [d.method], choices);

    if (input.id) {
      const existing = (await db.select().from(tests).where(and(eq(tests.id, input.id), eq(tests.labId, user.labId)))).at(0);
      if (!existing) return fail("Test not found.");
      await db
        .update(tests)
        .set({
          name: d.name,
          shortCode: d.shortCode,
          departmentId: d.departmentId || null,
          sampleTypeId: d.sampleTypeId || null,
          price: d.price,
          method: d.method || null,
          unit: d.unit || null,
          description: d.description || null,
          resultType: isMulti ? "multi" : d.resultType,
          selectOptions: !isMulti && d.resultType === "select" ? d.selectOptions : null,
          defaultValue: isMulti ? null : keptDefault(d),
          boldOptions: isMulti ? null : keptBold(d),
          refLow: d.refLow ?? null,
          refHigh: d.refHigh ?? null,
          refRangeText: d.refRangeText || null,
          criticalLow: d.criticalLow ?? null,
          criticalHigh: d.criticalHigh ?? null,
          refOverrides: isMulti ? null : d.refOverrides,
          refShowTable: !isMulti && !!d.refOverrides && d.refShowTable,
          tatHours: d.tatHours ?? null,
          updatedBy: user.id,
        })
        .where(eq(tests.id, input.id));
      await saveParams(input.id, d.parameters);
      await audit(user, "test.update", { entity: "test", entityId: input.id, summary: `Updated test ${d.name}` });
      revalidatePath("/tests");
      return ok({ id: input.id }, "Test updated");
    }

    const [row] = await db
      .insert(tests)
      .values({
        labId: user.labId,
        name: d.name,
        shortCode: d.shortCode,
        departmentId: d.departmentId || null,
        sampleTypeId: d.sampleTypeId || null,
        price: d.price,
        method: d.method || null,
        unit: d.unit || null,
        description: d.description || null,
        resultType: isMulti ? "multi" : d.resultType,
        selectOptions: !isMulti && d.resultType === "select" ? d.selectOptions : null,
        defaultValue: isMulti ? null : keptDefault(d),
        boldOptions: isMulti ? null : keptBold(d),
        refLow: d.refLow ?? null,
        refHigh: d.refHigh ?? null,
        refRangeText: d.refRangeText || null,
        criticalLow: d.criticalLow ?? null,
        criticalHigh: d.criticalHigh ?? null,
        refOverrides: isMulti ? null : d.refOverrides,
        refShowTable: !isMulti && !!d.refOverrides && d.refShowTable,
        tatHours: d.tatHours ?? null,
        createdBy: user.id,
      })
      .returning({ id: tests.id });
    await saveParams(row.id, d.parameters);
    await audit(user, "test.create", { entity: "test", entityId: row.id, summary: `Created test ${d.name}` });
    revalidatePath("/tests");
    return ok({ id: row.id }, "Test created");
  });
}

/**
 * Make the test's parameters match the form. A parameter that is still there
 * keeps its id: saved results and analyzer channels point at it, so deleting
 * and re-adding it would blank every result not yet approved.
 */
async function saveParams(testId: string, params: TestInput["parameters"]) {
  const existing = await db.select({ id: testParameters.id }).from(testParameters).where(eq(testParameters.testId, testId));
  // Only ids belonging to this test count; each can be claimed once.
  const unclaimed = new Set(existing.map((p) => p.id));
  const writes: BatchItem<"sqlite">[] = params.map((p, i) => {
    const values = {
      name: p.name,
      unit: p.unit || null,
      resultType: p.resultType,
      selectOptions: p.resultType === "select" ? p.selectOptions : null,
      defaultValue: keptDefault(p),
      boldOptions: keptBold(p),
      refLow: p.refLow ?? null,
      refHigh: p.refHigh ?? null,
      refRangeText: p.refRangeText || null,
      criticalLow: p.criticalLow ?? null,
      criticalHigh: p.criticalHigh ?? null,
      refOverrides: p.refOverrides,
      refShowTable: !!p.refOverrides && p.refShowTable,
      displayOrder: i,
    };
    return p.id && unclaimed.delete(p.id)
      ? db.update(testParameters).set(values).where(eq(testParameters.id, p.id))
      : db.insert(testParameters).values({ testId, ...values });
  });
  if (unclaimed.size) writes.push(db.delete(testParameters).where(inArray(testParameters.id, [...unclaimed])));
  const [first, ...rest] = writes;
  if (first) await db.batch([first, ...rest]);
}

export async function setTestActive(id: string, active: boolean): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_MANAGE);
    await db.update(tests).set({ isActive: active }).where(and(eq(tests.id, id), eq(tests.labId, user.labId)));
    await audit(user, "test.toggle", { entity: "test", entityId: id, summary: active ? "Activated test" : "Deactivated test" });
    revalidatePath("/tests");
    return ok(undefined, active ? "Test activated" : "Test deactivated");
  });
}

export async function saveGroup(input: GroupInput & { id?: string }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_MANAGE);
    const parsed = groupSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.", fieldErrors(parsed.error.issues));
    const d = parsed.data;
    // A package holds profiles (never other packages); a profile holds tests only.
    let childIds: string[] | null = null;
    if (d.kind === "package" && d.childGroupIds.length) {
      const kids = await db.select({ id: testGroups.id, kind: testGroups.kind }).from(testGroups).where(and(eq(testGroups.labId, user.labId), inArray(testGroups.id, d.childGroupIds)));
      const ok = new Set(kids.filter((k) => k.kind === "profile" && k.id !== input.id).map((k) => k.id));
      childIds = d.childGroupIds.filter((id) => ok.has(id));
    }

    let groupId = input.id;
    if (groupId) {
      const existing = (await db.select().from(testGroups).where(and(eq(testGroups.id, groupId), eq(testGroups.labId, user.labId)))).at(0);
      if (!existing) return fail("Group not found.");
      await db.update(testGroups).set({ name: d.name, shortCode: d.shortCode || null, departmentId: d.departmentId || null, pricingMode: d.pricingMode, groupPrice: d.groupPrice, description: d.description || null, kind: d.kind, childGroupIds: childIds, updatedBy: user.id }).where(eq(testGroups.id, groupId));
      await db.delete(testGroupItems).where(eq(testGroupItems.groupId, groupId));
    } else {
      const [row] = await db.insert(testGroups).values({ labId: user.labId, name: d.name, shortCode: d.shortCode || null, departmentId: d.departmentId || null, pricingMode: d.pricingMode, groupPrice: d.groupPrice, description: d.description || null, kind: d.kind, childGroupIds: childIds, createdBy: user.id }).returning({ id: testGroups.id });
      groupId = row.id;
    }
    for (let i = 0; i < d.testIds.length; i++) {
      await db.insert(testGroupItems).values({ groupId, testId: d.testIds[i], displayOrder: i });
    }
    await audit(user, input.id ? "group.update" : "group.create", { entity: "test_group", entityId: groupId, summary: `${input.id ? "Updated" : "Created"} group ${d.name}` });
    revalidatePath("/test-groups");
    const noun = d.kind === "package" ? "Package" : "Profile";
    return ok({ id: groupId }, input.id ? `${noun} updated` : `${noun} created`);
  });
}

export async function setGroupActive(id: string, active: boolean): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_MANAGE);
    await db.update(testGroups).set({ isActive: active }).where(and(eq(testGroups.id, id), eq(testGroups.labId, user.labId)));
    revalidatePath("/test-groups");
    return ok(undefined, active ? "Profile activated" : "Profile deactivated");
  });
}

/** Load a test (with parameters) for the edit form. */
export async function loadTestForEdit(id: string): Promise<ActionResult<TestInput & { id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_VIEW);
    const test = (await db.select().from(tests).where(and(eq(tests.id, id), eq(tests.labId, user.labId)))).at(0);
    if (!test) return fail("Test not found.");
    const params = await db.select().from(testParameters).where(eq(testParameters.testId, id));
    return ok({
      id: test.id,
      name: test.name,
      shortCode: test.shortCode,
      departmentId: test.departmentId,
      sampleTypeId: test.sampleTypeId,
      price: test.price,
      method: test.method,
      unit: test.unit,
      description: test.description,
      resultType: test.resultType,
      selectOptions: test.selectOptions,
      defaultValue: test.defaultValue,
      boldOptions: test.boldOptions,
      refLow: test.refLow,
      refHigh: test.refHigh,
      refRangeText: test.refRangeText,
      criticalLow: test.criticalLow,
      criticalHigh: test.criticalHigh,
      refOverrides: test.refOverrides,
      refShowTable: test.refShowTable,
      tatHours: test.tatHours,
      parameters: params
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((p) => ({ id: p.id, name: p.name, unit: p.unit, resultType: p.resultType, selectOptions: p.selectOptions, defaultValue: p.defaultValue, boldOptions: p.boldOptions, refLow: p.refLow, refHigh: p.refHigh, refRangeText: p.refRangeText, criticalLow: p.criticalLow, criticalHigh: p.criticalHigh, refOverrides: p.refOverrides, refShowTable: p.refShowTable })),
    } as TestInput & { id: string });
  });
}

/** Load a group (with member test ids) for the edit form. */
export async function loadGroupForEdit(id: string): Promise<ActionResult<GroupInput & { id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.CATALOG_VIEW);
    const group = (await db.select().from(testGroups).where(and(eq(testGroups.id, id), eq(testGroups.labId, user.labId)))).at(0);
    if (!group) return fail("Profile not found.");
    // Ordered — testIds carries the group's print order, and saveGroup rewrites
    // displayOrder from this array's order. Loading unordered would scramble a
    // group's order every time someone opened and saved it.
    const items = await db
      .select()
      .from(testGroupItems)
      .where(eq(testGroupItems.groupId, id))
      .orderBy(asc(testGroupItems.displayOrder));
    return ok({
      id: group.id,
      name: group.name,
      shortCode: group.shortCode,
      departmentId: group.departmentId,
      pricingMode: group.pricingMode,
      groupPrice: group.groupPrice,
      description: group.description,
      kind: group.kind,
      childGroupIds: group.childGroupIds ?? [],
      testIds: items.map((i) => i.testId),
    } as GroupInput & { id: string });
  });
}
