"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { analyzers, resultEntries, resultValues, samples, tests, testParameters } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { saveResults, type ResultEntryInput } from "@/lib/actions/result-actions";
import { getWorklist } from "@/lib/queries/worklists";

/** Send the queued tubes of a bench to an analyzer (orders go down the interface). */
export async function sendToAnalyzer(input: { departmentId: string; analyzerId: string }): Promise<ActionResult<{ n: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = (await db.select().from(analyzers).where(and(eq(analyzers.id, input.analyzerId), eq(analyzers.labId, user.labId)))).at(0);
    if (!an) return fail("Analyzer not found.");
    if (an.connection === "offline") return fail(`${an.name} is offline. Reconnect it or print the worklist for manual entry.`);
    const wl = await getWorklist(user.labId, input.departmentId);
    const ids = wl.filter((w) => w.status === "queued").flatMap((w) => w.entryIds);
    if (ids.length === 0) return fail("Nothing queued on this bench.");
    await db
      .update(resultEntries)
      .set({ analyzerId: an.id, sentToAnalyzerAt: new Date() })
      .where(and(inArray(resultEntries.id, ids), eq(resultEntries.status, "pending")));
    await audit(user, "analyzer.send", { entity: "analyzer", entityId: an.id, summary: `Sent ${ids.length} test orders to ${an.name}` });
    revalidatePath("/worklists");
    return ok({ n: ids.length }, `${ids.length} test${ids.length === 1 ? "" : "s"} sent to ${an.name}`);
  });
}

/** Split one CSV line, honouring double-quoted fields. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === "," || ch === "\t" || ch === ";") { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Import an analyzer result file (the worklist file with values filled in).
 * Columns: sample_code, test_code, parameter, value — extra columns are fine.
 * Results land as drafts flagged against their ranges; with auto-verify on,
 * a test whose every value is in range goes straight to approval.
 */
export async function importAnalyzerResults(input: { analyzerId: string; text: string; autoVerify: boolean }): Promise<ActionResult<{ tests: number; values: number; autoVerified: number; skipped: string[] }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = (await db.select().from(analyzers).where(and(eq(analyzers.id, input.analyzerId), eq(analyzers.labId, user.labId)))).at(0);
    if (!an) return fail("Analyzer not found.");

    const lines = input.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return fail("The file is empty.");
    let header = splitCsv(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
    let body = lines.slice(1);
    const known = ["samplecode", "sample", "sampleid", "testcode", "test", "parameter", "param", "value", "result"];
    if (!header.some((h) => known.includes(h))) {
      header = ["samplecode", "testcode", "parameter", "value"];
      body = lines;
    }
    const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
    const iS = col("samplecode", "sample", "sampleid");
    const iT = col("testcode", "test");
    const iP = col("parameter", "param", "analyte");
    const iV = col("value", "result");
    if (iS < 0 || iT < 0 || iV < 0) return fail("The file needs sample_code, test_code and value columns.");

    type Row = { sample: string; test: string; param: string; value: string };
    const rows: Row[] = body
      .map((l) => splitCsv(l))
      .map((c) => ({ sample: (c[iS] ?? "").toUpperCase(), test: (c[iT] ?? "").toLowerCase(), param: iP >= 0 ? (c[iP] ?? "").toLowerCase() : "", value: c[iV] ?? "" }))
      .filter((r) => r.sample && r.test && r.value !== "");
    if (rows.length === 0) return fail("No result values found in the file.");

    const sampleRows = await db.select().from(samples).where(and(eq(samples.labId, user.labId), inArray(samples.code, [...new Set(rows.map((r) => r.sample))])));
    const sampleByCode = new Map(sampleRows.map((s) => [s.code.toUpperCase(), s]));
    const entries = sampleRows.length
      ? await db
          .select({ entry: resultEntries, shortCode: tests.shortCode, testName: tests.name })
          .from(resultEntries)
          .innerJoin(tests, eq(resultEntries.testId, tests.id))
          .where(inArray(resultEntries.sampleId, sampleRows.map((s) => s.id)))
      : [];
    const testIds = [...new Set(entries.map((e) => e.entry.testId))];
    const params = testIds.length ? await db.select().from(testParameters).where(inArray(testParameters.testId, testIds)) : [];
    const existing = entries.length ? await db.select().from(resultValues).where(inArray(resultValues.resultEntryId, entries.map((e) => e.entry.id))) : [];

    // entryId -> label/parameterId -> value
    const updates = new Map<string, Map<string, string>>();
    const skipped: string[] = [];
    let valueCount = 0;
    for (const r of rows) {
      const s = sampleByCode.get(r.sample);
      if (!s) { skipped.push(`${r.sample}: unknown sample`); continue; }
      const e = entries.find((x) => x.entry.sampleId === s.id && ((x.shortCode ?? "").toLowerCase() === r.test || x.testName.toLowerCase() === r.test));
      if (!e) { skipped.push(`${r.sample} ${r.test}: test not ordered`); continue; }
      if (["submitted", "approved", "dispatched"].includes(e.entry.status)) { skipped.push(`${r.sample} ${r.test}: already submitted`); continue; }
      const tp = params.filter((p) => p.testId === e.entry.testId);
      let key = "single";
      if (tp.length) {
        const p = tp.find((x) => x.name.toLowerCase() === r.param) ?? tp.find((x) => r.param && x.name.toLowerCase().startsWith(r.param));
        if (!p) { skipped.push(`${r.sample} ${r.test} ${r.param}: unknown parameter`); continue; }
        key = p.id;
      }
      const m = updates.get(e.entry.id) ?? new Map<string, string>();
      m.set(key, r.value);
      updates.set(e.entry.id, m);
      valueCount++;
    }
    if (updates.size === 0) return fail(`Nothing could be matched. ${skipped.slice(0, 3).join("; ")}`);

    // Build complete value lists per visit (imported values over existing ones).
    const byVisit = new Map<string, ResultEntryInput[]>();
    const complete = new Set<string>();
    for (const [entryId, vals] of updates) {
      const e = entries.find((x) => x.entry.id === entryId)!;
      const tp = params.filter((p) => p.testId === e.entry.testId && p.isActive).sort((a, b) => a.displayOrder - b.displayOrder);
      const prev = existing.filter((v) => v.resultEntryId === entryId);
      const values = tp.length
        ? tp.map((p) => ({ parameterId: p.id, label: p.name, value: vals.get(p.id) ?? prev.find((v) => v.parameterId === p.id)?.valueText ?? "" }))
        : [{ parameterId: null, label: e.testName, value: vals.get("single") ?? prev.find((v) => !v.parameterId)?.valueText ?? "" }];
      if (values.every((v) => v.value.trim() !== "")) complete.add(entryId);
      const list = byVisit.get(e.entry.visitId) ?? [];
      list.push({ entryId, technicianRemarks: e.entry.technicianRemarks, values });
      byVisit.set(e.entry.visitId, list);
    }

    for (const [visitId, list] of byVisit) {
      const res = await saveResults({ visitId, entries: list, mode: "draft" });
      if (!res.ok) skipped.push(`${visitId}: ${res.error}`);
    }
    const ids = [...updates.keys()];
    await db.update(resultEntries).set({ resultSource: "analyzer", analyzerId: an.id }).where(inArray(resultEntries.id, ids));
    await db.update(analyzers).set({ lastResultAt: new Date(), connection: "connected" }).where(eq(analyzers.id, an.id));

    // Auto-verification: complete tests with every value in range go to approval.
    let autoVerified = 0;
    if (input.autoVerify) {
      const fresh = await db.select().from(resultEntries).where(inArray(resultEntries.id, [...complete]));
      const ready = fresh.filter((e) => !e.hasAbnormal && !e.hasCritical && e.status === "draft");
      const readyByVisit = new Map<string, ResultEntryInput[]>();
      for (const e of ready) {
        const l = byVisit.get(e.visitId)?.find((x) => x.entryId === e.id);
        if (l) readyByVisit.set(e.visitId, [...(readyByVisit.get(e.visitId) ?? []), l]);
      }
      for (const [visitId, list] of readyByVisit) {
        const res = await saveResults({ visitId, entries: list, mode: "submit" });
        if (res.ok) autoVerified += res.data.submitted;
      }
    }

    await audit(user, "analyzer.import", { entity: "analyzer", entityId: an.id, summary: `Imported ${valueCount} values for ${updates.size} tests from ${an.name}`, meta: { autoVerified, skipped: skipped.length } });
    await activity(user, "analyzer_import", `${an.name}: ${updates.size} test result${updates.size === 1 ? "" : "s"} received`);
    revalidatePath("/worklists");
    revalidatePath("/results");
    revalidatePath("/approval");
    return ok(
      { tests: updates.size, values: valueCount, autoVerified, skipped },
      `${updates.size} test${updates.size === 1 ? "" : "s"} received${autoVerified ? ` · ${autoVerified} auto-verified` : ""}${skipped.length ? ` · ${skipped.length} line${skipped.length === 1 ? "" : "s"} skipped` : ""}`,
    );
  });
}

const analyzerSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2, "Enter the analyzer name").max(80),
  departmentId: z.string().optional().nullable(),
  protocol: z.enum(["astm", "hl7", "file"]),
  connection: z.enum(["connected", "idle", "offline"]),
  notes: z.string().trim().max(200).optional().nullable(),
});

export async function saveAnalyzer(input: z.input<typeof analyzerSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const parsed = analyzerSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    const values = { name: d.name, departmentId: d.departmentId || null, protocol: d.protocol, connection: d.connection, notes: d.notes || null };
    if (d.id) await db.update(analyzers).set(values).where(and(eq(analyzers.id, d.id), eq(analyzers.labId, user.labId)));
    else await db.insert(analyzers).values({ ...values, labId: user.labId });
    revalidatePath("/worklists");
    return ok(undefined, d.id ? "Analyzer updated" : "Analyzer added");
  });
}
