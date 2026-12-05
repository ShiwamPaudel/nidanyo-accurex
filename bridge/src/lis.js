"use strict";
/**
 * HTTPS client for the Nidanyo LIS interface API. Results that cannot be
 * delivered (internet down, server error) are queued on disk and retried,
 * so nothing an analyzer sends is lost.
 */
const fs = require("fs");
const path = require("path");

class LisClient {
  constructor({ server, key, dataDir, log }) {
    this.base = String(server || "").replace(/\/+$/, "") + "/api/interface/v1";
    this.key = key;
    this.log = log;
    this.queueFile = path.join(dataDir, "queue.jsonl");
    this.rejectFile = path.join(dataDir, "rejected.jsonl");
    this.online = false;
    this.lastError = null;
    this.flushing = false;
  }

  async request(method, p, body, timeoutMs = 20000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(this.base + p, {
        method,
        headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json", "user-agent": "nidanyo-bridge" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
      });
      const text = await r.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { error: text.slice(0, 200) }; }
      this.online = true;
      if (!r.ok) {
        const err = new Error((data && data.error) || `HTTP ${r.status}`);
        err.status = r.status;
        throw err;
      }
      this.lastError = null;
      return data;
    } catch (e) {
      if (e.name === "AbortError" || !e.status) { this.online = false; this.lastError = e.name === "AbortError" ? "server timeout" : e.message; }
      else this.lastError = e.message;
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  config() { return this.request("GET", "/config"); }
  heartbeat(body) { return this.request("POST", "/heartbeat", body); }
  query(analyzerId, sample) { return this.request("GET", `/orders?analyzerId=${encodeURIComponent(analyzerId)}&sample=${encodeURIComponent(sample)}`); }
  batch(analyzerId) { return this.request("GET", `/orders?analyzerId=${encodeURIComponent(analyzerId)}`); }
  ack(analyzerId, sampleCodes) { return this.request("POST", "/orders/ack", { analyzerId, sampleCodes }); }

  /** Deliver results now, or queue them. */
  async results(payload) {
    try {
      return await this.request("POST", "/results", payload, 60000);
    } catch (e) {
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) {
        this.log(`results refused by server (${e.message}) — saved to rejected.jsonl`);
        fs.appendFileSync(this.rejectFile, JSON.stringify({ at: new Date().toISOString(), error: e.message, payload }) + "\n");
        return null;
      }
      this.log(`server unreachable (${e.message}) — results queued, will retry`);
      fs.appendFileSync(this.queueFile, JSON.stringify(payload) + "\n");
      return null;
    }
  }

  queued() {
    try { return fs.readFileSync(this.queueFile, "utf8").split("\n").filter(Boolean).length; } catch { return 0; }
  }

  /** Send queued results in order; stop at the first failure. */
  async flush() {
    if (this.flushing) return;
    let lines;
    try { lines = fs.readFileSync(this.queueFile, "utf8").split("\n").filter(Boolean); } catch { return; }
    if (lines.length === 0) return;
    this.flushing = true;
    let sent = 0;
    try {
      for (const line of lines) {
        let payload;
        try { payload = JSON.parse(line); } catch { sent++; continue; }
        try {
          await this.request("POST", "/results", payload, 60000);
          sent++;
        } catch (e) {
          if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) {
            fs.appendFileSync(this.rejectFile, JSON.stringify({ at: new Date().toISOString(), error: e.message, payload }) + "\n");
            sent++;
            continue;
          }
          break;
        }
      }
    } finally {
      const rest = lines.slice(sent);
      fs.writeFileSync(this.queueFile, rest.length ? rest.join("\n") + "\n" : "");
      if (sent) this.log(`delivered ${sent} queued message${sent === 1 ? "" : "s"}${rest.length ? `, ${rest.length} still waiting` : ""}`);
      this.flushing = false;
    }
  }
}

module.exports = { LisClient };
