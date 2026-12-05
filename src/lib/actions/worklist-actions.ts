"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { analyzers, analyzerTestMaps, resultEntries, samples, tests, testParameters } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit, activity } from "@/lib/audit";
import { applyResults, type ResultItem } from "@/lib/interface/apply";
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
    const viaBridge = !!an.bridgeId && an.protocol !== "file" && an.direction === "bi";
    // Through a bridge the tubes are only assigned here: the bridge marks them
    // sent once the analyzer has accepted the order (batch), or the analyzer
    // asks for them when it reads the barcode (host query).
    await db
      .update(resultEntries)
      .set(viaBridge ? { analyzerId: an.id, sentToAnalyzerAt: null } : { analyzerId: an.id, sentToAnalyzerAt: new Date() })
      .where(and(inArray(resultEntries.id, ids), eq(resultEntries.status, "pending")));
    await audit(user, "analyzer.send", { entity: "analyzer", entityId: an.id, summary: `${viaBridge ? "Queued" : "Sent"} ${ids.length} test orders ${viaBridge ? "for" : "to"} ${an.name}` });
    revalidatePath("/worklists");
    const n = `${ids.length} test${ids.length === 1 ? "" : "s"}`;
    if (!viaBridge) return ok({ n: ids.length }, `${n} sent to ${an.name}`);
    return ok({ n: ids.length }, an.orderMode === "batch" ? `${n} queued — the bridge sends them to ${an.name} within 20 seconds` : `${n} assigned — ${an.name} receives them when it reads each tube barcode`);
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
    const iF = col("flag", "flags");
    if (iS < 0 || iT < 0 || iV < 0) return fail("The file needs sample_code, test_code and value columns.");

    type Row = { sample: string; test: string; param: string; value: string; flag: string };
    const rows: Row[] = body
      .map((l) => splitCsv(l))
      .map((c) => ({ sample: (c[iS] ?? "").toUpperCase(), test: (c[iT] ?? "").toLowerCase(), param: iP >= 0 ? (c[iP] ?? "").toLowerCase() : "", value: c[iV] ?? "", flag: iF >= 0 ? (c[iF] ?? "") : "" }))
      .filter((r) => r.sample && r.test && r.value !== "");
    if (rows.length === 0) return fail("No result values found in the file.");

    // Resolve each line to an LIS test + parameter: the analyzer's channel map
    // first, then the test short code / name, then the parameter name.
    const sampleRows = await db.select().from(samples).where(and(eq(samples.labId, user.labId), inArray(samples.code, [...new Set(rows.map((r) => r.sample))])));
    const sampleByCode = new Map(sampleRows.map((s) => [s.code.toUpperCase(), s]));
    const entries = sampleRows.length
      ? await db
          .select({ sampleId: resultEntries.sampleId, testId: resultEntries.testId, shortCode: tests.shortCode, testName: tests.name })
          .from(resultEntries)
          .innerJoin(tests, eq(resultEntries.testId, tests.id))
          .where(inArray(resultEntries.sampleId, sampleRows.map((s) => s.id)))
      : [];
    const testIds = [...new Set(entries.map((e) => e.testId))];
    const params = testIds.length ? await db.select().from(testParameters).where(inArray(testParameters.testId, testIds)) : [];
    const maps = await db.select().from(analyzerTestMaps).where(and(eq(analyzerTestMaps.analyzerId, an.id), eq(analyzerTestMaps.isActive, true)));

    const items: ResultItem[] = [];
    const skipped: string[] = [];
    for (const r of rows) {
      const s = sampleByCode.get(r.sample);
      if (!s) { skipped.push(`${r.sample}: unknown sample`); continue; }
      const onTube = entries.filter((x) => x.sampleId === s.id);
      const viaMap = maps.filter((m) => m.analyzerCode.toLowerCase() === r.test && onTube.some((x) => x.testId === m.testId));
      if (viaMap.length) {
        for (const m of viaMap) items.push({ sampleCode: r.sample, testId: m.testId, parameterId: m.parameterId, value: r.value, instrumentFlag: r.flag || null });
        continue;
      }
      const e = onTube.find((x) => (x.shortCode ?? "").toLowerCase() === r.test || x.testName.toLowerCase() === r.test);
      if (!e) { skipped.push(`${r.sample} ${r.test}: test not ordered`); continue; }
      const tp = params.filter((p) => p.testId === e.testId);
      let parameterId: string | null = null;
      if (tp.length > 1 || (tp.length === 1 && r.param)) {
        const p = tp.find((x) => x.name.toLowerCase() === r.param) ?? tp.find((x) => r.param && x.name.toLowerCase().startsWith(r.param));
        if (!p) { skipped.push(`${r.sample} ${r.test} ${r.param}: unknown parameter`); continue; }
        parameterId = p.id;
      }
      items.push({ sampleCode: r.sample, testId: e.testId, parameterId, value: r.value, instrumentFlag: r.flag || null });
    }
    if (items.length === 0) return fail(`Nothing could be matched. ${skipped.slice(0, 3).join("; ")}`);

    const res = await applyResults(user, an, items, { autoVerify: input.autoVerify });
    skipped.push(...res.skipped);
    if (res.tests === 0) return fail(`Nothing could be saved. ${skipped.slice(0, 3).join("; ")}`);

    await audit(user, "analyzer.import", { entity: "analyzer", entityId: an.id, summary: `Imported ${res.values} values for ${res.tests} tests from ${an.name}`, meta: { autoVerified: res.autoVerified, skipped: skipped.length } });
    await activity(user, "analyzer_import", `${an.name}: ${res.tests} test result${res.tests === 1 ? "" : "s"} received`);
    revalidatePath("/worklists");
    revalidatePath("/results");
    revalidatePath("/approval");
    return ok(
      { tests: res.tests, values: res.values, autoVerified: res.autoVerified, skipped },
      `${res.tests} test${res.tests === 1 ? "" : "s"} received${res.autoVerified ? ` · ${res.autoVerified} auto-verified` : ""}${skipped.length ? ` · ${skipped.length} line${skipped.length === 1 ? "" : "s"} skipped` : ""}`,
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
