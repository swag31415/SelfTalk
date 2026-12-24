import { existsSync } from "node:fs";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

type Database = LibSQLDatabase<typeof schema> & { $client: Client };

function connect(): Database {
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("file:")) throw new Error("DATABASE_URL must be a file: URL for SelfTalk's SQLite database (e.g. file:/data/selftalk.sqlite)");
  // libsql would silently create an empty database; refuse instead.
  const path = url.slice("file:".length);
  if (!existsSync(path)) throw new Error(`SelfTalk database not found at ${path}`);
  // No WAL: the file is on a Docker bind mount that the backup container also reads.
  return drizzle(createClient({ url, timeout: 5000 }), { schema });
}

const state: { db: Database | null } = { db: null };

function getDb() {
  state.db ??= connect();
  return state.db;
}

// Connect on first use so `next build` can import modules without a database.
export const db = new Proxy({} as Database, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
  getPrototypeOf() { return Object.getPrototypeOf(getDb()); },
  has(_target, prop) { return prop in getDb(); },
});
