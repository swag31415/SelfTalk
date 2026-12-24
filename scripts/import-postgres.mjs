// One-time import: node scripts/import-postgres.mjs <export-dir>
// <export-dir> holds one <table>.json per table, each a json_agg() of its rows.
// Expects a new, empty database (scripts/migrate.mjs --create) and checks every value afterwards.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";

const TABLES = ["users", "accounts", "sessions", "verification_tokens", "journal_sides", "conversations", "messages", "message_reactions", "preferences"];
const TIMESTAMPS = new Set(["email_verified", "expires", "created_at", "updated_at", "archived_at", "edited_at", "deleted_at", "install_dismissed"]);
const convert = (column, value) => value !== null && TIMESTAMPS.has(column) ? Date.parse(value) : value;

const client = createClient({ url: process.env.DATABASE_URL });
const source = TABLES.map((table) => [table, JSON.parse(readFileSync(join(process.argv[2], `${table}.json`), "utf8")) ?? []]);
for (const [table] of source) if ((await client.execute(`SELECT count(*) AS n FROM ${table}`)).rows[0].n) throw new Error(`${table} is not empty`);
await client.batch(source.flatMap(([table, rows]) => rows.map((row) => {
  const columns = Object.keys(row);
  return { sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, args: columns.map((column) => convert(column, row[column])) };
})), "write");
for (const [table, rows] of source) {
  const stored = (await client.execute(`SELECT * FROM ${table} ORDER BY rowid`)).rows;
  const matches = stored.length === rows.length && rows.every((row, index) => Object.keys(stored[index]).length === Object.keys(row).length && Object.entries(row).every(([column, value]) => stored[index][column] === convert(column, value)));
  if (!matches) throw new Error(`${table} does not match the export`);
  console.log(`${table}: ${rows.length} rows match`);
}
client.close();
