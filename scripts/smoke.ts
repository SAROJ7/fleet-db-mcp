// End-to-end check: spawns the BUILT server over stdio, like Claude Code does.
// Usage: npm run build && npm run smoke
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../build/index.js", import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--disable-warning=ExperimentalWarning", entry],
  stderr: "pipe",
});
const client = new Client({ name: "smoke", version: "0.0.0" });

let failures = 0;
async function step(label: string, fn: () => Promise<unknown>, expectError = false) {
  try {
    const r: any = await fn();
    const isErr = !!r?.isError;
    const pass = isErr === expectError;
    if (!pass) failures++;
    const body = r?.content?.[0]?.text ?? r?.contents?.[0]?.text ?? JSON.stringify(r);
    console.log(`\n${pass ? "PASS" : "FAIL"}  ${label}${expectError ? "  (expected error)" : ""}`);
    console.log(String(body).split("\n").slice(0, 14).map((l) => "   " + l).join("\n"));
  } catch (e) {
    failures++;
    console.log(`\nFAIL  ${label}\n   threw: ${(e as Error).message}`);
  }
}
const call = (name: string, args: Record<string, unknown> = {}) => () => client.callTool({ name, arguments: args });

await client.connect(transport);
const info = client.getServerVersion();
console.log(`Connected to ${info?.name} v${info?.version} over stdio`);
const { tools } = await client.listTools();
console.log("Tools:", tools.map((t) => t.name).join(", "));

await step("echo", call("echo", { message: "hello" }));
await step("list_tables", call("list_tables"));
await step("describe_table vehicles", call("describe_table", { table: "vehicles" }));
await step("Q: which vehicles are overdue/due in 30 days?", call("vehicles_due_for_service", { within_days: 30 }));
await step("Q: total service cost per make", call("run_query", {
  sql: `SELECT v.make, ROUND(SUM(s.cost),2) AS total_cost, COUNT(*) AS services
          FROM service_records s JOIN vehicles v ON v.id = s.vehicle_id
         GROUP BY v.make ORDER BY total_cost DESC`,
}));
await step("Q: driver with the highest-mileage vehicle", call("run_query", {
  sql: `SELECT d.name, v.plate, v.odometer_km FROM vehicles v JOIN drivers d ON d.id = v.driver_id
         ORDER BY v.odometer_km DESC LIMIT 1`,
}));
await step("schema resource", () => client.readResource({ uri: "schema://database" }));
await step("DELETE is refused", call("run_query", { sql: "DELETE FROM vehicles" }), true);
await step("WITH ... DELETE is refused by the read-only connection", call("run_query", {
  sql: "WITH x AS (SELECT 1) DELETE FROM vehicles",
}), true);
await step("bad column gives helpful error", call("run_query", { sql: "SELECT price FROM vehicles" }), true);
await step("unknown table gives helpful error", call("describe_table", { table: "cars" }), true);
await step("data still intact after attacks", call("run_query", { sql: "SELECT COUNT(*) AS vehicles FROM vehicles" }));

await client.close();
console.log(`\n${failures === 0 ? "ALL PASSED" : failures + " FAILED"}`);
process.exit(failures ? 1 : 0);
