// Subscribes to a resource on the BUILT server and prints every change notification.
// Usage: npm run build && npx tsx scripts/watch.ts [uri]   (default: vehicle://KA-05-IJ-7890)
// Set DB_PATH to watch a different database file. Stop with Ctrl+C.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { fileURLToPath } from "node:url";

const uri = process.argv[2] ?? "vehicle://KA-05-IJ-7890";
const entry = fileURLToPath(new URL("../build/index.js", import.meta.url));
const time = () => new Date().toLocaleTimeString();

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--disable-warning=ExperimentalWarning", entry],
  env: { ...process.env } as Record<string, string>,
  stderr: "ignore",
});
const client = new Client({ name: "watch", version: "0.0.0" });

const read = async () => {
  const r = await client.readResource({ uri });
  return (r.contents[0] as { text?: string }).text ?? "";
};

// Prints only the lines that differ between two versions of the contents.
const diff = (before: string, after: string) => {
  const a = new Set(before.split("\n"));
  const b = new Set(after.split("\n"));
  for (const line of before.split("\n")) if (!b.has(line)) console.log(`  - ${line.trim()}`);
  for (const line of after.split("\n")) if (!a.has(line)) console.log(`  + ${line.trim()}`);
};

await client.connect(transport);
if (!client.getServerCapabilities()?.resources?.subscribe) {
  console.error("This server does not support resource subscriptions.");
  process.exit(1);
}

let last = await read();
client.setNotificationHandler(ResourceUpdatedNotificationSchema, async ({ params }) => {
  console.log(`\n[${time()}] notifications/resources/updated  ${params.uri}`);
  const now = await read();
  diff(last, now);
  last = now;
});

await client.subscribeResource({ uri });
console.log(`[${time()}] Subscribed to ${uri}. Change the database from another terminal; Ctrl+C to stop.`);

process.on("SIGINT", async () => {
  await client.unsubscribeResource({ uri }).catch(() => {});
  await client.close();
  process.exit(0);
});
