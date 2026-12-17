import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema, type ElicitRequest, type ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { createServer } from "../src/server.js";
import { openDb, type Db } from "../src/lib/db.js";
import { seed } from "../scripts/seed.js";

// service_records has 40 rows in the seed data, so limit 10 forces the question.
const BIG = { sql: "SELECT * FROM service_records", limit: 10 };

const dir = mkdtempSync(join(tmpdir(), "mcp-elicit-"));
let db: Db;

// A client that declares the elicitation capability. Its handler plays the human.
const client = new Client({ name: "eliciting-client", version: "0.0.0" }, { capabilities: { elicitation: {} } });
let asked: ElicitRequest["params"][] = [];
let reply: (p: ElicitRequest["params"]) => ElicitResult | Promise<ElicitResult>;

before(async () => {
  seed(join(dir, "test.db"));
  db = openDb(join(dir, "test.db"));
  client.setRequestHandler(ElicitRequestSchema, async (req) => {
    asked.push(req.params);
    return reply(req.params);
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await createServer(db).connect(st);
  await client.connect(ct);
});
after(async () => {
  await client.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => { asked = []; });

const call = (args: Record<string, unknown>) => client.callTool({ name: "run_query", arguments: args }) as Promise<any>;
const data = (r: any) => JSON.parse(r.content[0].text);

test("asks the user when a query exceeds the limit, with the real row count", async () => {
  reply = () => ({ action: "accept", content: { choice: "first" } });
  await call(BIG);
  assert.equal(asked.length, 1);
  assert.match(asked[0].message, /matched 40 rows, but only 10/);
  const schema = (asked[0] as any).requestedSchema;
  assert.deepEqual(schema.required, ["choice"]);
  assert.deepEqual(schema.properties.choice.oneOf.map((o: any) => o.const), ["first", "max"]);
});

test("accept 'first' returns the limited rows", async () => {
  reply = () => ({ action: "accept", content: { choice: "first" } });
  const r = data(await call(BIG));
  assert.equal(r.rowCount, 10);
  assert.equal(r.truncated, true);
  assert.equal(r.totalRows, 40);
});

test("accept 'max' returns up to MAX_ROWS (all 40 here)", async () => {
  reply = () => ({ action: "accept", content: { choice: "max" } });
  const r = data(await call(BIG));
  assert.equal(r.rowCount, 40);
  assert.equal(r.truncated, false);
});

for (const action of ["decline", "cancel"] as const) {
  test(`${action} returns no rows and guides the model`, async () => {
    reply = () => ({ action });
    const r = await call(BIG);
    assert.notEqual(r.isError, true); // the user choosing "no" is not a tool failure
    assert.match(r.content[0].text, action === "decline" ? /declined/ : /dismissed/);
    assert.match(r.content[0].text, /No rows were returned/);
  });
}

test("does not ask when the result fits within the limit", async () => {
  reply = () => { throw new Error("should not be called"); };
  const r = data(await call({ sql: "SELECT * FROM vehicles", limit: 50 }));
  assert.equal(r.rowCount, 8);
  assert.equal(asked.length, 0);
});

test("an invalid answer from the client falls back to the truncated result", async () => {
  reply = () => ({ action: "accept", content: { choice: "everything" } }); // not in the enum
  const r = data(await call(BIG));
  assert.equal(r.rowCount, 10);
  assert.equal(r.truncated, true);
  assert.equal(r.totalRows, undefined); // plain fallback shape
});

test("a client error falls back to the truncated result", async () => {
  reply = () => { throw new Error("UI crashed"); };
  const r = data(await call(BIG));
  assert.equal(r.rowCount, 10);
  assert.equal(r.truncated, true);
});
