"use strict";
/**
 * HL7 v2.x over MLLP (<VT> message <FS><CR>).
 * Results: ORU^R01 → ACK.  Orders: ORM^O01 (pushed), answers to QRY^Q02
 * as ORM^O01 (generic) or DSR^Q03 (Mindray BS-series style).
 */
const { EventEmitter } = require("events");

const VT = 0x0b, FS = 0x1c, CR = 0x0d;

class MllpSession extends EventEmitter {
  constructor({ write, encoding = "utf8", log }) {
    super();
    this.writeRaw = write;
    this.encoding = encoding;
    this.log = log || (() => {});
    this.buf = Buffer.alloc(0);
  }
  feed(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const start = this.buf.indexOf(VT);
      if (start < 0) { this.buf = Buffer.alloc(0); return; }
      const end = this.buf.indexOf(FS, start);
      if (end < 0) { if (start > 0) this.buf = this.buf.subarray(start); return; }
      const text = this.buf.subarray(start + 1, end).toString(this.encoding);
      this.buf = this.buf.subarray(end + (this.buf[end + 1] === CR ? 2 : 1));
      if (text.trim()) this.emit("message", text);
    }
  }
  send(text) {
    this.writeRaw(Buffer.concat([Buffer.from([VT]), Buffer.from(text.replace(/\n/g, "\r"), this.encoding), Buffer.from([FS, CR])]));
  }
  reset() { this.buf = Buffer.alloc(0); }
}

function parse(text) {
  const segs = text.split(/\r\n|\r|\n/).filter((s) => s.trim());
  const msh = segs.find((s) => s.startsWith("MSH"));
  if (!msh) return null;
  const fs = msh[3];
  const enc = msh.slice(4, 8);
  const d = { field: fs, component: enc[0] || "^", repeat: enc[1] || "~", escape: enc[2] || "\\", sub: enc[3] || "&" };
  const segments = segs.map((s) => {
    const f = s.split(fs);
    // MSH-1 is the separator itself: shift so seg.f[n] === SEG-n for every segment
    if (f[0] === "MSH") f.splice(1, 0, fs);
    return { id: f[0], f };
  });
  const get = (seg, n, c = 1) => {
    const v = (seg && seg.f[n]) || "";
    return (v.split(d.repeat)[0].split(d.component)[c - 1] || "").trim();
  };
  const mshSeg = segments[0].id === "MSH" ? segments[0] : segments.find((s) => s.id === "MSH");
  return {
    d,
    segments,
    get,
    type: `${get(mshSeg, 9, 1)}^${get(mshSeg, 9, 2)}`,
    controlId: get(mshSeg, 10),
    version: get(mshSeg, 12) || "2.3.1",
    sendingApp: get(mshSeg, 3),
    sendingFacility: get(mshSeg, 4),
  };
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function hl7Time(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(String(s || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
let seq = 0;
const nextId = () => `NID${Date.now()}${(seq++ % 1000).toString().padStart(3, "0")}`;
const clean = (s) => String(s || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[|^~\\&]/g, " ").trim();

function msh(type, msg, version) {
  return `MSH|^~\\&|NIDANYO|LIS|${msg ? clean(msg.sendingApp) : ""}|${msg ? clean(msg.sendingFacility) : ""}|${stamp()}||${type}|${nextId()}|P|${version || (msg && msg.version) || "2.3.1"}||||||ASCII`;
}

function ack(msg, code = "AA", text = "") {
  const t = msg.type.split("^")[1] || "";
  return [msh(`ACK^${t}`, msg), `MSA|${code}|${msg.controlId}|${clean(text)}`].join("\r");
}

/**
 * Results from ORU^R01.
 * options: sampleIdField "OBR-3" (default) | "OBR-2" | "PID-3" | "SPM-2";
 *          testCodeComponent (OBX-3 component, default 1)
 */
function results(msg, options = {}) {
  const out = [];
  const where = String(options.sampleIdField || "OBR-3").toUpperCase();
  const comp = Number(options.testCodeComponent || 1);
  let sample = null;
  const pid = msg.segments.find((s) => s.id === "PID");
  for (const s of msg.segments) {
    if (s.id === "OBR" || s.id === "SPM") {
      const pick = where === "OBR-2" ? msg.get(s, 2) : where === "PID-3" ? msg.get(pid, 3) : where === "SPM-2" && s.id === "SPM" ? msg.get(s, 2) : s.id === "OBR" ? msg.get(s, 3) || msg.get(s, 2) : null;
      if (pick) sample = pick;
    } else if (s.id === "OBX") {
      const vtype = msg.get(s, 2);
      if (["ED", "RP"].includes(vtype)) continue; // histograms, scattergrams
      const code = msg.get(s, 3, comp) || msg.get(s, 3, 1);
      const value = (s.f[5] || "").split(msg.d.repeat)[0].split(msg.d.component)[0].trim();
      if (!sample || !code || value === "") continue;
      out.push({
        sampleCode: sample,
        analyzerCode: code,
        value,
        unit: msg.get(s, 6) || null,
        flags: msg.get(s, 8) || null,
        status: (msg.get(s, 11) || "F").toUpperCase(),
        measuredAt: hl7Time(msg.get(s, 14)),
      });
    }
  }
  return out;
}

/** Sample barcode asked for in QRY^Q02 (QRD-8) or QBP (QPD-3). */
function querySample(msg) {
  const qrd = msg.segments.find((s) => s.id === "QRD");
  if (qrd) return msg.get(qrd, 8) || null;
  const qpd = msg.segments.find((s) => s.id === "QPD");
  if (qpd) return msg.get(qpd, 3) || null;
  return null;
}

function patientName(order) {
  const n = clean(order.patient.name).split(/\s+/).filter(Boolean);
  return n.length > 1 ? `${n[n.length - 1]}^${n.slice(0, -1).join(" ")}` : n[0] || "";
}

/** ORM^O01 for one tube — one OBR per test. */
function buildOrm(order, version) {
  const t = stamp();
  const dob = order.patient.birthYear ? `${order.patient.birthYear}0101` : "";
  const segs = [msh("ORM^O01", null, version), `PID|1||${clean(order.patient.code)}||${patientName(order)}||${dob}|${order.patient.sex || "U"}`, `ORC|NW|${clean(order.sampleCode)}|||||||${t}`];
  order.tests.forEach((x, i) => {
    segs.push(`OBR|${i + 1}|${clean(order.sampleCode)}|${clean(order.sampleCode)}|${clean(x.code)}^${clean(x.name)}|${order.priority === "S" ? "S" : "R"}|${t}|${order.collectedAt ? stamp(new Date(order.collectedAt)) : ""}|||||||${t}|${clean(order.sampleType)}`);
  });
  return segs.join("\r");
}

/** Mindray BS-series answer to QRY^Q02: QCK^Q02 then DSR^Q03 (verify positions during commissioning). */
function buildDsr(msg, order) {
  const t = stamp();
  const qck = [msh("QCK^Q02", msg), `MSA|AA|${msg.controlId}|Message accepted|||0`, "ERR|0", `QAK|SR|${order ? "OK" : "NF"}`].join("\r");
  if (!order) return [qck];
  const dsp = [];
  const put = (i, v) => dsp.push(`DSP|${i}||${v}|||`);
  put(1, clean(order.patient.code));
  put(2, "");
  put(3, clean(order.patient.name));
  put(4, order.patient.birthYear ? `${order.patient.birthYear}0101000000` : "");
  put(5, order.patient.sex || "O");
  for (let i = 6; i <= 20; i++) put(i, "");
  put(21, clean(order.sampleCode));
  put(22, clean(order.sampleCode));
  put(23, order.collectedAt ? stamp(new Date(order.collectedAt)) : t);
  put(24, order.priority === "S" ? "Y" : "N");
  put(25, "");
  put(26, clean(order.sampleType) || "serum");
  put(27, "");
  put(28, "");
  order.tests.forEach((x, i) => put(29 + i, `${clean(x.code)}^${clean(x.name)}^^`));
  const dsr = [msh("DSR^Q03", msg), `MSA|AA|${msg.controlId}|Message accepted|||0`, "ERR|0", "QAK|SR|OK", `QRD|${t}|R|D|1|||RD||OTH|||T`, `QRF||||||RCT|COR|ALL||`, ...dsp, "DSC||"].join("\r");
  return [qck, dsr];
}

module.exports = { MllpSession, parse, ack, results, querySample, buildOrm, buildDsr, stamp };
