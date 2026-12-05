"use strict";
/**
 * ASTM E1381 (LIS01-A2) low-level protocol + ASTM E1394 (LIS2-A2) records.
 *
 * E1381: ENQ/ACK handshake, frames  <STX> FN text <ETB|ETX> C1 C2 <CR><LF>,
 * frame numbers 1..7,0, modulo-256 checksum, NAK retransmission (max 6),
 * 15 s reply timeout, 30 s receive timeout, contention (the instrument wins).
 */
const { EventEmitter } = require("events");

const ENQ = 0x05, ACK = 0x06, NAK = 0x15, EOT = 0x04, STX = 0x02, ETX = 0x03, ETB = 0x17, CR = 0x0d, LF = 0x0a;
const MAX_TEXT = 240;
const REPLY_TIMEOUT = 15000;
const RECEIVE_TIMEOUT = 30000;
const MAX_RETRIES = 6;

function checksum(bytes) {
  let s = 0;
  for (const b of bytes) s = (s + b) & 0xff;
  return s.toString(16).toUpperCase().padStart(2, "0");
}

/** Split records into E1381 frames (one record per frame, long ones continued with ETB). */
function buildFrames(records, encoding = "latin1") {
  const frames = [];
  let fn = 1;
  for (const rec of records) {
    const buf = Buffer.from(rec + "\r", encoding);
    for (let i = 0; i < buf.length; i += MAX_TEXT) {
      const chunk = buf.subarray(i, i + MAX_TEXT);
      const last = i + MAX_TEXT >= buf.length;
      const body = Buffer.concat([Buffer.from(String(fn), "ascii"), chunk, Buffer.from([last ? ETX : ETB])]);
      frames.push(Buffer.concat([Buffer.from([STX]), body, Buffer.from(checksum(body), "ascii"), Buffer.from([CR, LF])]));
      fn = (fn + 1) % 8;
    }
  }
  return frames;
}

class AstmSession extends EventEmitter {
  /**
   * @param {{ write: (b: Buffer) => void, encoding?: string, log?: (m: string) => void, checksum?: boolean }} o
   * Emits "message" (records: string[]) for each complete transmission (ENQ … EOT).
   */
  constructor(o) {
    super();
    this.write = o.write;
    this.encoding = o.encoding || "latin1";
    this.log = o.log || (() => {});
    this.verifyChecksum = o.checksum !== false;
    this.state = "idle"; // idle | receiving | enq_sent | frame_sent
    this.queue = [];
    this.frameBuf = null;
    this.rxText = "";
    this.rxRecords = [];
    this.lastFn = null;
    this.timer = null;
    this.pumpTimer = null;
    this.current = null; // { frames, i, retries, resolve, reject, enqTries }
  }

  /** Queue a message (array of record strings). Resolves when the receiver has ACKed every frame. */
  send(records) {
    return new Promise((resolve, reject) => {
      this.queue.push({ frames: buildFrames(records, this.encoding), records, i: 0, retries: 0, enqTries: 0, resolve, reject });
      this.schedulePump(10);
    });
  }

  reset(reason) {
    clearTimeout(this.timer);
    if (this.current) {
      this.current.reject(new Error(reason || "link reset"));
      this.current = null;
    }
    for (const q of this.queue) q.reject(new Error(reason || "link reset"));
    this.queue = [];
    this.state = "idle";
    this.frameBuf = null;
    this.rxText = "";
    this.rxRecords = [];
  }

  schedulePump(ms) {
    clearTimeout(this.pumpTimer);
    this.pumpTimer = setTimeout(() => this.pump(), ms);
  }

  pump() {
    if (this.state !== "idle" || this.current || this.queue.length === 0) return;
    this.current = this.queue.shift();
    this.sendEnq();
  }

  sendEnq() {
    this.state = "enq_sent";
    this.current.enqTries++;
    this.write(Buffer.from([ENQ]));
    this.arm(REPLY_TIMEOUT, () => {
      if (this.current && this.current.enqTries < MAX_RETRIES) {
        this.log("ASTM: no reply to ENQ, retrying");
        this.state = "idle";
        const c = this.current;
        this.current = null;
        this.queue.unshift(c);
        this.schedulePump(1000);
      } else this.failCurrent("no reply to ENQ");
    });
  }

  arm(ms, fn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(fn, ms);
  }

  failCurrent(reason) {
    clearTimeout(this.timer);
    this.write(Buffer.from([EOT]));
    const c = this.current;
    this.current = null;
    this.state = "idle";
    if (c) c.reject(new Error(reason));
    this.schedulePump(1000);
  }

  sendFrame() {
    const c = this.current;
    if (c.i >= c.frames.length) {
      clearTimeout(this.timer);
      this.write(Buffer.from([EOT]));
      this.current = null;
      this.state = "idle";
      c.resolve();
      this.schedulePump(200);
      return;
    }
    this.state = "frame_sent";
    this.write(c.frames[c.i]);
    this.arm(REPLY_TIMEOUT, () => this.failCurrent("no reply to frame"));
  }

  /** Feed bytes from the transport. */
  feed(buf) {
    for (const b of buf) this.byte(b);
  }

  byte(b) {
    switch (this.state) {
      case "idle":
        if (b === ENQ) this.startReceive();
        return;
      case "enq_sent":
        if (b === ACK) {
          this.current.i = 0;
          this.current.retries = 0;
          this.sendFrame();
        } else if (b === NAK) {
          // receiver busy: wait 10 s and try again
          clearTimeout(this.timer);
          this.state = "idle";
          const c = this.current;
          this.current = null;
          if (c.enqTries >= MAX_RETRIES) return c.reject(new Error("receiver kept refusing (NAK)"));
          this.queue.unshift(c);
          this.schedulePump(10000);
        } else if (b === ENQ) {
          // contention — the instrument has priority; we send again afterwards
          this.log("ASTM: contention, yielding to the instrument");
          clearTimeout(this.timer);
          const c = this.current;
          this.current = null;
          c.enqTries = 0;
          this.queue.unshift(c);
          this.startReceive();
        }
        return;
      case "frame_sent":
        if (b === ACK || b === EOT) {
          // EOT = receiver interrupt request; finish the message anyway
          this.current.i++;
          this.current.retries = 0;
          this.sendFrame();
        } else if (b === NAK) {
          if (++this.current.retries > MAX_RETRIES) return this.failCurrent("frame refused 6 times");
          this.sendFrame();
        }
        return;
      case "receiving":
        this.receiveByte(b);
        return;
    }
  }

  startReceive() {
    this.state = "receiving";
    this.frameBuf = null;
    this.rxText = "";
    this.rxRecords = [];
    this.lastFn = null;
    this.write(Buffer.from([ACK]));
    this.arm(RECEIVE_TIMEOUT, () => this.receiveTimeout());
  }

  receiveTimeout() {
    this.log("ASTM: receive timeout, discarding partial message");
    this.state = "idle";
    this.frameBuf = null;
    this.schedulePump(1000);
  }

  receiveByte(b) {
    if (this.frameBuf === null) {
      if (b === STX) this.frameBuf = [];
      else if (b === EOT) this.endReceive();
      else if (b === ENQ) this.write(Buffer.from([ACK])); // repeated ENQ after contention
      return;
    }
    this.frameBuf.push(b);
    const n = this.frameBuf.length;
    if (n >= 6 && this.frameBuf[n - 1] === LF && this.frameBuf[n - 2] === CR && (this.frameBuf[n - 5] === ETX || this.frameBuf[n - 5] === ETB)) {
      const frame = this.frameBuf;
      this.frameBuf = null;
      this.arm(RECEIVE_TIMEOUT, () => this.receiveTimeout());
      const body = frame.slice(0, n - 4); // FN … ETX/ETB
      const cs = String.fromCharCode(frame[n - 4], frame[n - 3]).toUpperCase();
      if (this.verifyChecksum && checksum(body) !== cs) {
        this.log(`ASTM: bad checksum (got ${cs}, want ${checksum(body)}) — NAK`);
        this.write(Buffer.from([NAK]));
        return;
      }
      const fn = body[0] - 0x30;
      if (this.lastFn !== null && fn === this.lastFn) {
        this.write(Buffer.from([ACK])); // duplicate (our ACK was lost): accept, ignore
        return;
      }
      this.lastFn = fn;
      this.rxText += Buffer.from(body.slice(1, body.length - 1)).toString(this.encoding);
      if (body[body.length - 1] === ETX || this.rxText.endsWith("\r")) {
        for (const r of this.rxText.split("\r")) if (r.trim()) this.rxRecords.push(r.replace(/^[\x00-\x1f]+/, ""));
        this.rxText = "";
      }
      this.write(Buffer.from([ACK]));
    }
  }

  endReceive() {
    clearTimeout(this.timer);
    if (this.rxText.trim()) this.rxRecords.push(this.rxText.trim());
    const records = this.rxRecords;
    this.rxRecords = [];
    this.rxText = "";
    this.state = "idle";
    if (records.length) this.emit("message", records);
    this.schedulePump(1000);
  }
}

// ── E1394 records ─────────────────────────────────────────────────────────

function delimitersOf(records) {
  const h = records.find((r) => r[0] === "H");
  if (h && h.length >= 5) return { field: h[1], repeat: h[2], component: h[3], escape: h[4] };
  return { field: "|", repeat: "\\", component: "^", escape: "&" };
}

function unescape(s, d) {
  if (!s || s.indexOf(d.escape) < 0) return s || "";
  const e = d.escape;
  return s
    .split(`${e}F${e}`).join(d.field)
    .split(`${e}S${e}`).join(d.component)
    .split(`${e}R${e}`).join(d.repeat)
    .split(`${e}E${e}`).join(e);
}

const comps = (s, d) => String(s || "").split(d.component).map((x) => unescape(x, d).trim());
const firstNonEmpty = (arr) => arr.find((x) => x) || "";

/** ASTM timestamp YYYYMMDDHHMMSS → ISO, or null. */
function astmTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(String(s || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function nowStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * Pull queries and results out of one transmission.
 * options: sampleIdField (O field number, default 3; 4 = instrument specimen ID),
 *          testCodeComponent (1-based component of R-3, default: 4th, else last non-empty)
 */
function parseMessage(records, options = {}) {
  const d = delimitersOf(records);
  const sampleField = Number(options.sampleIdField || 3) - 1;
  const codeComp = options.testCodeComponent ? Number(options.testCodeComponent) - 1 : null;
  const queries = [];
  const results = [];
  let sample = null;
  let patientId = null;
  for (const raw of records) {
    const f = raw.split(d.field);
    const type = (f[0] || "").replace(/[^A-Za-z]/g, "").toUpperCase()[0];
    if (type === "P") patientId = firstNonEmpty(comps(f[3], d)) || firstNonEmpty(comps(f[2], d)) || null;
    else if (type === "O") {
      sample = firstNonEmpty(comps(f[sampleField], d).slice(0, 1)) || firstNonEmpty(comps(f[2], d).slice(0, 1)) || firstNonEmpty(comps(f[3], d).slice(0, 1)) || null;
    } else if (type === "R") {
      const c = comps(f[2], d);
      const code = (codeComp != null ? c[codeComp] : c[3]) || [...c].reverse().find((x) => x) || "";
      const value = firstNonEmpty(comps(f[3], d));
      if (!sample || !code) continue;
      results.push({
        sampleCode: sample,
        analyzerCode: code,
        value,
        unit: comps(f[4], d)[0] || null,
        flags: comps(f[6], d)[0] || null,
        status: (comps(f[8], d)[0] || "F").toUpperCase(),
        measuredAt: astmTime(f[12]) || astmTime(f[11]),
      });
    } else if (type === "Q") {
      for (const rng of String(f[2] || "").split(d.repeat)) {
        const c = comps(rng, d);
        // patientID^specimenID^… — analyzers differ; take the first filled component after the first, else the first
        const id = firstNonEmpty(c.slice(1)) || c[0];
        if (id && id.toUpperCase() !== "ALL") queries.push({ sampleCode: id, raw });
      }
    }
  }
  return { delimiters: d, queries, results, patientId };
}

const ascii = (s) => String(s || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[|\\^&]/g, " ").trim();

/** Order message for one tube. reportType: "O" pushed order, "Q" answer to a query, "Y" no order. */
function buildOrder(order, { reportType = "O", sender = "NIDANYO^LIS", action = "N" } = {}) {
  const t = nowStamp();
  const name = ascii(order && order.patient && order.patient.name);
  const parts = name.split(/\s+/).filter(Boolean);
  const pname = parts.length > 1 ? `${parts[parts.length - 1]}^${parts.slice(0, -1).join(" ")}` : name;
  const dob = order && order.patient && order.patient.birthYear ? `${order.patient.birthYear}0101` : "";
  const records = [`H|\\^&|||${sender}|||||||P|1|${t}`];
  if (reportType === "Y" || !order) {
    records.push(`P|1`);
    records.push(`O|1|${ascii(order ? order.sampleCode : "")}|${"|".repeat(22)}Y`);
  } else {
    records.push(`P|1||${ascii(order.patient.code)}||${pname}||${dob}|${order.patient.sex || "U"}`);
    const tests = order.tests.map((x) => `^^^${ascii(x.code)}`).join("\\");
    const collected = order.collectedAt ? nowStamp(new Date(order.collectedAt)) : "";
    records.push(`O|1|${ascii(order.sampleCode)}||${tests}|${order.priority || "R"}|${t}|${collected}||||${action}||||${ascii(order.sampleType)}||||||||||${reportType}`);
  }
  records.push("L|1|N");
  return records;
}

module.exports = { AstmSession, buildFrames, checksum, parseMessage, buildOrder, nowStamp, astmTime, ENQ, ACK, NAK, EOT, STX, ETX, ETB };
