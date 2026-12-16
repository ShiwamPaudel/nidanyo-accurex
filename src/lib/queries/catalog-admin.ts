import "server-only";
import { db } from "@/db/client";
import { tests, testParameters, testGroups, testGroupItems, departments, sampleTypes } from "@/db/schema";
import { and, asc, eq, like, or, sql } from "drizzle-orm";

export const TESTS_PER_PAGE = 100;

export async function listTestsAdmin(labId: string, { q, departmentId, page = 1 }: { q?: string; departmentId?: string; page?: number } = {}) {
  const term = q?.trim() ? `%${q.trim()}%` : null;
  const where = and(
    eq(tests.labId, labId),
    departmentId ? eq(tests.departmentId, departmentId) : undefined,
    term ? or(like(tests.name, term), like(tests.shortCode, term)) : undefined,
  );
  const total = Number((await db.select({ n: sql<number>`count(*)` }).from(tests).where(where)).at(0)?.n ?? 0);
  const rows = (
    await db
      .select({
        id: tests.id,
        name: tests.name,
        shortCode: tests.shortCode,
        price: tests.price,
        resultType: tests.resultType,
        isActive: tests.isActive,
        deptName: departments.name,
        sampleName: sampleTypes.name,
        paramCount: sql<number>`(select count(*) from test_parameters where test_parameters.test_id = ${tests.id})`,
      })
      .from(tests)
      .leftJoin(departments, eq(tests.departmentId, departments.id))
      .leftJoin(sampleTypes, eq(tests.sampleTypeId, sampleTypes.id))
      .where(where)
      .orderBy(asc(sql`lower(${tests.name})`))
      .limit(TESTS_PER_PAGE)
      .offset((page - 1) * TESTS_PER_PAGE)
  ).map((r) => ({ ...r, paramCount: Number(r.paramCount) }));
  return { rows, total };
}

export async function getTestForEdit(labId: string, id: string) {
  const test = (await db.select().from(tests).where(and(eq(tests.id, id), eq(tests.labId, labId)))).at(0);
  if (!test) return null;
  const params = await db.select().from(testParameters).where(eq(testParameters.testId, id)).orderBy(asc(testParameters.displayOrder));
  return { test, params };
}

export async function listGroupsAdmin(labId: string, q?: string) {
  const term = q?.trim() ? `%${q.trim()}%` : null;
  const where = and(eq(testGroups.labId, labId), term ? like(testGroups.name, term) : undefined);
  const groups = await db.select().from(testGroups).where(where).orderBy(asc(sql`lower(${testGroups.name})`)).limit(500);
  const items = await db.select().from(testGroupItems);
  const itemsByGroup = new Map<string, number>();
  for (const it of items) itemsByGroup.set(it.groupId, (itemsByGroup.get(it.groupId) ?? 0) + 1);
  return groups.map((g) => ({ ...g, memberCount: itemsByGroup.get(g.id) ?? 0, profileCount: g.kind === "package" ? (g.childGroupIds ?? []).length : 0 }));
}

export async function getGroupForEdit(labId: string, id: string) {
  const group = (await db.select().from(testGroups).where(and(eq(testGroups.id, id), eq(testGroups.labId, labId)))).at(0);
  if (!group) return null;
  const items = await db.select().from(testGroupItems).where(eq(testGroupItems.groupId, id)).orderBy(asc(testGroupItems.displayOrder));
  return { group, testIds: items.map((i) => i.testId) };
}
