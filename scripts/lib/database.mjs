import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createClient } from "@libsql/client";

const KEEP_COPIES = 3;
const KEEP_DAYS = 14;
const COPY_NAME = /^selftalk-.+-\d{17}\.sqlite$/;

export function databasePath() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("file:")) throw new Error("DATABASE_URL must be a file: URL");
  return url.slice("file:".length);
}

export const open = (path) => createClient({ url: `file:${path}`, timeout: 5000 });
export const scalar = async (client, sql) => (await client.execute(sql)).rows[0][0];

const copiesFolder = (path) => join(dirname(path), "safety-copies");

/** Writes a verified, owner-only copy next to the database, in safety-copies/. */
export async function safetyCopy(client, path, label) {
  const folder = copiesFolder(path);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const stamp = new Date().toISOString().replace(/\D/g, "");
  const target = join(folder, `selftalk-${label}-${stamp}.sqlite`);
  const umask = process.umask(0o077);
  try {
    // VACUUM INTO reads one consistent snapshot, even while something else writes.
    await client.execute({ sql: "VACUUM INTO ?", args: [target] });
    chmodSync(target, 0o600);
    const copy = open(target);
    try {
      const check = await scalar(copy, "PRAGMA integrity_check");
      if (check !== "ok") throw new Error(`The safety copy failed its integrity check: ${check}`);
      for (const { name } of (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_%'")).rows) {
        const count = `SELECT count(*) FROM "${name}"`;
        if (await scalar(client, count) !== await scalar(copy, count)) throw new Error(`The safety copy has a different number of rows in ${name}`);
      }
    } finally {
      copy.close();
    }
  } catch (error) {
    rmSync(target, { force: true });
    throw error;
  } finally {
    process.umask(umask);
  }
  return target;
}

/** Keeps the newest few safety copies and drops any that are too old. */
export function pruneSafetyCopies(path) {
  const folder = copiesFolder(path);
  if (!existsSync(folder)) return 0;
  const stamp = (name) => name.slice(-24, -7);
  const copies = readdirSync(folder).filter((name) => COPY_NAME.test(name)).sort((a, b) => stamp(b).localeCompare(stamp(a)));
  const oldest = Date.now() - KEEP_DAYS * 86_400_000;
  const expired = copies.filter((name, index) => index >= KEEP_COPIES || statSync(join(folder, name)).mtimeMs < oldest);
  for (const name of expired) rmSync(join(folder, basename(name)));
  return expired.length;
}
