import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export const ok = (text: string): CallToolResult => ({
  content: [{ type: "text", text }],
});

export const json = (data: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

// Return errors as results (not throws) so the model can read them and retry.
export const fail = (message: string): CallToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});
