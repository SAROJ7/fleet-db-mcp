import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SubscribeRequestSchema, UnsubscribeRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createHash } from "node:crypto";
import { dataVersion, type Db } from "../lib/db.js";
import { log } from "../lib/logger.js";

/** Returns a resource's current contents as text, or undefined if it doesn't exist (yet). */
export type ResourceReader = (uri: string) => string | undefined;

/**
 * Resource subscriptions (resources/subscribe, resources/unsubscribe and
 * notifications/resources/updated). The SDK only sends the notification; tracking
 * who watches what and noticing changes is up to the server.
 *
 * How changes are noticed: the server's own connection is read-only, so every change
 * comes from another process. SQLite bumps `PRAGMA data_version` when another
 * connection commits, so we poll that cheap number and only re-read the watched
 * resources when it moves. A notification is sent only if a resource's contents
 * actually changed, compared by hash.
 *
 * Requires `resources: { subscribe: true }` in the server's capabilities.
 */
export function enableSubscriptions(server: McpServer, db: Db, read: ResourceReader, pollMs: number) {
  const watched = new Map<string, string | undefined>(); // uri -> hash of last-seen contents
  let lastVersion = dataVersion(db);
  let timer: ReturnType<typeof setInterval> | undefined;
  let checking = false;

  const hashOf = (uri: string) => {
    const text = read(uri);
    return text === undefined ? undefined : createHash("sha256").update(text).digest("hex");
  };

  const check = async () => {
    if (checking) return; // a slow check must not overlap the next tick
    checking = true;
    try {
      const version = dataVersion(db);
      if (version === lastVersion) return;
      lastVersion = version;
      for (const [uri, before] of watched) {
        const after = hashOf(uri);
        if (after === before) continue;
        watched.set(uri, after);
        log(`resource changed, notifying: ${uri}`);
        await server.server.sendResourceUpdated({ uri });
      }
    } catch (err) {
      log("subscription check failed:", err);
    } finally {
      checking = false;
    }
  };

  const start = () => {
    if (timer) return;
    lastVersion = dataVersion(db);
    timer = setInterval(() => void check(), pollMs);
    timer.unref(); // never keep the process alive just for polling
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };

  server.server.setRequestHandler(SubscribeRequestSchema, async ({ params }) => {
    watched.set(params.uri, hashOf(params.uri));
    log(`subscribed: ${params.uri}`);
    start();
    return {};
  });

  server.server.setRequestHandler(UnsubscribeRequestSchema, async ({ params }) => {
    watched.delete(params.uri);
    log(`unsubscribed: ${params.uri}`);
    if (watched.size === 0) stop();
    return {};
  });

  // Stop polling when the session ends, keeping any existing close handler.
  const previousOnClose = server.server.onclose;
  server.server.onclose = () => {
    stop();
    watched.clear();
    previousOnClose?.();
  };
}
