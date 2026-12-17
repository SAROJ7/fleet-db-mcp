import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";

/** How long a human gets to answer before we fall back to the truncated result. */
export const ELICIT_TIMEOUT_MS = 120_000;

export type LargeResultChoice =
  | { kind: "limit"; limit: number }                  // user picked how many rows
  | { kind: "stopped"; action: "decline" | "cancel" } // user said no / closed the dialog
  | { kind: "unavailable"; reason: string };          // no elicitation: caller falls back

/**
 * Ask the human what to do when a query matches more rows than `limit`.
 * Client primitive: server -> client `elicitation/create`, sent while the
 * tools/call is still in progress (relatedRequestId ties it to that call,
 * which matters on Streamable HTTP).
 */
export async function askAboutLargeResult(
  server: McpServer,
  opts: { total: string; limit: number; maxRows: number; requestId: RequestId },
): Promise<LargeResultChoice> {
  // 1. Feature detection, like `if ("geolocation" in navigator)`.
  if (!server.server.getClientCapabilities()?.elicitation?.form) {
    return { kind: "unavailable", reason: "client does not support elicitation" };
  }

  const choices = [{ const: "first", title: `Show the first ${opts.limit} rows` }];
  if (opts.maxRows > opts.limit) choices.push({ const: "max", title: `Show up to ${opts.maxRows} rows` });

  try {
    // 2. Send the form. The SDK validates the reply against requestedSchema.
    const res = await server.server.elicitInput(
      {
        mode: "form",
        message: `This query matched ${opts.total} rows, but only ${opts.limit} will be returned. How should I proceed?`,
        requestedSchema: {
          type: "object",
          properties: { choice: { type: "string", title: "Rows to return", oneOf: choices } },
          required: ["choice"],
        },
      },
      { relatedRequestId: opts.requestId, timeout: ELICIT_TIMEOUT_MS },
    );

    // 3. Handle all three outcomes: submitted, refused, dismissed.
    if (res.action !== "accept") return { kind: "stopped", action: res.action };
    return { kind: "limit", limit: res.content?.choice === "max" ? opts.maxRows : opts.limit };
  } catch (err) {
    // Timeout, transport error or invalid reply: never block the tool on the dialog.
    return { kind: "unavailable", reason: (err as Error).message };
  }
}
