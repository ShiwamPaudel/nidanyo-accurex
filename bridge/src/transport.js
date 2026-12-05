"use strict";
/** Byte links to an analyzer: TCP client, TCP server, RS-232 serial. Emit "data", "up", "down". */
const net = require("net");
const { EventEmitter } = require("events");

const RECONNECT_MS = 5000;

class TcpClient extends EventEmitter {
  constructor({ host, port, log }) {
    super();
    Object.assign(this, { host, port, log, sock: null, stopped: false, connected: false, error: null });
  }
  describe() { return `tcp ${this.host}:${this.port}`; }
  start() {
    if (this.stopped) return;
    const s = net.createConnection({ host: this.host, port: this.port });
    this.sock = s;
    s.setKeepAlive(true, 15000);
    s.on("connect", () => { this.connected = true; this.error = null; this.log(`connected to ${this.host}:${this.port}`); this.emit("up"); });
    s.on("data", (b) => this.emit("data", b));
    s.on("error", (e) => { this.error = e.message; });
    s.on("close", () => {
      const was = this.connected;
      this.connected = false;
      this.sock = null;
      if (was) this.log(`disconnected from ${this.host}:${this.port}`);
      this.emit("down", this.error);
      if (!this.stopped) setTimeout(() => this.start(), RECONNECT_MS);
    });
  }
  write(b) { if (this.sock && this.connected) this.sock.write(b); }
  stop() { this.stopped = true; if (this.sock) this.sock.destroy(); }
}

class TcpServer extends EventEmitter {
  constructor({ port, log }) {
    super();
    Object.assign(this, { port, log, server: null, sock: null, connected: false, error: null, stopped: false });
  }
  describe() { return `listening on :${this.port}`; }
  start() {
    this.server = net.createServer((s) => {
      if (this.sock) this.sock.destroy(); // one analyzer per port: the newest connection wins
      this.sock = s;
      this.connected = true;
      this.error = null;
      s.setKeepAlive(true, 15000);
      this.log(`analyzer connected from ${s.remoteAddress}`);
      this.emit("up");
      s.on("data", (b) => this.emit("data", b));
      s.on("error", (e) => { this.error = e.message; });
      s.on("close", () => {
        if (this.sock === s) { this.sock = null; this.connected = false; this.log("analyzer disconnected"); this.emit("down", this.error); }
      });
    });
    this.server.on("error", (e) => {
      this.error = e.code === "EADDRINUSE" ? `port ${this.port} is already in use` : e.message;
      this.log(`listen error: ${this.error}`);
      this.emit("down", this.error);
      if (!this.stopped) setTimeout(() => { if (!this.stopped) this.server.listen(this.port); }, RECONNECT_MS * 2);
    });
    this.server.listen(this.port, () => this.log(`waiting for the analyzer on port ${this.port}`));
  }
  write(b) { if (this.sock) this.sock.write(b); }
  stop() { this.stopped = true; if (this.sock) this.sock.destroy(); if (this.server) this.server.close(); }
}

class Serial extends EventEmitter {
  constructor({ path, baudRate, options, log }) {
    super();
    Object.assign(this, { path, baudRate: baudRate || 9600, options: options || {}, log, port: null, connected: false, error: null, stopped: false });
  }
  describe() { return `${this.path} @ ${this.baudRate}`; }
  start() {
    if (this.stopped) return;
    let SerialPort;
    try {
      ({ SerialPort } = require("serialport"));
    } catch {
      this.error = "serial support not installed — run `npm install serialport` in the bridge folder";
      this.log(this.error);
      this.emit("down", this.error);
      return;
    }
    const p = new SerialPort({
      path: this.path,
      baudRate: this.baudRate,
      dataBits: this.options.dataBits || 8,
      stopBits: this.options.stopBits || 1,
      parity: this.options.parity || "none",
      autoOpen: false,
    });
    this.port = p;
    p.on("data", (b) => this.emit("data", b));
    p.on("error", (e) => { this.error = e.message; });
    p.on("close", () => {
      this.connected = false;
      this.emit("down", this.error);
      if (!this.stopped) setTimeout(() => this.start(), RECONNECT_MS);
    });
    p.open((err) => {
      if (err) {
        this.error = err.message;
        this.log(`cannot open ${this.path}: ${err.message}`);
        this.emit("down", this.error);
        if (!this.stopped) setTimeout(() => this.start(), RECONNECT_MS * 2);
        return;
      }
      this.connected = true;
      this.error = null;
      this.log(`opened ${this.path} at ${this.baudRate} baud`);
      this.emit("up");
    });
  }
  write(b) { if (this.port && this.connected) this.port.write(b); }
  stop() { this.stopped = true; if (this.port && this.port.isOpen) this.port.close(); }
}

function createTransport(a, log) {
  if (a.transport === "serial") return new Serial({ path: a.serialPort, baudRate: a.baudRate, options: a.options, log });
  if (a.transport === "tcp_server") return new TcpServer({ port: a.port, log });
  return new TcpClient({ host: a.host, port: a.port, log });
}

module.exports = { createTransport, TcpClient, TcpServer, Serial };
