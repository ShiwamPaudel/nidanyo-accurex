"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { labLists, testParameters, tests } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { sameName, type LabListKind, type NameListKind } from "@/lib/lab-lists";
import { splitResultNames } from "@/lib/result-choices";
import { COMMON_LISTS, COMMON_RESULTS } from "@/lib/special-results";

const nameSchema = z.string().trim().min(1, "Type a name.").max(120, "That name is too long.");
const namesSchema = z.array(nameSchema).min(1, "Type at least one name.").max(200, "Add at most 200 at a time.");
const nameKind = z.enum(["unit", "method", "antibiotic", "organism", "result"]);

const namesOf = (labId: string, kind: LabListKind) =>
  db.select({ id: labLists.id, name: labLists.name }).from(labLists).where(and(eq(labLists.labId, labId), eq(labLists.kind, kind)));
const ownRow = async (labId: string, id: string) => (await db.select().from(labLists).where(and(eq(labLists.id, id), eq(labLists.labId, labId)))).at(0);

function refresh() {
  revalidatePath("/settings/units-methods");
  revalidatePath("/settings/microbiology");
  revalidatePath("/settings/result-master");
  revalidatePath("/tests");
}

/** Tests of this lab whose unit or method (or a parameter's unit) is `name`. */
async function testsUsing(labId: string, kind: "unit" | "method", name: string) {
  const own = await db.select({ id: tests.id }).from(tests).where(and(eq(tests.labId, labId), eq(kind === "unit" ? tests.unit : tests.method, name)));
  const params =
    kind === "unit"
      ? await db.select({ id: testParameters.id, testId: testParameters.testId }).from(testParameters).innerJoin(tests, eq(testParameters.testId, tests.id)).where(and(eq(tests.labId, labId), eq(testParameters.unit, name)))
      : [];
  return { own: own.map((t) => t.id), params: params.map((p) => p.id), count: new Set([...own.map((t) => t.id), ...params.map((p) => p.testId)]).size };
}

/** Tests and parameters of this lab that offer `name` as a dropdown result. */
async function choicesUsing(labId: string, name: string) {
  const [own, params] = await Promise.all([
    db.select({ id: tests.id, options: tests.selectOptions, defaultValue: tests.defaultValue, bold: tests.boldOptions }).from(tests).where(and(eq(tests.labId, labId), isNotNull(tests.selectOptions))),
    db.select({ id: testParameters.id, testId: testParameters.testId, options: testParameters.selectOptions, defaultValue: testParameters.defaultValue, bold: testParameters.boldOptions }).from(testParameters).innerJoin(tests, eq(testParameters.testId, tests.id)).where(and(eq(tests.labId, labId), isNotNull(testParameters.selectOptions))),
  ]);
  const has = (r: { options: string[] | null }) => !!r.options?.includes(name);
  const usedOwn = own.filter(has);
  const usedParams = params.filter(has);
  return { own: usedOwn, params: usedParams, count: new Set([...usedOwn.map((t) => t.id), ...usedParams.map((p) => p.testId)]).size };
}

/** Add several names at once; ones already there are skipped. */
export async function addListNames(kind: NameListKind, names: string[]): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    const k = nameKind.parse(kind);
    const parsed = namesSchema.safeParse(k === "result" ? names.flatMap(splitResultNames) : names);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const existing = await namesOf(user.labId, k);
    const fresh = parsed.data.filter((n, i, all) => !existing.some((e) => sameName(e.name, n)) && all.findIndex((x) => sameName(x, n)) === i);
    if (fresh.length === 0) return fail("Already in the list.");
    await db.insert(labLists).values(fresh.map((n) => ({ labId: user.labId, kind: k, name: n })));
    await audit(user, "list.add", { entity: "lab_list", summary: `Added ${k}s: ${fresh.join(", ")}` });
    refresh();
    return ok(undefined, `${fresh.length} added`);
  });
}

/** Start from the common list instead of typing it. Antibiotics bring their panels. */
export async function loadCommonList(kind: "antibiotic" | "organism" | "result"): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    if ((await namesOf(user.labId, kind)).length) return fail("The list already has names in it.");
    const k = z.enum(["antibiotic", "organism", "result"]).parse(kind);
    const names = { antibiotic: COMMON_LISTS.antibiotics, organism: COMMON_LISTS.organisms, result: COMMON_RESULTS }[k];
    const rows = await db
      .insert(labLists)
      .values(names.map((n) => ({ labId: user.labId, kind: k, name: n })))
      .returning({ id: labLists.id, name: labLists.name });
    if (kind === "antibiotic") {
      const idByName = new Map(rows.map((r) => [r.name, r.id]));
      const taken = await namesOf(user.labId, "panel");
      const panels = COMMON_LISTS.panels.filter((p) => !taken.some((t) => sameName(t.name, p.name)));
      if (panels.length) {
        await db.insert(labLists).values(panels.map((p) => ({ labId: user.labId, kind: "panel" as const, name: p.name, itemIds: p.items.flatMap((n) => idByName.get(n) ?? []) })));
      }
    }
    await audit(user, "list.load_common", { entity: "lab_list", summary: `Loaded the common ${kind} list` });
    refresh();
    return ok(undefined, "List added");
  });
}

/**
 * Rename one entry. Tests using a unit, method or result follow the new name, and
 * renaming it to one already listed merges the two ("mg/dl" into "mg/dL").
 * Reports already made change only through Sync, like any edit to a test.
 */
export async function renameListName(id: string, newName: string): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    const parsed = nameSchema.safeParse(newName);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const row = await ownRow(user.labId, id);
    if (!row || row.kind === "panel") return fail("Not found.");
    if (row.name === parsed.data) return ok(undefined, "Saved");
    const others = (await namesOf(user.labId, row.kind)).filter((e) => e.id !== id);
    const clash = others.find((e) => e.name === parsed.data) ?? others.find((e) => sameName(e.name, parsed.data) && !sameName(e.name, row.name));

    if (row.kind === "result") {
      if (splitResultNames(parsed.data).length !== 1) return fail("One result only. Use Add for several.");
      const name = clash?.name ?? parsed.data;
      const used = await choicesUsing(user.labId, row.name);
      const swap = (options: string[]) => [...new Set(options.map((o) => (o === row.name ? name : o)))];
      const renamed = (t: (typeof used.own)[number]) => ({
        selectOptions: swap(t.options ?? []),
        defaultValue: t.defaultValue === row.name ? name : t.defaultValue,
        boldOptions: t.bold && swap(t.bold),
      });
      await db.batch([
        clash ? db.delete(labLists).where(eq(labLists.id, id)) : db.update(labLists).set({ name }).where(eq(labLists.id, id)),
        ...used.own.map((t) => db.update(tests).set(renamed(t)).where(eq(tests.id, t.id))),
        ...used.params.map((p) => db.update(testParameters).set(renamed(p)).where(eq(testParameters.id, p.id))),
      ]);
      await audit(user, "list.rename", { entity: "lab_list", entityId: id, summary: `${clash ? "Merged" : "Renamed"} result ${row.name} ${clash ? "into" : "to"} ${name} (${used.count} test${used.count === 1 ? "" : "s"})` });
      refresh();
      return ok(undefined, `${clash ? `Merged into ${name}` : "Saved"}${used.count ? ` · ${used.count} test${used.count === 1 ? "" : "s"} updated` : ""}`);
    }

    if (row.kind !== "unit" && row.kind !== "method") {
      if (clash) return fail("Already in the list.");
      await db.update(labLists).set({ name: parsed.data }).where(eq(labLists.id, id));
      await audit(user, "list.rename", { entity: "lab_list", entityId: id, summary: `Renamed ${row.name} to ${parsed.data}` });
      refresh();
      return ok(undefined, "Saved");
    }

    const name = clash?.name ?? parsed.data;
    const used = await testsUsing(user.labId, row.kind, row.name);
    await db.batch([
      clash ? db.delete(labLists).where(eq(labLists.id, id)) : db.update(labLists).set({ name }).where(eq(labLists.id, id)),
      ...(used.own.length ? [db.update(tests).set(row.kind === "unit" ? { unit: name } : { method: name }).where(inArray(tests.id, used.own))] : []),
      ...(used.params.length ? [db.update(testParameters).set({ unit: name }).where(inArray(testParameters.id, used.params))] : []),
    ]);
    await audit(user, "list.rename", { entity: "lab_list", entityId: id, summary: `${clash ? "Merged" : "Renamed"} ${row.kind} ${row.name} ${clash ? "into" : "to"} ${name} (${used.count} test${used.count === 1 ? "" : "s"})` });
    refresh();
    return ok(undefined, `${clash ? `Merged into ${name}` : "Saved"}${used.count ? ` · ${used.count} test${used.count === 1 ? "" : "s"} updated` : ""}`);
  });
}

export async function savePanel(input: { id?: string; name: string; itemIds: string[] }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    const parsed = nameSchema.safeParse(input.name);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const known = new Set((await namesOf(user.labId, "antibiotic")).map((a) => a.id));
    const itemIds = [...new Set(input.itemIds)].filter((id) => known.has(id));
    if (itemIds.length === 0) return fail("Select at least one antibiotic.");
    const panels = await namesOf(user.labId, "panel");
    if (panels.some((p) => p.id !== input.id && sameName(p.name, parsed.data))) return fail("A panel with this name exists.");
    if (input.id) {
      if (!panels.some((p) => p.id === input.id)) return fail("Panel not found.");
      await db.update(labLists).set({ name: parsed.data, itemIds }).where(eq(labLists.id, input.id));
    } else {
      await db.insert(labLists).values({ labId: user.labId, kind: "panel", name: parsed.data, itemIds });
    }
    await audit(user, "list.panel_save", { entity: "lab_list", entityId: input.id, summary: `Saved antibiotic panel ${parsed.data}` });
    refresh();
    return ok(undefined, "Panel saved");
  });
}

/** Units, methods and results in use stay. Culture results keep their names, so those lists can shrink freely. */
export async function removeListName(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.SETTINGS_MANAGE);
    const row = await ownRow(user.labId, id);
    if (!row) return fail("Not found.");
    if (row.kind === "unit" || row.kind === "method") {
      const { count } = await testsUsing(user.labId, row.kind, row.name);
      if (count) return fail(`${count} test${count === 1 ? " uses" : "s use"} this ${row.kind}. Rename it to another one to merge them.`);
    }
    if (row.kind === "result") {
      const { count } = await choicesUsing(user.labId, row.name);
      if (count) return fail(`${count} test${count === 1 ? " uses" : "s use"} this result. Take it off the test first, or rename it to another one to merge them.`);
    }
    await db.delete(labLists).where(eq(labLists.id, id));
    await audit(user, "list.remove", { entity: "lab_list", entityId: id, summary: `Removed ${row.kind} ${row.name}` });
    refresh();
    return ok(undefined, "Removed");
  });
}
