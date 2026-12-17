import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "./config.js";
import { schemaSql, type Db } from "./lib/db.js";
import { registerEcho } from "./tools/echo.js";
import { registerDatabaseTools } from "./tools/database.js";
import { registerFleetTools } from "./tools/fleet.js";
import { registerServerInfo } from "./resources/server-info.js";
import { registerSchemaResource } from "./resources/schema.js";
import { registerVehicleResource, vehicleSheetText, plateFromUri } from "./resources/vehicle.js";
import { enableSubscriptions } from "./resources/subscriptions.js";
import { registerAskDataPrompt } from "./prompts/ask-data.js";

export interface ServerOptions {
  /** How often to check subscribed resources for changes, in ms. */
  subscriptionPollMs?: number;
}

// The DB is passed in so tests can supply their own.
export function createServer(db: Db, options: ServerOptions = {}) {
  // `instructions` is sent in the initialize result; clients may pass it to the model as guidance.
  const server = new McpServer(
    { name: config.name, version: config.version },
    {
      instructions:
        "Read-only fleet database (vehicles, drivers, service records). " +
        "Start with list_tables, and call describe_table before writing SQL for run_query. " +
        "Prefer COUNT/SUM/GROUP BY over fetching many raw rows. " +
        "For service-due questions, use vehicles_due_for_service instead of writing SQL.",
      // Merged with the capabilities the SDK adds for registered tools, resources and prompts.
      capabilities: { resources: { subscribe: true } },
    },
  );

  registerEcho(server);
  registerDatabaseTools(server, db);
  registerFleetTools(server, db);
  registerServerInfo(server);
  registerSchemaResource(server, db);
  registerVehicleResource(server, db);
  registerAskDataPrompt(server);

  // Which resources can change, and how to read their current contents.
  const readForSubscription = (uri: string) => {
    if (uri === "schema://database") return schemaSql(db);
    const plate = plateFromUri(uri);
    return plate ? vehicleSheetText(db, plate) : undefined;
  };
  enableSubscriptions(server, db, readForSubscription, options.subscriptionPollMs ?? config.subscriptionPollMs);

  return server;
}
