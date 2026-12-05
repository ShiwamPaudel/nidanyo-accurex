"use strict";
/**
 * Nidanyo Bridge — runs on the lab PC the analyzers and label printers are
 * connected to. Talks ASTM / HL7 to the instruments and HTTPS to the LIS.
 *
 *   node src/index.js [path/to/config.json]
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { LisClient } = require("./lis");
const { AnalyzerLink } = require("./link");
const { printRaw } = require("./printer");

const VERSION = require("../package.json").version;
const configPath = path.resolve(process.argv[2] || path.join(__dirname, "..", "config.json"));
if (!fs.existsSync(configPath)) {
  console.error(`Config not found: ${configPath}\nCopy config.example.json to config.json and fill in the server address and bridge key.`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const dataDir = path.resolve(path.dirname(configPath), config.dataDir || "data");
fs.mkdirSync(path.join(dataDir, "logs"), { recursive: true });

function log(msg) {
  const now = new Date();
  const line = `${now.toISOString()} ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(dataDir, "logs", `bridge-${now.toISOString().slice(0, 10)}.log`), line + "\n");
  } catch {
    /* ignore */
  }
}

if (!config.server || !/^nbk_/.test(config.key || "")) {
  log("config.json needs \"server\" (e.g. https://lab.example.com) and \"key\" (nbk_…) from Analyzers & Interface → Register bridge");
  process.exit(1);
}

const lis = new LisClient({ server: config.server, key: config.key, dataDir, log });
const links = new Map(); // analyzerId -> AnalyzerLink
let serverConfig = null;
let pollSeconds = 20;

async function loadConfig() {
  try {
    const c = await lis.config();
    if (!serverConfig) log(`connected to ${config.server} as bridge “${c.bridge.name}” (${c.lab || "lab"}) — ${c.analyzers.length} analyzer(s)`);
    serverConfig = c;
    pollSeconds = c.pollSeconds || 20;
    reconcile(c.analyzers);
  } catch (e) {
    if (e.status === 401) log("the server refused the bridge key — issue a new key in Analyzers & Interface and update config.json");
    else log(`cannot reach the LIS: ${e.message}`);
  }
}

function reconcile(analyzers) {
  const want = new Map(analyzers.map((a) => [a.id, { ...a, pollSeconds }]));
  for (const [id, link] of links) {
    const next = want.get(id);
    if (!next) { link.log("removed from this bridge — stopping"); link.stop(); links.delete(id); continue; }
    const fresh = new AnalyzerLink(next, lis, log);
    if (fresh.key() !== link.key()) { link.log("settings changed — restarting link"); link.stop(); links.delete(id); }
    else link.cfg = next; // codes / names may change without a restart
  }
  for (const [id, a] of want) {
    if (links.has(id)) continue;
    if ((a.transport === "serial" && !a.serialPort) || (a.transport !== "serial" && !a.port)) { log(`[${a.name}] connection not configured yet — skipped`); continue; }
    const link = new AnalyzerLink(a, lis, log);
    links.set(id, link);
    link.start();
  }
}

async function heartbeat() {
  try {
    await lis.heartbeat({ version: VERSION, hostname: os.hostname(), analyzers: [...links.values()].map((l) => l.status()), queued: lis.queued() });
  } catch {
    /* lis.lastError holds the reason */
  }
}

// ── Local HTTP: status + label printing for browsers on this PC ───────────

const allowed = new Set([...(config.allowedOrigins || []), String(config.server).replace(/\/+$/, ""), "http://localhost:3000", "http://localhost:3100"]);

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && (allowed.has(origin) || config.allowAnyOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  // Chrome Private Network Access: let the https LIS page reach this local service
  if (req.headers["access-control-request-private-network"]) res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const local = http.createServer((req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/status") {
    return send(res, 200, {
      ok: true,
      version: VERSION,
      hostname: os.hostname(),
      server: config.server,
      lisOnline: lis.online,
      lisError: lis.lastError,
      queued: lis.queued(),
      printers: Object.fromEntries(Object.entries(config.printers || {}).map(([k, p]) => [k, { type: p.type, target: p.host || p.share || p.path }])),
      analyzers: [...links.values()].map((l) => ({ name: l.cfg.name, protocol: l.cfg.protocol, link: l.transport && l.transport.describe(), ...l.status(), ...l.stats })),
    });
  }
  if (req.method === "POST" && url.pathname === "/print") {
    const origin = req.headers.origin;
    if (origin && !allowed.has(origin) && !config.allowAnyOrigin) return send(res, 403, { ok: false, error: `origin ${origin} not allowed — add it to allowedOrigins` });
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 2_000_000) req.destroy(); });
    req.on("end", async () => {
      try {
        const j = JSON.parse(body || "{}");
        const name = j.printer || config.defaultPrinter || Object.keys(config.printers || {})[0];
        const p = (config.printers || {})[name];
        if (!p) return send(res, 404, { ok: false, error: `printer “${name}” is not in the bridge config` });
        if (typeof j.data !== "string" || !j.data) return send(res, 400, { ok: false, error: "nothing to print" });
        await printRaw(p, j.data);
        log(`printed ${j.language || "raw"} job (${j.data.length} bytes) on ${name}`);
        send(res, 200, { ok: true, printer: name });
      } catch (e) {
        log(`print failed: ${e.message}`);
        send(res, 500, { ok: false, error: e.message });
      }
    });
    return;
  }
  send(res, 404, { ok: false, error: "not found" });
});

const localPort = config.localPort || 9750;
local.on("error", (e) => log(`local service on 127.0.0.1:${localPort} failed: ${e.message}`));
local.listen(localPort, "127.0.0.1", () => log(`Nidanyo Bridge ${VERSION} — local print/status service on http://127.0.0.1:${localPort}`));

// ── Main loop ─────────────────────────────────────────────────────────────

(async () => {
  await loadConfig();
  await heartbeat();
  setInterval(loadConfig, 60_000);
  setInterval(heartbeat, 30_000);
  setInterval(() => lis.flush().catch(() => {}), 15_000);
})();

function shutdown() {
  log("stopping");
  for (const l of links.values()) l.stop();
  local.close();
  setTimeout(() => process.exit(0), 300);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("uncaughtException", (e) => log(`unexpected error: ${e.stack || e.message}`));
process.on("unhandledRejection", (e) => log(`unexpected rejection: ${e && e.stack ? e.stack : e}`));
