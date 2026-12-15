import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { schemaSql, type Db } from "../lib/db.js";

export function registerSchemaResource(server: McpServer, db: Db) {
  server.registerResource(
    "database-schema",
    "schema://database",
    {
      title: "Database schema",
      description: "CREATE statements for every table and index in the database.",
      mimeType: "text/plain",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/plain", text: schemaSql(db) }] })
  );
}
