// First line of defense, so the model gets a clear message. The real guarantee
// is the read-only connection in db.ts.
export function checkReadOnlySql(sql: string): string | null {
  const s = sql.trim().replace(/;\s*$/, "");
  if (!s) return "Query is empty.";
  if (s.includes(";")) return "Only a single statement is allowed.";
  if (!/^(select|with)\b/i.test(s)) return "Only SELECT (or WITH ... SELECT) queries are allowed. This database is read-only.";
  return null;
}
