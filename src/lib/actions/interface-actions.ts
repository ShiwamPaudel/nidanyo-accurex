"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { analyzers, analyzerTestMaps, interfaceBridges, resultEntries, samples, tests, testParameters } from "@/db/schema";
import { authorize } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ActionResult, ok, fail, run } from "@/lib/action";
import { audit } from "@/lib/audit";
import { generateBridgeKey, hashKey, ingestResults, logInterface, ordersForSample, type IncomingResult } from "@/lib/interface/core";
import { suggestChannelCode } from "@/lib/interface/codes";

function refresh(analyzerId?: string | null) {
  revalidatePath("/analyzers");
  if (analyzerId) revalidatePath(`/analyzers/${analyzerId}`);
  revalidatePath("/worklists");
}

// ── Bridges ───────────────────────────────────────────────────────────────

/** Register a bridge PC. The key is returned once and only its hash is stored. */
export async function createBridge(input: { name: string }): Promise<ActionResult<{ id: string; key: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const name = (input.name ?? "").trim();
    if (name.length < 2) return fail("Give the bridge a name, e.g. “Main lab PC”.");
    const key = generateBridgeKey();
    const [row] = await db
      .insert(interfaceBridges)
      .values({ labId: user.labId, name: name.slice(0, 60), apiKeyHash: hashKey(key), keyHint: key.slice(-4), createdBy: user.id })
      .returning({ id: interfaceBridges.id });
    await audit(user, "interface.bridge_create", { entity: "interface_bridge", entityId: row.id, summary: `Registered bridge ${name}` });
    refresh();
    return ok({ id: row.id, key }, "Bridge registered — copy the key now");
  });
}

export async function rotateBridgeKey(input: { bridgeId: string }): Promise<ActionResult<{ key: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const b = (await db.select().from(interfaceBridges).where(and(eq(interfaceBridges.id, input.bridgeId), eq(interfaceBridges.labId, user.labId)))).at(0);
    if (!b) return fail("Bridge not found.");
    const key = generateBridgeKey();
    await db.update(interfaceBridges).set({ apiKeyHash: hashKey(key), keyHint: key.slice(-4), isActive: true, updatedBy: user.id }).where(eq(interfaceBridges.id, b.id));
    await audit(user, "interface.bridge_rotate", { entity: "interface_bridge", entityId: b.id, summary: `New key issued for bridge ${b.name}; the old key stops working` });
    refresh();
    return ok({ key }, "New key issued — the old key no longer works");
  });
}

export async function setBridgeActive(input: { bridgeId: string; active: boolean }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const b = (await db.select().from(interfaceBridges).where(and(eq(interfaceBridges.id, input.bridgeId), eq(interfaceBridges.labId, user.labId)))).at(0);
    if (!b) return fail("Bridge not found.");
    await db.update(interfaceBridges).set({ isActive: input.active, updatedBy: user.id }).where(eq(interfaceBridges.id, b.id));
    await audit(user, input.active ? "interface.bridge_enable" : "interface.bridge_revoke", { entity: "interface_bridge", entityId: b.id, summary: `${input.active ? "Re-enabled" : "Revoked"} bridge ${b.name}` });
    refresh();
    return ok(undefined, input.active ? "Bridge enabled" : "Bridge revoked — it can no longer connect");
  });
}

// ── Analyzer link settings ───────────────────────────────────────────────

const analyzerSchema = z
  .object({
    id: z.string().optional().nullable(),
    name: z.string().trim().min(2, "Enter the analyzer name").max(80),
    departmentId: z.string().optional().nullable(),
    protocol: z.enum(["astm", "hl7", "file"]),
    bridgeId: z.string().optional().nullable(),
    direction: z.enum(["uni", "bi"]),
    orderMode: z.enum(["query", "batch"]),
    transport: z.enum(["tcp_client", "tcp_server", "serial"]),
    host: z.string().trim().max(100).optional().nullable(),
    port: z.coerce.number().int().min(1).max(65535).optional().nullable(),
    serialPort: z.string().trim().max(40).optional().nullable(),
    baudRate: z.coerce.number().int().min(300).max(921600).optional().nullable(),
    autoVerify: z.boolean(),
    qcPrefix: z.string().trim().max(10).optional().nullable(),
    driverOptions: z.string().trim().max(4000).optional().nullable(),
    notes: z.string().trim().max(200).optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .superRefine((d, ctx) => {
    if (d.protocol === "file" || !d.bridgeId) return;
    if (d.transport === "serial" && !d.serialPort) ctx.addIssue({ code: "custom", message: "Enter the COM port, e.g. COM3", path: ["serialPort"] });
    if (d.transport === "tcp_client" && (!d.host || !d.port)) ctx.addIssue({ code: "custom", message: "Enter the analyzer's IP address and port", path: ["host"] });
    if (d.transport === "tcp_server" && !d.port) ctx.addIssue({ code: "custom", message: "Enter the port the bridge listens on", path: ["port"] });
  });

export async function saveAnalyzerInterface(input: z.input<typeof analyzerSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const parsed = analyzerSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
    const d = parsed.data;
    let options: Record<string, unknown> | null = null;
    if (d.driverOptions) {
      try {
        const o = JSON.parse(d.driverOptions);
        if (!o || typeof o !== "object" || Array.isArray(o)) return fail("Driver options must be a JSON object, e.g. {\"sampleIdField\": 3}");
        options = o;
      } catch {
        return fail("Driver options are not valid JSON.");
      }
    }
    if (d.bridgeId) {
      const b = (await db.select({ id: interfaceBridges.id }).from(interfaceBridges).where(and(eq(interfaceBridges.id, d.bridgeId), eq(interfaceBridges.labId, user.labId)))).at(0);
      if (!b) return fail("Choose a bridge registered for this lab.");
    }
    const values = {
      name: d.name,
      departmentId: d.departmentId || null,
      protocol: d.protocol,
      bridgeId: d.protocol === "file" ? null : d.bridgeId || null,
      direction: d.direction,
      orderMode: d.orderMode,
      transport: d.transport,
      host: d.host || null,
      port: d.port ?? null,
      serialPort: d.serialPort || null,
      baudRate: d.baudRate ?? 9600,
      autoVerify: d.autoVerify,
      qcPrefix: (d.qcPrefix || "").toUpperCase() || null,
      driverOptions: options,
      notes: d.notes || null,
      isActive: d.isActive,
    };
    let id = d.id ?? "";
    if (d.id) {
      const prev = (await db.select({ id: analyzers.id }).from(analyzers).where(and(eq(analyzers.id, d.id), eq(analyzers.labId, user.labId)))).at(0);
      if (!prev) return fail("Analyzer not found.");
      await db.update(analyzers).set(values).where(eq(analyzers.id, d.id));
    } else {
      const [row] = await db.insert(analyzers).values({ ...values, labId: user.labId }).returning({ id: analyzers.id });
      id = row.id;
    }
    await audit(user, "interface.analyzer_save", { entity: "analyzer", entityId: id, summary: `${d.id ? "Updated" : "Added"} analyzer ${d.name} (${d.protocol.toUpperCase()}, ${d.direction === "bi" ? "bi-directional" : "results only"})` });
    refresh(id);
    return ok({ id }, d.id ? "Analyzer saved — the bridge picks up the change within a minute" : "Analyzer added");
  });
}

// ── Channel mapping ──────────────────────────────────────────────────────

const mapSchema = z.object({
  id: z.string().optional().nullable(),
  analyzerId: z.string().min(1),
  analyzerCode: z.string().trim().min(1, "Enter the analyzer's channel code").max(30),
  testId: z.string().min(1, "Choose the test"),
  parameterId: z.string().optional().nullable(),
  factor: z.coerce.number().positive("Factor must be above 0").default(1),
  decimals: z.union([z.coerce.number().int().min(0).max(6), z.literal(""), z.null()]).optional(),
  sendInOrders: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

async function ownAnalyzer(labId: string, id: string) {
  return (await db.select().from(analyzers).where(and(eq(analyzers.id, id), eq(analyzers.labId, labId)))).at(0) ?? null;
}

export async function saveTestMap(input: z.input<typeof mapSchema>): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const parsed = mapSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the mapping.");
    const d = parsed.data;
    const an = await ownAnalyzer(user.labId, d.analyzerId);
    if (!an) return fail("Analyzer not found.");
    const t = (await db.select({ id: tests.id }).from(tests).where(and(eq(tests.id, d.testId), eq(tests.labId, user.labId)))).at(0);
    if (!t) return fail("Test not found.");
    const params = await db.select({ id: testParameters.id }).from(testParameters).where(and(eq(testParameters.testId, d.testId), eq(testParameters.isActive, true)));
    if (params.length > 1 && !d.parameterId) return fail("This test has several parameters — choose which one this channel reports.");
    if (d.parameterId && !params.some((p) => p.id === d.parameterId)) return fail("That parameter does not belong to the test.");
    const code = d.analyzerCode.toUpperCase();
    const dup = (await db.select().from(analyzerTestMaps).where(and(eq(analyzerTestMaps.analyzerId, an.id), eq(analyzerTestMaps.analyzerCode, code)))).find(
      (m) => m.id !== d.id && m.testId === d.testId && (m.parameterId ?? null) === (d.parameterId || null),
    );
    if (dup) return fail(`${code} is already mapped to this test.`);
    const values = {
      analyzerCode: code,
      testId: d.testId,
      parameterId: d.parameterId || null,
      factor: d.factor,
      decimals: d.decimals === "" || d.decimals == null ? null : d.decimals,
      sendInOrders: d.sendInOrders,
      isActive: d.isActive,
    };
    if (d.id) await db.update(analyzerTestMaps).set(values).where(and(eq(analyzerTestMaps.id, d.id), eq(analyzerTestMaps.analyzerId, an.id)));
    else await db.insert(analyzerTestMaps).values({ ...values, labId: user.labId, analyzerId: an.id });
    refresh(an.id);
    return ok(undefined, d.id ? "Mapping saved" : `${code} mapped`);
  });
}

export async function deleteTestMap(input: { id: string; analyzerId: string }): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = await ownAnalyzer(user.labId, input.analyzerId);
    if (!an) return fail("Analyzer not found.");
    await db.delete(analyzerTestMaps).where(and(eq(analyzerTestMaps.id, input.id), eq(analyzerTestMaps.analyzerId, an.id)));
    refresh(an.id);
    return ok(undefined, "Mapping removed");
  });
}

/**
 * Map every test on the analyzer's bench that has no channel yet, using the
 * usual analyzer codes (GLU, CREA, HGB…) or the test short code. Review the
 * codes against the analyzer's own channel list afterwards.
 */
export async function autoMapTests(input: { analyzerId: string }): Promise<ActionResult<{ added: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = await ownAnalyzer(user.labId, input.analyzerId);
    if (!an) return fail("Analyzer not found.");
    if (!an.departmentId) return fail("Set the analyzer's bench (department) first.");
    const benchTests = await db
      .select()
      .from(tests)
      .where(and(eq(tests.labId, user.labId), eq(tests.departmentId, an.departmentId), eq(tests.isActive, true)));
    const usable = benchTests.filter((t) => !["culture", "histopathology"].includes(t.resultType));
    if (usable.length === 0) return fail("No tests on this bench.");
    const params = await db.select().from(testParameters).where(and(inArray(testParameters.testId, usable.map((t) => t.id)), eq(testParameters.isActive, true)));
    const existing = await db.select().from(analyzerTestMaps).where(eq(analyzerTestMaps.analyzerId, an.id));
    const has = (testId: string, parameterId: string | null) => existing.some((m) => m.testId === testId && (m.parameterId ?? null) === parameterId);
    const rows: (typeof analyzerTestMaps.$inferInsert)[] = [];
    for (const t of usable) {
      const tp = params.filter((p) => p.testId === t.id);
      // One channel may serve several tests (GLU for fasting / PP / random), but
      // within one test each parameter needs its own channel.
      const inTest = new Set(existing.filter((m) => m.testId === t.id).map((m) => m.analyzerCode));
      const unique = (code: string) => {
        let c = code;
        let i = 2;
        while (inTest.has(c)) c = `${code}${i++}`;
        inTest.add(c);
        return c;
      };
      if (tp.length === 0) {
        if (!has(t.id, null)) rows.push({ labId: user.labId, analyzerId: an.id, testId: t.id, parameterId: null, analyzerCode: unique(suggestChannelCode(t.name, t.shortCode)) });
      } else {
        for (const p of tp) {
          if (has(t.id, p.id)) continue;
          rows.push({ labId: user.labId, analyzerId: an.id, testId: t.id, parameterId: p.id, analyzerCode: unique(suggestChannelCode(p.name, tp.length === 1 ? t.shortCode : null)), sendInOrders: true });
        }
      }
    }
    if (rows.length === 0) return ok({ added: 0 }, "Every test on this bench is already mapped");
    for (let i = 0; i < rows.length; i += 50) await db.insert(analyzerTestMaps).values(rows.slice(i, i + 50));
    await audit(user, "interface.automap", { entity: "analyzer", entityId: an.id, summary: `Auto-mapped ${rows.length} channels on ${an.name}` });
    refresh(an.id);
    return ok({ added: rows.length }, `${rows.length} channel${rows.length === 1 ? "" : "s"} mapped — check the codes against the analyzer's channel list`);
  });
}

// ── Test the link without an instrument ──────────────────────────────────

/** Show the order the analyzer would receive for a tube (what a host query returns). */
export async function previewOrder(input: { analyzerId: string; sampleCode: string }): Promise<ActionResult<{ tests: { code: string; name: string }[]; patient: string } | null>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = await ownAnalyzer(user.labId, input.analyzerId);
    if (!an) return fail("Analyzer not found.");
    const s = (await db.select({ id: samples.id }).from(samples).where(and(eq(samples.labId, user.labId), eq(samples.code, input.sampleCode.trim().toUpperCase())))).at(0);
    if (!s) return fail("No tube with that barcode.");
    // Read-only preview: build the order without marking it sent.
    const order = await ordersForSample(an, input.sampleCode, { mark: false });
    if (!order) return ok(null, "No pending mapped tests on this tube");
    return ok({ tests: order.tests, patient: `${order.patient.name} · ${order.patient.sex} · ${order.patient.age ?? "?"}` });
  });
}

/**
 * Simulate the analyzer sending results for a tube: plausible values for
 * every mapped channel the tube has open, pushed through the same pipeline
 * the bridge uses (mapping, unit factor, flags, QC routing, auto-verify).
 */
export async function simulateAnalyzerResult(input: { analyzerId: string; sampleCode: string; abnormal?: boolean }): Promise<ActionResult<{ tests: number; autoVerified: number }>> {
  return run(async () => {
    const user = await authorize(PERMISSIONS.ANALYZER_MANAGE);
    const an = await ownAnalyzer(user.labId, input.analyzerId);
    if (!an) return fail("Analyzer not found.");
    const code = input.sampleCode.trim().toUpperCase();
    const s = (await db.select().from(samples).where(and(eq(samples.labId, user.labId), eq(samples.code, code)))).at(0);
    if (!s) return fail("No tube with that barcode.");
    const open = await db
      .select({ testId: resultEntries.testId })
      .from(resultEntries)
      .where(and(eq(resultEntries.sampleId, s.id), inArray(resultEntries.status, ["pending", "draft", "correction_required"])));
    const maps = (await db.select().from(analyzerTestMaps).where(and(eq(analyzerTestMaps.analyzerId, an.id), eq(analyzerTestMaps.isActive, true)))).filter((m) => open.some((o) => o.testId === m.testId));
    if (maps.length === 0) return fail("This tube has no open tests mapped to this analyzer.");
    const tRows = await db.select().from(tests).where(inArray(tests.id, [...new Set(maps.map((m) => m.testId))]));
    const pRows = await db.select().from(testParameters).where(inArray(testParameters.testId, tRows.map((t) => t.id)));
    const results: IncomingResult[] = [];
    let bumped = false;
    for (const m of maps) {
      const ref = m.parameterId ? pRows.find((p) => p.id === m.parameterId) : tRows.find((t) => t.id === m.testId);
      if (!ref) continue;
      let value: string;
      let flag = "N";
      if (ref.resultType === "numeric") {
        const lo = ref.refLow ?? (ref.refHigh != null ? ref.refHigh * 0.4 : 1);
        const hi = ref.refHigh ?? (ref.refLow != null ? ref.refLow * 2 : 10);
        let v = lo + (hi - lo) * (0.3 + Math.random() * 0.4);
        if (input.abnormal && !bumped) { v = hi * 1.25; bumped = true; flag = "H"; }
        const dec = Math.abs(hi) < 10 ? 2 : Math.abs(hi) < 100 ? 1 : 0;
        // the analyzer sends in its own unit: undo the factor the map applies
        value = (v / (m.factor || 1)).toFixed(dec + (m.factor !== 1 ? 2 : 0));
      } else if (ref.resultType === "pos_neg") value = "Negative";
      else if (ref.resultType === "select") value = ref.selectOptions?.[0] ?? "Nil";
      else value = "Nil";
      results.push({ sampleCode: code, analyzerCode: m.analyzerCode, value, unit: ref.unit, flags: flag, status: "F", measuredAt: new Date().toISOString() });
    }
    const raw = [
      `H|\\^&|||${an.name}^SIMULATOR|||||||P|1`,
      `P|1||${code}`,
      `O|1|${code}||${[...new Set(results.map((r) => `^^^${r.analyzerCode}`))].join("\\")}|R`,
      ...results.map((r, i) => `R|${i + 1}|^^^${r.analyzerCode}|${r.value}|${r.unit ?? ""}||${r.flags ?? ""}||F`),
      "L|1|N",
    ].join("\r");
    const out = await ingestResults(null, an, results, `[simulated by ${user.name}]\r${raw}`);
    await logInterface({ labId: user.labId, analyzerId: an.id, direction: "in", kind: "status", summary: `Simulation run by ${user.name} for ${code}` });
    refresh(an.id);
    revalidatePath("/results");
    revalidatePath("/approval");
    if (out.tests === 0) return fail(`Nothing saved: ${[...out.skipped, ...out.unmapped.map((u) => `unmapped ${u}`)].slice(0, 3).join("; ") || "no values"}`);
    return ok({ tests: out.tests, autoVerified: out.autoVerified }, `${out.tests} test${out.tests === 1 ? "" : "s"} received from ${an.name}${out.autoVerified ? ` · ${out.autoVerified} auto-verified` : ""}`);
  });
}
