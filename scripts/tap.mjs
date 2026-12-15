#!/usr/bin/env node
// MCP traffic tap: sits between a client and a stdio MCP server, forwards every
// byte unchanged, and appends each message to a JSONL log for inspection.
//
// Usage:  node scripts/tap.mjs <server command> [args...]
//   e.g.  node scripts/tap.mjs node build/index.js
// Log:    MCP_TAP_LOG=/path/to/file.jsonl (default: logs/mcp-traffic.jsonl)
// Each log line: {"t":"<ISO time>","dir":"client->server"|"server->client"|"server-stderr"|"tap","msg":...}
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  process.stderr.write("usage: node scripts/tap.mjs <server command> [args...]\n");
  process.exit(2);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const logPath = process.env.MCP_TAP_LOG ?? resolve(root, "logs/mcp-traffic.jsonl");
mkdirSync(dirname(logPath), { recursive: true });

const log = (dir, msg) => {
  try {
    appendFileSync(logPath, JSON.stringify({ t: new Date().toISOString(), dir, msg }) + "\n");
  } catch {
    // Never let logging break the protocol stream.
  }
};

// Splits a byte stream into lines for logging only; forwarding is done separately.
const lineLogger = (dir) => {
  let buf = "";
  return (chunk) => {
    buf += chunk.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { msg = { unparsed: line }; }
      log(dir, msg);
    }
  };
};

const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env });
log("tap", { event: "start", command: [cmd, ...args], pid: child.pid });

const toServer = lineLogger("client->server");
process.stdin.on("data", (c) => { toServer(c); child.stdin.write(c); });
process.stdin.on("end", () => { log("tap", { event: "client closed stdin" }); child.stdin.end(); });

const toClient = lineLogger("server->client");
child.stdout.on("data", (c) => { toClient(c); process.stdout.write(c); });

child.stderr.on("data", (c) => {
  for (const line of c.toString("utf8").split("\n")) if (line.trim()) log("server-stderr", line);
  process.stderr.write(c);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => { log("tap", { event: `received ${sig}` }); child.kill(sig); });
}

child.on("error", (err) => { log("tap", { event: "spawn error", error: String(err) }); process.exit(1); });
child.on("exit", (code, signal) => {
  log("tap", { event: "server exited", code, signal });
  process.exit(code ?? (signal ? 1 : 0));
});
