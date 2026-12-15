import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { config } from "../config.js";
import { describeTable, listTables, runQuery, tableExists, type Db } from "../lib/db.js";
import { checkReadOnlySql } from "../lib/sql-guard.js";
import { fail, json } from "../lib/result.js";

const ro = { readOnlyHint: true, openWorldHint: false } as const;

export function registerDatabaseTools(server: McpServer, db: Db) {
  server.registerTool(
    "list_tables",
    {
      title: "List tables",
      description: "List all tables in the database with their row counts. Start here to explore the data.",
      annotations: ro,
    },
    async () => json(listTables(db))
  );

  server.registerTool(
    "describe_table",
    {
      title: "Describe table",
      description: "Show the columns (name, type, nullable, primary key) and foreign keys of a table. Use before writing a query.",
      inputSchema: { table: z.string().describe("Exact table name from list_tables") },
      annotations: ro,
    },
    async ({ table }) => {
      if (!tableExists(db, table)) {
        const names = listTables(db).map((t) => t.table).join(", ");
        return fail(`Table "${table}" not found. Available tables: ${names}`);
      }
      return json(describeTable(db, table));
    }
  );

  server.registerTool(
    "run_query",
    {
      title: "Run SQL query",
      description:
        "Run a read-only SQLite SELECT query and return rows as JSON. Single statement only; writes are rejected. " +
        "Prefer aggregates (COUNT, SUM, GROUP BY) over fetching many raw rows. Results are capped at `limit` rows.",
      inputSchema: {
        sql: z.string().describe("A single SELECT or WITH ... SELECT statement (SQLite dialect)"),
        limit: z.number().int().min(1).max(config.maxRows).default(100).describe("Maximum rows to return"),
      },
      annotations: ro,
    },
    async ({ sql, limit }) => {
      const problem = checkReadOnlySql(sql);
      if (problem) return fail(problem);
      try {
        return json(runQuery(db, sql, limit));
      } catch (err) {
        const msg = (err as Error).message;
        if (/readonly/i.test(msg)) return fail("This database is read-only; only SELECT queries are allowed.");
        return fail(`SQL error: ${msg}. Check names with list_tables / describe_table.`);
      }
    }
  );
}
