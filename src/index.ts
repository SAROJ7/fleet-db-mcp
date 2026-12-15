#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { config } from "./config.js";
import { openDb } from "./lib/db.js";
import { log } from "./lib/logger.js";

async function main() {
  const db = openDb(config.dbPath);
  const server = createServer(db);
  await server.connect(new StdioServerTransport());
  log(`${config.name} v${config.version} running on stdio (db: ${config.dbPath})`);

  const shutdown = () => { db.close(); process.exit(0); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  log("Fatal error:", err);
  process.exit(1);
});
