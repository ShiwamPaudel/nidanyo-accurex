#!/usr/bin/env node
"use strict";
/**
 * Pretends to be an analyzer, for commissioning and demos without an instrument.
 *
 *   node tools/simulate-analyzer.js --listen 5100               (bridge transport: tcp_client → 127.0.0.1:5100)
 *   node tools/simulate-analyzer.js --connect 127.0.0.1:5100     (bridge transport: tcp_server on 5100)
 *   add --hl7 for HL7/MLLP instead of ASTM
 *
 * Commands (type them):
 *   scan S-000123              read a tube barcode → host query → run the ordered tests → send results
 *   result S-000123 GLU=5.4 CREA=88    send results directly (uni-directional analyzers)
 *   qc QC-L1 GLU=5.6           send a control result
 *   quit
 * Scripted:  --scan S-000123 [--exit]   run one tube and (optionally) exit when done
 */
const net = require("net");
const readline = require("readline");
const astm = require("../src/astm");
const hl7 = require("../src/hl7");

const args = process.argv.slice(2);
const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const useHl7 = args.includes("--hl7");
const name = arg("--name") || (useHl7 ? "SIM-HL7" : "SIM-ASTM");
const log = (m) => console.log(`${new Date().toLocaleTimeString()} ${m}`);

let sock = null;
let session = null;
const waiting = new Map(); // sample -> resolve(tests)

// conventional units (mg/dL, g/dL), as most labs in the region report
const ranges = { GLU: [75, 105, 0], CREA: [0.7, 1.1, 2], UREA: [18, 38, 0], CHOL: [150, 190, 0], TG: [70, 140, 0], HDL: [42, 58, 0], LDL: [70, 120, 0], ALT: [12, 35, 0], AST: [12, 32, 0], ALP: [60, 120, 0], TBIL: [0.4, 0.9, 2], DBIL: [0.1, 0.25, 2], ALB: [3.8, 4.8, 1], TP: [6.4, 7.8, 1], UA: [3.8, 6.5, 1], NA: [137, 144, 0], K: [3.7, 4.9, 1], CL: [99, 106, 0], CA: [8.8, 10.2, 1], HBA1C: [4.6, 5.6, 1], TSH: [0.8, 3.5, 2], FT3: [2.6, 3.9, 2], FT4: [0.95, 1.55, 2], T3: [0.9, 1.7, 2], T4: [6, 11, 1], VITD: [32, 70, 1], B12: [300, 800, 0], FERR: [40, 200, 0], HGB: [12.5, 15.5, 1], WBC: [4.5, 10, 1], PLT: [160, 380, 0], RBC: [4.3, 5.4, 2], HCT: [38, 46, 1] };
function fakeValue(code) {
  const [lo, hi, dec] = ranges[code.toUpperCase()] || [1, 10, 1];
  return (lo + (hi - lo) * (0.2 + Math.random() * 0.6)).toFixed(dec);
}

function attach(s) {
  sock = s;
  log(`connected (${useHl7 ? "HL7/MLLP" : "ASTM E1381"})`);
  if (useHl7) {
    session = new hl7.MllpSession({ write: (b) => s.write(b), log });
    session.on("message", (t) => {
      const m = hl7.parse(t);
      if (!m) return;
      log(`<< ${m.type}`);
      if (m.type.startsWith("ORM")) {
        const sample = m.get(m.segments.find((x) => x.id === "OBR"), 2);
        const tests = m.segments.filter((x) => x.id === "OBR").map((x) => m.get(x, 4));
        const w = waiting.get(sample); if (w) { waiting.delete(sample); w(tests); }
        session.send(hl7.ack(m));
      }
    });
  } else {
    session = new astm.AstmSession({ write: (b) => s.write(b), log: (m) => log(m) });
    session.on("message", (records) => {
      log(`<< ${records.map((r) => r.slice(0, 70)).join(" | ")}`);
      const d = { field: "|", component: "^", repeat: "\\" };
      for (const r of records) {
        if (r[0] !== "O") continue;
        const f = r.split(d.field);
        const sample = f[2].split(d.component)[0];
        const tests = f[4] ? f[4].split(d.repeat).map((t) => t.split(d.component)[3]).filter(Boolean) : [];
        const w = waiting.get(sample);
        if (w) { waiting.delete(sample); w(f[25] === "Y" ? [] : tests); }
        else if (tests.length) log(`order received for ${sample}: ${tests.join(", ")} (batch)`);
      }
    });
  }
  s.on("data", (b) => session.feed(b));
  s.on("close", () => { log("disconnected"); sock = null; });
  s.on("error", (e) => log(`socket error: ${e.message}`));
  const scan = arg("--scan");
  if (scan) setTimeout(() => runTube(scan).then(() => { if (args.includes("--exit")) setTimeout(() => process.exit(0), 1500); }), 500);
}

function query(sample) {
  return new Promise((resolve) => {
    waiting.set(sample, resolve);
    setTimeout(() => { if (waiting.has(sample)) { waiting.delete(sample); log(`no order received for ${sample} within 20 s`); resolve([]); } }, 20000);
    if (useHl7) {
      session.send([`MSH|^~\\&|${name}|SIM|||${hl7.stamp()}||QRY^Q02|Q${Date.now()}|P|2.3.1`, `QRD|${hl7.stamp()}|R|D|1|||RD|${sample}|OTH|||T`, `QRF|${name}|||||RCT|COR|ALL||`].join("\r"));
    } else {
      session.send([`H|\\^&|||${name}^1.0|||||||P|1|${astm.nowStamp()}`, `Q|1|^${sample}||^^^ALL||||||||O`, "L|1|N"]).catch((e) => log(`query not delivered: ${e.message}`));
    }
  });
}

async function sendResults(sample, values) {
  const entries = Object.entries(values);
  if (!entries.length) return log("nothing to send");
  log(`>> results ${sample}: ${entries.map(([k, v]) => `${k}=${v}`).join(" ")}`);
  if (useHl7) {
    const segs = [`MSH|^~\\&|${name}|SIM|||${hl7.stamp()}||ORU^R01|R${Date.now()}|P|2.3.1`, `PID|1||`, `OBR|1||${sample}|00001^Automated Count^99MRC`];
    entries.forEach(([k, v], i) => segs.push(`OBX|${i + 1}|NM|${k}^${k}^99MRC||${v}|||N|||F|||${hl7.stamp()}`));
    session.send(segs.join("\r"));
  } else {
    const recs = [`H|\\^&|||${name}^1.0|||||||P|1|${astm.nowStamp()}`, "P|1", `O|1|${sample}||${entries.map(([k]) => `^^^${k}`).join("\\")}|R||||||||||||||||||||F`];
    entries.forEach(([k, v], i) => recs.push(`R|${i + 1}|^^^${k}|${v}|||N||F||||${astm.nowStamp()}`));
    recs.push("L|1|N");
    await session.send(recs).catch((e) => log(`results not delivered: ${e.message}`));
  }
}

async function runTube(sample) {
  if (!session) return log("not connected");
  log(`barcode read: ${sample} — asking the LIS for its tests`);
  const tests = await query(sample);
  if (!tests.length) return log(`${sample}: no tests ordered for this analyzer`);
  log(`${sample}: running ${tests.join(", ")}`);
  await new Promise((r) => setTimeout(r, 1500));
  await sendResults(sample, Object.fromEntries(tests.map((t) => [t, fakeValue(t)])));
}

const parseVals = (parts) => Object.fromEntries(parts.map((p) => p.split("=")).filter((p) => p.length === 2));

if (arg("--connect")) {
  const [host, port] = arg("--connect").split(":");
  const go = () => { const s = net.createConnection({ host, port: Number(port) }, () => attach(s)); s.on("error", () => setTimeout(go, 3000)); };
  go();
} else {
  const port = Number(arg("--listen") || 5100);
  net.createServer(attach).listen(port, () => log(`${name} waiting for the bridge on port ${port}`));
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const [cmd, ...rest] = line.trim().split(/\s+/);
  if (cmd === "scan" && rest[0]) runTube(rest[0].toUpperCase());
  else if (cmd === "result" && rest[0]) sendResults(rest[0].toUpperCase(), parseVals(rest.slice(1)));
  else if (cmd === "qc" && rest[0]) sendResults(rest[0].toUpperCase(), parseVals(rest.slice(1)));
  else if (cmd === "quit" || cmd === "exit") process.exit(0);
  else if (cmd) log("commands: scan <barcode> | result <barcode> CODE=value … | qc <id> CODE=value … | quit");
});
