// Applies the schema to an existing database. Pass --create to start a new, empty one.
import { existsSync } from "node:fs";
import { createClient } from "@libsql/client";

const PALETTE = [["Violet", "#8179c4"], ["Indigo", "#668bb7"], ["Blue", "#5b9bd5"], ["Teal", "#4fa89c"], ["Moss", "#6fa281"], ["Green", "#74b66c"], ["Lime", "#a8bd58"], ["Amber", "#cf9951"], ["Orange", "#df7d4d"], ["Coral", "#dd6d69"], ["Rose", "#d36e83"], ["Pink", "#c878ac"], ["Plum", "#9d6fb5"], ["Slate", "#77849b"], ["Stone", "#9b927d"], ["Sand", "#c5ad82"]];

const url = process.env.DATABASE_URL ?? "";
if (!url.startsWith("file:")) throw new Error("DATABASE_URL must be a file: URL");
const path = url.slice("file:".length);
if (!existsSync(path) && !process.argv.includes("--create")) throw new Error(`${path} not found. Refusing to start with an empty database; pass --create to make one.`);

const client = createClient({ url, timeout: 5000 });
await client.executeMultiple(`
CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY NOT NULL, name text, email text UNIQUE, email_verified integer, image text);
CREATE TABLE IF NOT EXISTS accounts (user_id text NOT NULL, type text NOT NULL, provider text NOT NULL, provider_account_id text NOT NULL, refresh_token text, access_token text, expires_at integer, token_type text, scope text, id_token text, session_state text, UNIQUE(provider, provider_account_id));
CREATE TABLE IF NOT EXISTS sessions (session_token text PRIMARY KEY NOT NULL, user_id text NOT NULL, expires integer NOT NULL);
CREATE TABLE IF NOT EXISTS verification_tokens (identifier text NOT NULL, token text NOT NULL, expires integer NOT NULL, UNIQUE(identifier, token));
CREATE TABLE IF NOT EXISTS journal_sides (id text PRIMARY KEY NOT NULL, owner_id text NOT NULL, color text NOT NULL, name text NOT NULL, position integer NOT NULL, is_enabled integer NOT NULL DEFAULT 1, created_at integer NOT NULL, archived_at integer, UNIQUE(owner_id, name));
CREATE TABLE IF NOT EXISTS conversations (id text PRIMARY KEY NOT NULL, owner_id text NOT NULL, title text NOT NULL, position integer NOT NULL DEFAULT 0, archived_at integer, created_at integer NOT NULL, updated_at integer NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id text PRIMARY KEY NOT NULL, conversation_id text NOT NULL, author_side_id text NOT NULL, body text NOT NULL, kind text NOT NULL DEFAULT 'text', reply_to_message_id text, thread_root_id text, edited_at integer, deleted_at integer, created_at integer NOT NULL);
CREATE TABLE IF NOT EXISTS message_reactions (message_id text NOT NULL, side_id text NOT NULL, reaction text NOT NULL, created_at integer NOT NULL, UNIQUE(message_id, side_id, reaction));
CREATE TABLE IF NOT EXISTS preferences (owner_id text PRIMARY KEY NOT NULL, appearance text NOT NULL DEFAULT 'system', install_dismissed integer);
`);

// Imports can add free-form sides. Fold them into the fixed palette, keeping their messages and reactions.
const rgb = (value) => /^#[0-9a-f]{6}$/i.test(value) ? [1, 3, 5].map((start) => Number.parseInt(value.slice(start, start + 2), 16)) : [128, 128, 128];
const distance = (a, b) => { const [left, right] = [rgb(a), rgb(b)]; return left.reduce((sum, value, index) => sum + (value - right[index]) ** 2, 0); };
for (const { owner_id: ownerId } of (await client.execute("SELECT DISTINCT owner_id FROM journal_sides")).rows) {
  const old = (await client.execute({ sql: "SELECT id, color, archived_at FROM journal_sides WHERE owner_id = ? ORDER BY position, created_at", args: [ownerId] })).rows;
  if (old.length === 16 && old.every((side, index) => side.color === PALETTE[index][1])) continue;
  const available = new Set(PALETTE.keys());
  const mapped = new Map();
  for (const side of old) {
    const choices = available.size ? [...available] : [...PALETTE.keys()];
    const target = choices.reduce((best, index) => distance(side.color, PALETTE[index][1]) < distance(side.color, PALETTE[best][1]) ? index : best);
    available.delete(target);
    mapped.set(side.id, target);
  }
  const ids = PALETTE.map(() => crypto.randomUUID());
  const enabled = PALETTE.map(() => 1);
  for (const side of old) if (side.archived_at) enabled[mapped.get(side.id)] = 0;
  await client.batch([
    { sql: "UPDATE journal_sides SET name = '__legacy_' || id WHERE owner_id = ?", args: [ownerId] },
    ...PALETTE.map(([name, color], index) => ({ sql: "INSERT INTO journal_sides (id, owner_id, color, name, position, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", args: [ids[index], ownerId, color, name, index, enabled[index], Date.now()] })),
    ...old.flatMap((side) => {
      const target = ids[mapped.get(side.id)];
      return [
        { sql: "INSERT OR IGNORE INTO message_reactions (message_id, side_id, reaction, created_at) SELECT message_id, ?, reaction, created_at FROM message_reactions WHERE side_id = ?", args: [target, side.id] },
        { sql: "UPDATE messages SET author_side_id = ? WHERE author_side_id = ?", args: [target, side.id] },
        { sql: "DELETE FROM message_reactions WHERE side_id = ?", args: [side.id] },
        { sql: "DELETE FROM journal_sides WHERE id = ?", args: [side.id] },
      ];
    }),
  ], "write");
}
client.close();
