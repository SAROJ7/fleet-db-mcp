import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "./config.js";
import type { Db } from "./lib/db.js";
import { registerEcho } from "./tools/echo.js";
import { registerDatabaseTools } from "./tools/database.js";
import { registerFleetTools } from "./tools/fleet.js";
import { registerServerInfo } from "./resources/server-info.js";
import { registerSchemaResource } from "./resources/schema.js";
import { registerAskDataPrompt } from "./prompts/ask-data.js";

// The DB is passed in so tests can supply their own.
export function createServer(db: Db) {
  const server = new McpServer(
    { name: config.name, version: config.version },
    {
      instructions:
        "Read-only fleet database (vehicles, drivers, service records). " +
        "Start with list_tables, and call describe_table before writing SQL for run_query. " +
        "Prefer COUNT/SUM/GROUP BY over fetching many raw rows. " +
        "For service-due questions, use vehicles_due_for_service instead of writing SQL.",
    },
  );

  registerEcho(server);
  registerDatabaseTools(server, db);
  registerFleetTools(server, db);
  registerServerInfo(server);
  registerSchemaResource(server, db);
  registerAskDataPrompt(server);

  return server;
}
