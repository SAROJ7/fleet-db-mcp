// IMPORTANT: stdio servers use stdout for the protocol. Always log to stderr.
export const log = (...args: unknown[]) => console.error("[mcp]", ...args);
