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
