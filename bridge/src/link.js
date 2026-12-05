"use strict";
/**
 * One analyzer: its byte link, its protocol session and the LIS calls.
 *   ASTM  — Q record → host query → order (report type Q); R records → results
 *   HL7   — QRY^Q02 → order; ORU^R01 → results + ACK
 *   batch — pending tubes are pulled from the LIS and pushed as orders
 */
const { createTransport } = require("./transport");
const astm = require("./astm");
const hl7 = require("./hl7");

class AnalyzerLink {
  constructor(cfg, lis, logger) {
    this.cfg = cfg;
    this.lis = lis;
    this.log = (m) => logger(`[${cfg.name}] ${m}`);
    this.transport = null;
    this.session = null;
    this.stats = { results: 0, queries: 0, orders: 0, lastMessageAt: null };
    this.batchTimer = null;
    this.batchBusy = false;
  }

  key() {
    const c = this.cfg;
    return JSON.stringify([c.protocol, c.transport, c.host, c.port, c.serialPort, c.baudRate, c.direction, c.orderMode, c.options]);
  }

  start() {
    const c = this.cfg;
    this.transport = createTransport(c, this.log);
    const write = (b) => this.transport.write(b);
    const opts = c.options || {};
    if (c.protocol === "hl7") {
      this.session = new hl7.MllpSession({ write, encoding: opts.encoding || "utf8", log: this.log });
      this.session.on("message", (t) => this.onHl7(t).catch((e) => this.log(`error: ${e.message}`)));
    } else {
      this.session = new astm.AstmSession({ write, encoding: opts.encoding || "latin1", log: this.log, checksum: opts.verifyChecksum !== false });
      this.session.on("message", (r) => this.onAstm(r).catch((e) => this.log(`error: ${e.message}`)));
    }
    this.transport.on("data", (b) => {
      if (opts.trace) this.log(`<< ${JSON.stringify(b.toString("latin1"))}`);
      this.session.feed(b);
    });
    this.transport.on("down", () => this.session.reset && this.session.reset("link down"));
    if (opts.trace) {
      const w = this.transport.write.bind(this.transport);
      this.transport.write = (b) => { this.log(`>> ${JSON.stringify(b.toString("latin1"))}`); w(b); };
    }
    this.transport.start();
    this.log(`${c.protocol.toUpperCase()} ${c.direction === "bi" ? `bi-directional (${c.orderMode})` : "results only"} — ${this.transport.describe()}`);
    if (c.direction === "bi" && c.orderMode === "batch") this.batchTimer = setInterval(() => this.pollBatch(), Math.max(10, c.pollSeconds || 20) * 1000);
  }

  stop() {
    clearInterval(this.batchTimer);
    if (this.session && this.session.reset) this.session.reset("stopped");
    if (this.transport) this.transport.stop();
  }

  status() {
    const t = this.transport;
    const state = t && t.connected ? "connected" : t && t.error ? "offline" : "idle";
    return { id: this.cfg.id, state, error: t && !t.connected ? t.error || null : null };
  }

  async sendResults(results, raw) {
    if (!results.length) return;
    this.stats.results += results.length;
    this.stats.lastMessageAt = new Date().toISOString();
    const samples = [...new Set(results.map((r) => r.sampleCode))];
    this.log(`results for ${samples.join(", ")}: ${results.map((r) => `${r.analyzerCode}=${r.value}`).join(" ")}`);
    const out = await this.lis.results({ analyzerId: this.cfg.id, results, raw });
    if (out) this.log(`LIS: ${out.tests} test(s) saved${out.autoVerified ? `, ${out.autoVerified} auto-verified` : ""}${out.qc && out.qc.length ? `, QC ${out.qc.map((q) => `${q.label} ${q.status}`).join(", ")}` : ""}${out.unmapped && out.unmapped.length ? `, unmapped: ${out.unmapped.join(",")}` : ""}`);
  }

  async lookup(sample) {
    this.stats.queries++;
    try {
      const r = await this.lis.query(this.cfg.id, sample);
      return (r && r.orders && r.orders[0]) || null;
    } catch (e) {
      this.log(`host query for ${sample} failed: ${e.message}`);
      return null;
    }
  }

  // ── ASTM ──
  async onAstm(records) {
    const opts = this.cfg.options || {};
    const msg = astm.parseMessage(records, opts);
    const raw = records.join("\r");
    for (const q of msg.queries) {
      if (this.cfg.direction !== "bi") continue;
      const order = await this.lookup(q.sampleCode);
      this.log(`query ${q.sampleCode} → ${order ? order.tests.map((t) => t.code).join(", ") : "no order"}`);
      const reply = astm.buildOrder(order || { sampleCode: q.sampleCode }, { reportType: order ? "Q" : "Y", sender: opts.sender || "NIDANYO^LIS" });
      this.session.send(reply).catch((e) => this.log(`order reply not delivered: ${e.message}`));
    }
    await this.sendResults(msg.results, raw);
  }

  // ── HL7 ──
  async onHl7(text) {
    const opts = this.cfg.options || {};
    const msg = hl7.parse(text);
    if (!msg) return this.log("unreadable HL7 message");
    if (msg.type.startsWith("ORU")) {
      const results = hl7.results(msg, opts);
      this.session.send(hl7.ack(msg, "AA"));
      await this.sendResults(results, text);
    } else if (msg.type.startsWith("QRY") || msg.type.startsWith("QBP")) {
      const sample = hl7.querySample(msg);
      const order = sample && this.cfg.direction === "bi" ? await this.lookup(sample) : null;
      this.log(`query ${sample || "?"} → ${order ? order.tests.map((t) => t.code).join(", ") : "no order"}`);
      if ((opts.queryReply || "orm") === "dsr") for (const m of hl7.buildDsr(msg, order)) this.session.send(m);
      else {
        this.session.send(hl7.ack(msg, "AA"));
        if (order) this.session.send(hl7.buildOrm(order, msg.version));
      }
    } else if (msg.type.startsWith("ACK")) {
      // analyzer accepted our order
    } else {
      this.session.send(hl7.ack(msg, "AA"));
    }
  }

  // ── batch orders ──
  async pollBatch() {
    if (this.batchBusy || !this.transport || !this.transport.connected) return;
    this.batchBusy = true;
    try {
      const r = await this.lis.batch(this.cfg.id);
      const orders = (r && r.orders) || [];
      const sent = [];
      for (const o of orders) {
        try {
          if (this.cfg.protocol === "hl7") this.session.send(hl7.buildOrm(o));
          else await this.session.send(astm.buildOrder(o, { reportType: "O", sender: (this.cfg.options || {}).sender || "NIDANYO^LIS" }));
          sent.push(o.sampleCode);
        } catch (e) {
          this.log(`order ${o.sampleCode} not delivered: ${e.message}`);
          break;
        }
      }
      if (sent.length) {
        this.stats.orders += sent.length;
        await this.lis.ack(this.cfg.id, sent);
        this.log(`sent ${sent.length} order(s): ${sent.join(", ")}`);
      }
    } catch (e) {
      this.log(`batch poll failed: ${e.message}`);
    } finally {
      this.batchBusy = false;
    }
  }
}

module.exports = { AnalyzerLink };
