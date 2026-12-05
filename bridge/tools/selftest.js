#!/usr/bin/env node
"use strict";
/** Protocol self-test: two ASTM sessions wired back to back, plus HL7 framing. */
const assert = require("assert");
const astm = require("../src/astm");
const hl7 = require("../src/hl7");

async function astmLoopback({ corrupt = false } = {}) {
  let a, b;
  let broke = false;
  a = new astm.AstmSession({ write: (buf) => setImmediate(() => b.feed(buf)) });
  b = new astm.AstmSession({
    write: (buf) => setImmediate(() => {
      a.feed(buf);
    }),
  });
  if (corrupt) {
    // flip a byte in the first frame once → receiver must NAK and sender retransmit
    const orig = a.write;
    a.write = (buf) => {
      if (!broke && buf[0] === astm.STX) { broke = true; const c = Buffer.from(buf); c[3] ^= 0x20; return orig(c); }
      return orig(buf);
    };
  }
  const got = new Promise((res) => b.once("message", res));
  const long = "R|1|^^^GLU|" + "9".repeat(400) + "|mmol/L||N||F";
  await a.send(["H|\\^&|||T", "P|1", "O|1|S-1||^^^GLU", long, "L|1|N"]);
  const records = await got;
  assert.strictEqual(records.length, 5);
  assert.strictEqual(records[3], long, "long record reassembled across ETB frames");
  if (corrupt) assert.ok(broke, "corruption injected");
}

(async () => {
  await astmLoopback();
  console.log("✓ ASTM send/receive with multi-frame record");
  await astmLoopback({ corrupt: true });
  console.log("✓ ASTM checksum error → NAK → retransmit");

  const p = astm.parseMessage(["H|\\^&", "O|1|S-9^1^5||^^^GLU\\^^^CREA", "R|1|^^^GLU|5.1|mmol/L||N||F", "R|2|^^^CREA|90|umol/L||H||F", "R|3|^^^K|x|||N||X"]);
  assert.strictEqual(p.results.length, 3);
  assert.strictEqual(p.results[0].sampleCode, "S-9");
  assert.strictEqual(p.results[1].flags, "H");
  console.log("✓ ASTM record parsing");

  const frames = [];
  const m = new hl7.MllpSession({ write: (b) => frames.push(b) });
  m.send("MSH|^~\\&|A|B|||20260101||ORU^R01|1|P|2.3.1\rOBR|1||S-2\rOBX|1|NM|GLU^Glucose||5.5|mmol/L||N|||F");
  const rx = new hl7.MllpSession({ write: () => {} });
  const msgs = [];
  rx.on("message", (t) => msgs.push(t));
  const all = Buffer.concat(frames);
  rx.feed(all.subarray(0, 10));
  rx.feed(all.subarray(10));
  assert.strictEqual(msgs.length, 1);
  const r = hl7.results(hl7.parse(msgs[0]));
  assert.deepStrictEqual([r[0].sampleCode, r[0].analyzerCode, r[0].value], ["S-2", "GLU", "5.5"]);
  console.log("✓ HL7 MLLP framing (split packets) and ORU parsing");
  console.log("All protocol tests passed.");
  process.exit(0);
})().catch((e) => { console.error("✗", e); process.exit(1); });
