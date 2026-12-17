import { fileURLToPath } from "node:url";

// Central place to read environment variables.
export const config = {
  name: "my-mcp-server",
  version: "0.2.0",
  // Override with DB_PATH=/abs/path/to.db
  dbPath: process.env.DB_PATH ?? fileURLToPath(new URL("../data/fleet.db", import.meta.url)),
  // Hard cap on rows any query can return to the model.
  maxRows: Number(process.env.MAX_ROWS ?? 500),
  // How often subscribed resources are checked for changes, in ms.
  subscriptionPollMs: Number(process.env.SUBSCRIPTION_POLL_MS ?? 1000),
};
