import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

export type Db = DatabaseSync;
export type Row = Record<string, unknown>;

// The connection is opened read-only, so SQLite itself refuses writes no matter
// what SQL the model sends. To move to Postgres, re-implement this file
// (use a read-only DB role) and keep the same function signatures.
export function openDb(path: string): Db {
  if (!existsSync(path)) {
    throw new Error(`Database not found at ${path}. Run "npm run seed" first or set DB_PATH.`);
  }
  return new DatabaseSync(path, { readOnly: true });
}

export function listTables(db: Db): { table: string; rows: number }[] {
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  return names.map(({ name }) => ({
    table: name,
    rows: (db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n,
  }));
}

export function tableExists(db: Db, table: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(table);
}

export function describeTable(db: Db, table: string) {
  // PRAGMA can't take bound params; callers must check tableExists() first.
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Row[];
  const foreignKeys = db.prepare(`PRAGMA foreign_key_list("${table}")`).all() as Row[];
  return {
    table,
    columns: columns.map((c) => ({
      name: c.name,
      type: c.type,
      nullable: c.notnull === 0 && c.pk === 0, // PK columns are never null
      primaryKey: c.pk !== 0,
      default: c.dflt_value,
    })),
    foreignKeys: foreignKeys.map((f) => ({ column: f.from, references: `${f.table}.${f.to}` })),
  };
}

export function schemaSql(db: Db): string {
  const rows = db
    .prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name")
    .all() as { sql: string }[];
  return rows.map((r) => r.sql + ";").join("\n\n");
}

/** Run a read query, returning at most `limit` rows. */
export function runQuery(db: Db, sql: string, limit: number, params: unknown[] = []) {
  const rows: Row[] = [];
  let truncated = false;
  for (const row of db.prepare(sql).iterate(...(params as any[]))) {
    if (rows.length >= limit) { truncated = true; break; }
    rows.push(row as Row);
  }
  return { rowCount: rows.length, truncated, rows };
}

/** One vehicle's sheet: details, assigned driver and last 3 services. Undefined if no such plate. */
export function getVehicleSheet(db: Db, plate: string) {
  const v = db
    .prepare(
      `SELECT v.id, v.plate, v.make, v.model, v.year, v.status, v.odometer_km, v.next_service_due,
              d.name AS driver_name, d.phone AS driver_phone
         FROM vehicles v LEFT JOIN drivers d ON d.id = v.driver_id
        WHERE v.plate = ? COLLATE NOCASE`
    )
    .get(plate) as Row | undefined;
  if (!v) return undefined;
  const recent = db
    .prepare(
      `SELECT service_date, type, cost, odometer_km, notes
         FROM service_records WHERE vehicle_id = ?
        ORDER BY service_date DESC, id DESC LIMIT 3`
    )
    .all(v.id as number) as Row[];
  const { driver_name, driver_phone, ...vehicle } = v;
  return {
    vehicle,
    driver: driver_name ? { name: driver_name, phone: driver_phone } : null,
    recent_services: recent,
  };
}

/** Vehicles for a resource list, capped so the catalogue stays small. */
export function listVehicles(db: Db, limit: number) {
  return db
    .prepare("SELECT plate, make, model, status FROM vehicles ORDER BY plate LIMIT ?")
    .all(limit) as { plate: string; make: string; model: string; status: string }[];
}

/** Plates starting with `prefix` (case-insensitive), for autocomplete. */
export function platesStartingWith(db: Db, prefix: string, limit: number): string[] {
  const escaped = prefix.replace(/[\\%_]/g, (c) => "\\" + c);
  return (
    db
      .prepare("SELECT plate FROM vehicles WHERE plate LIKE ? ESCAPE '\\' ORDER BY plate LIMIT ?")
      .all(escaped + "%", limit) as { plate: string }[]
  ).map((r) => r.plate);
}

/**
 * SQLite's data_version: changes whenever ANOTHER connection commits to the file.
 * Cheap to poll, so it tells us when to re-check subscribed resources.
 */
export function dataVersion(db: Db): number {
  return (db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version;
}

/** Count a query's rows, stopping at `cap` so a huge result can't stall the server. */
export function countRows(db: Db, sql: string, cap: number): { count: number; capped: boolean } {
  let count = 0;
  for (const _ of db.prepare(sql).iterate()) {
    if (++count >= cap) return { count, capped: true };
  }
  return { count, capped: false };
}
