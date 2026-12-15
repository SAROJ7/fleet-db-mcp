import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ok } from "../lib/result.js";

export function registerEcho(server: McpServer) {
  server.registerTool(
    "echo",
    {
      title: "Echo",
      description: "Echo back the given message. Useful for checking the connection works.",
      inputSchema: { message: z.string().describe("Text to echo back") },
      annotations: { readOnlyHint: true },
    },
    async ({ message }) => ok(message)
  );
}
