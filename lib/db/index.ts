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

// On globalThis so every route bundle shares one connection pool and one write queue.
const shared = globalThis as typeof globalThis & { selftalk?: { db: Database | null; queue: Promise<unknown> } };
const state = (shared.selftalk ??= { db: null, queue: Promise.resolve() });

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

/**
 * Runs writes one at a time. SQLite calls block the whole process, so a write that met
 * another request's open transaction would freeze the app until it timed out.
 * Don't nest these: the inner call would wait for the outer one forever.
 */
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const result = state.queue.then(work);
  state.queue = result.catch(() => undefined);
  return result;
}

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A queued write transaction: all of it is saved, or none of it. */
export function write<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return exclusive(() => db.transaction(work, { behavior: "immediate" }));
}
