"use strict";
/**
 * Raw label printing (ZPL / TSPL) — no driver dialogs.
 *   { "type": "tcp", "host": "192.168.1.60", "port": 9100 }      network label printer
 *   { "type": "windows", "share": "\\\\localhost\\ZebraLabels" }   USB printer shared in Windows
 *   { "type": "file", "path": "C:\\nidanyo\\labels.prn" }          for testing
 */
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

function printRaw(p, data) {
  const buf = Buffer.from(data, "utf8");
  if (!p) return Promise.reject(new Error("printer not configured"));
  if (p.type === "tcp") {
    return new Promise((resolve, reject) => {
      const s = net.createConnection({ host: p.host, port: p.port || 9100 }, () => s.end(buf));
      s.setTimeout(10000, () => { s.destroy(); reject(new Error(`printer ${p.host} not answering`)); });
      s.on("error", (e) => reject(new Error(`printer ${p.host}: ${e.message}`)));
      s.on("close", (hadErr) => { if (!hadErr) resolve(); });
    });
  }
  if (p.type === "windows") {
    return new Promise((resolve, reject) => {
      const tmp = path.join(os.tmpdir(), `nidanyo-label-${Date.now()}.prn`);
      fs.writeFileSync(tmp, buf);
      execFile("cmd.exe", ["/c", "copy", "/b", tmp, p.share], { windowsHide: true }, (err, stdout, stderr) => {
        fs.unlink(tmp, () => {});
        if (err) reject(new Error(`copy to ${p.share} failed: ${(stderr || stdout || err.message).toString().trim()}`));
        else resolve();
      });
    });
  }
  if (p.type === "file") {
    fs.appendFileSync(p.path, buf);
    return Promise.resolve();
  }
  return Promise.reject(new Error(`unknown printer type “${p.type}”`));
}

module.exports = { printRaw };
