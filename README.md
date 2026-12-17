# my-mcp-server

Read-only database MCP server (TypeScript, stdio, SQLite).

## Quick start
```bash
npm install
npm run seed    # creates data/fleet.db with sample fleet data
npm run build
```

## Scripts
| Command | What it does |
|---|---|
| `npm run seed` | (Re)create the sample database |
| `npm run build` | Compile `src/` → `build/` |
| `npm run dev` | Run from source with tsx |
| `npm test` | In-memory client tests |
| `npm run inspect` | Open MCP Inspector against the build |

## Capabilities
| Kind | Name | Purpose |
|---|---|---|
| Tool | `list_tables` | Tables + row counts |
| Tool | `describe_table` | Columns and foreign keys |
| Tool | `run_query` | Read-only SELECT, capped rows; asks the user (elicitation) when results exceed the limit |
| Tool | `vehicles_due_for_service` | Purpose-built fleet query |
| Tool | `echo` | Connection check |
| Resource | `schema://database` | Full CREATE statements |
| Resource | `info://server` | Server metadata |
| Resource template | `vehicle://{plate}` | One vehicle's details, driver and last 3 services; plate autocomplete; subscribable |
| Prompt | `ask_data` | Guided question answering |

## Configuration
| Env var | Default | |
|---|---|---|
| `DB_PATH` | `data/fleet.db` | SQLite file to serve |
| `MAX_ROWS` | `500` | Upper bound for `run_query` limit |
| `SUBSCRIPTION_POLL_MS` | `1000` | How often subscribed resources are checked for changes |

## Elicitation on large results

When a `run_query` result has more rows than `limit` and the client declares the
`elicitation` capability, the server asks the user (`elicitation/create`) whether to
return the first `limit` rows or up to `MAX_ROWS`. Declining or dismissing returns no
rows and a hint to aggregate. Clients without elicitation, timeouts (2 min) and
invalid answers fall back to the plain truncated result. See `test/elicitation.test.ts`.

## Resource subscriptions
Clients can `resources/subscribe` to `vehicle://{plate}` or `schema://database` and receive
`notifications/resources/updated` when its contents change. The server's own connection is
read-only, so changes come from other processes: it polls SQLite's `PRAGMA data_version`
(which moves when another connection commits) and notifies only for resources whose
contents actually changed. See `src/resources/subscriptions.ts`.

## Safety
- The connection is opened **read-only**, so SQLite rejects every write.
- `run_query` also rejects non-SELECT and multi-statement SQL with a clear message.
- Table names are checked against the schema before use in PRAGMA statements.

## Moving to Postgres/MySQL
Only `src/lib/db.ts` touches the database. Re-implement its functions with `pg`/`mysql2`,
connect as a **read-only DB role**, and set the connection string via env.

## Use with Claude Code
```bash
npm run build
claude mcp add my-mcp-server -- node /path/to/fleet-db-mcp/build/index.js
```

## Use with Claude Desktop
Add to `claude_desktop_config.json`:
```json
{ "mcpServers": { "my-mcp-server": { "command": "node", "args": ["/path/to/fleet-db-mcp/build/index.js"] } } }
```

## Adding a tool
1. Create `src/tools/<name>.ts` exporting `register<Name>(server)`.
2. Register it in `src/server.ts`.
3. Add a test in `test/`.
