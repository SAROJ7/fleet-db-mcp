import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runQuery, type Db } from "../lib/db.js";
import { json } from "../lib/result.js";

// A purpose-built tool: for common questions, these are more reliable than
// having the model write raw SQL every time.
export function registerFleetTools(server: McpServer, db: Db) {
  server.registerTool(
    "vehicles_due_for_service",
    {
      title: "Vehicles due for service",
      description: "List non-retired vehicles whose next service is overdue or due within the given number of days, soonest first, with the assigned driver.",
      inputSchema: {
        within_days: z.number().int().min(0).max(365).default(30).describe("Look-ahead window in days"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ within_days }) =>
      json(
        runQuery(
          db,
          `SELECT v.id, v.plate, v.make, v.model, v.status, v.next_service_due,
                  CAST(julianday(v.next_service_due) - julianday(date('now')) AS INTEGER) AS days_until_due,
                  d.name AS driver
             FROM vehicles v LEFT JOIN drivers d ON d.id = v.driver_id
            WHERE v.status != 'retired'
              AND v.next_service_due <= date('now', '+' || ? || ' days')
            ORDER BY v.next_service_due`,
          500,
          [within_days]
        )
      )
  );
}
