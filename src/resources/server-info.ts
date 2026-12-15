import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "../config.js";

export function registerServerInfo(server: McpServer) {
  server.registerResource(
    "server-info",
    "info://server",
    {
      title: "Server info",
      description: "Name, version and runtime details of this MCP server.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            { name: config.name, version: config.version, node: process.version },
            null,
            2
          ),
        },
      ],
    })
  );
}
