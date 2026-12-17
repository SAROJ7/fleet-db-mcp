import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { createServer } from "../src/server.js";
import { openDb, type Db } from "../src/lib/db.js";
import { seed } from "../scripts/seed.js";

const dir = mkdtempSync(join(tmpdir(), "mcp-test-"));
const client = new Client({ name: "test-client", version: "0.0.0" });
let db: Db;
const dbPath = join(dir, "test.db");

before(async () => {
  seed(dbPath);
  db = openDb(dbPath);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await createServer(db, { subscriptionPollMs: 50 }).connect(serverT);
  await client.connect(clientT);
});
after(async () => {
  await client.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) as Promise<any>;
const data = (r: any) => JSON.parse(r.content[0].text);

test("lists tools", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "describe_table", "echo", "list_tables", "run_query", "vehicles_due_for_service",
  ]);
});

test("list_tables returns tables with row counts", async () => {
  const tables = data(await call("list_tables"));
  assert.deepEqual(tables, [
    { table: "drivers", rows: 5 },
    { table: "service_records", rows: 40 },
    { table: "vehicles", rows: 8 },
  ]);
});

test("describe_table shows columns and foreign keys", async () => {
  const t = data(await call("describe_table", { table: "vehicles" }));
  assert.ok(t.columns.some((c: any) => c.name === "plate" && !c.nullable));
  assert.equal(t.columns.find((c: any) => c.name === "id").nullable, false);
  assert.deepEqual(t.foreignKeys, [{ column: "driver_id", references: "drivers.id" }]);
});

test("describe_table rejects unknown table and lists options", async () => {
  const r = await call("describe_table", { table: 'x"; DROP TABLE vehicles; --' });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Available tables: drivers/);
});

test("run_query returns rows", async () => {
  const r = data(await call("run_query", { sql: "SELECT status, COUNT(*) AS n FROM vehicles GROUP BY status ORDER BY status" }));
  assert.deepEqual(r.rows, [
    { status: "active", n: 6 }, { status: "maintenance", n: 1 }, { status: "retired", n: 1 },
  ]);
});

test("run_query truncates at limit", async () => {
  const r = data(await call("run_query", { sql: "SELECT * FROM service_records", limit: 10 }));
  assert.equal(r.rowCount, 10);
  assert.equal(r.truncated, true);
});

test("run_query rejects writes and multiple statements", async () => {
  for (const sql of ["DELETE FROM vehicles", "SELECT 1; DROP TABLE vehicles", "UPDATE vehicles SET status='retired'"]) {
    const r = await call("run_query", { sql });
    assert.equal(r.isError, true, sql);
  }
});

test("writes hidden in a CTE are refused by the read-only connection", async () => {
  const r = await call("run_query", { sql: "WITH x AS (SELECT 1) DELETE FROM vehicles" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /read-only/);
});

test("read-only connection blocks writes even if the guard is bypassed", () => {
  assert.throws(() => db.exec("DELETE FROM vehicles"), /readonly/i);
});

test("run_query reports SQL errors as tool errors", async () => {
  const r = await call("run_query", { sql: "SELECT nope FROM vehicles" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /SQL error/);
});

test("vehicles_due_for_service finds overdue and upcoming, excludes retired", async () => {
  const r = data(await call("vehicles_due_for_service", { within_days: 30 }));
  const plates = r.rows.map((v: any) => v.plate);
  assert.deepEqual(plates, ["KA-08-OP-1357", "KA-01-AB-1234", "KA-03-EF-9012", "KA-02-CD-5678", "KA-05-IJ-7890"]);
  assert.ok(!plates.includes("KA-06-KL-2345"));
});

test("schema resource contains CREATE statements", async () => {
  const r = await client.readResource({ uri: "schema://database" });
  assert.match((r.contents[0] as any).text, /CREATE TABLE vehicles/);
});

test("ask_data prompt embeds the question", async () => {
  const r = await client.getPrompt({ name: "ask_data", arguments: { question: "Which vehicle costs most?" } });
  assert.match((r.messages[0].content as any).text, /Which vehicle costs most\?/);
});

// ---- Resource template: vehicle://{plate} ----

test("vehicle template is advertised and its vehicles are listed", async () => {
  const { resourceTemplates } = await client.listResourceTemplates();
  assert.deepEqual(resourceTemplates.map((t) => t.uriTemplate), ["vehicle://{plate}"]);
  const { resources } = await client.listResources();
  assert.ok(resources.some((r) => r.uri === "vehicle://KA-01-AB-1234"));
});

test("reading vehicle://{plate} returns the vehicle, driver and recent services", async () => {
  const r = await client.readResource({ uri: "vehicle://KA-01-AB-1234" });
  const sheet = JSON.parse((r.contents[0] as any).text);
  assert.equal(sheet.vehicle.plate, "KA-01-AB-1234");
  assert.equal(sheet.driver.name, "Aarav Sharma");
  assert.ok(sheet.recent_services.length > 0 && sheet.recent_services.length <= 3);
});

test("unknown plate is a resource-not-found error", async () => {
  await assert.rejects(client.readResource({ uri: "vehicle://NOPE-0000" }), /not found/);
});

test("plate completion suggests matching plates", async () => {
  const r = await client.complete({
    ref: { type: "ref/resource", uri: "vehicle://{plate}" },
    argument: { name: "plate", value: "ka-0" },
  });
  assert.ok(r.completion.values.includes("KA-01-AB-1234"));
  assert.ok(r.completion.values.every((v) => v.startsWith("KA-0")));
});

// ---- Subscriptions (last: these write to the test database) ----

const waitForUpdate = (uri: string, ms: number) =>
  new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    updates.push((u) => { if (u === uri) { clearTimeout(timer); resolve(true); } });
  });
const updates: ((uri: string) => void)[] = [];
const seen: string[] = [];

test("server declares subscribe support", () => {
  assert.equal(client.getServerCapabilities()?.resources?.subscribe, true);
});

test("subscribed vehicle is notified when another connection changes it; others are not", async () => {
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, (n) => {
    seen.push(n.params.uri);
    for (const fn of updates) fn(n.params.uri);
  });
  const hilux = "vehicle://KA-01-AB-1234";
  await client.subscribeResource({ uri: hilux });

  // Another process (a mechanic's app) logs a service, through its own writable connection.
  const writer = new DatabaseSync(dbPath);
  const updated = waitForUpdate(hilux, 2000);
  writer.prepare(
    "INSERT INTO service_records (vehicle_id, service_date, type, cost, odometer_km, notes) VALUES (1, '2099-01-01', 'oil change', 95, 99999, 'test')"
  ).run();
  assert.equal(await updated, true, "expected notifications/resources/updated for the Hilux");

  // A change to a vehicle nobody watches must not notify.
  seen.length = 0;
  writer.prepare("UPDATE vehicles SET odometer_km = odometer_km + 1 WHERE plate = 'KA-02-CD-5678'").run();
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(seen, []);

  // After unsubscribing, changes to the Hilux are silent too.
  await client.unsubscribeResource({ uri: hilux });
  writer.prepare("UPDATE vehicles SET odometer_km = odometer_km + 1 WHERE plate = 'KA-01-AB-1234'").run();
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(seen, []);
  writer.close();
});
