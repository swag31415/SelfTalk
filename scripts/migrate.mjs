// Runs before every start: upgrades the schema if needed, then does startup clean-up.
// Pass --create to start a new, empty database. Prints counts only, never journal data.
import { existsSync } from "node:fs";
import { databasePath, open, pruneSafetyCopies, safetyCopy, scalar } from "./lib/database.mjs";
import { PALETTE } from "./lib/palette.mjs";

const SCHEMA_VERSION = 1;
const log = (message) => console.log(`migrate: ${message}`);

const mode = process.env.ACCESS_MODE || "open";
const allowed = new Set((process.env.ALLOWED_EMAILS ?? "").split(/[\s,]+/).filter(Boolean).map((email) => email.toLowerCase()));
if (mode !== "open" && mode !== "allowlist") throw new Error("ACCESS_MODE must be open or allowlist");
if (mode === "allowlist" && !allowed.size) throw new Error("ACCESS_MODE=allowlist needs ALLOWED_EMAILS. Refusing to start and lock everyone out.");

const path = databasePath();
if (!existsSync(path) && !process.argv.includes("--create")) throw new Error(`${path} not found. Refusing to start with an empty database; pass --create to make one.`);

// The schema as of the SQLite move. Later changes only add to it: nothing here
// rebuilds a table, and there are no foreign keys, so orphaned rows stay as they are.
const BASE = `
CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY NOT NULL, name text, email text UNIQUE, email_verified integer, image text);
CREATE TABLE IF NOT EXISTS accounts (user_id text NOT NULL, type text NOT NULL, provider text NOT NULL, provider_account_id text NOT NULL, refresh_token text, access_token text, expires_at integer, token_type text, scope text, id_token text, session_state text, UNIQUE(provider, provider_account_id));
CREATE TABLE IF NOT EXISTS sessions (session_token text PRIMARY KEY NOT NULL, user_id text NOT NULL, expires integer NOT NULL);
CREATE TABLE IF NOT EXISTS verification_tokens (identifier text NOT NULL, token text NOT NULL, expires integer NOT NULL, UNIQUE(identifier, token));
CREATE TABLE IF NOT EXISTS journal_sides (id text PRIMARY KEY NOT NULL, owner_id text NOT NULL, color text NOT NULL, name text NOT NULL, position integer NOT NULL, is_enabled integer NOT NULL DEFAULT 1, created_at integer NOT NULL, archived_at integer, UNIQUE(owner_id, name));
CREATE TABLE IF NOT EXISTS conversations (id text PRIMARY KEY NOT NULL, owner_id text NOT NULL, title text NOT NULL, position integer NOT NULL DEFAULT 0, archived_at integer, created_at integer NOT NULL, updated_at integer NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id text PRIMARY KEY NOT NULL, conversation_id text NOT NULL, author_side_id text NOT NULL, body text NOT NULL, kind text NOT NULL DEFAULT 'text', reply_to_message_id text, thread_root_id text, edited_at integer, deleted_at integer, created_at integer NOT NULL);
CREATE TABLE IF NOT EXISTS message_reactions (message_id text NOT NULL, side_id text NOT NULL, reaction text NOT NULL, created_at integer NOT NULL, UNIQUE(message_id, side_id, reaction));
CREATE TABLE IF NOT EXISTS preferences (owner_id text PRIMARY KEY NOT NULL, appearance text NOT NULL DEFAULT 'system', install_dismissed integer);
`;

const COLUMNS = [
  ["journal_sides", "palette_key", "text"],
  ["conversations", "pinned_at", "integer"],
  ["conversations", "last_side_id", "text"],
  ["conversations", "title_auto", "integer NOT NULL DEFAULT 0"],
  // Set only by the current delete route. Rows deleted before it existed keep NULL and are never purged.
  ["messages", "purge_after", "integer"],
  ["preferences", "mirror_flip", "integer NOT NULL DEFAULT 1"],
  ["preferences", "hide_previews", "integer NOT NULL DEFAULT 0"],
  ["preferences", "onboarded", "integer NOT NULL DEFAULT 0"],
];

// search_docs gives each row a stable integer id. The implicit rowids of messages and
// conversations won't do: VACUUM INTO (used by the backups) may renumber them.
const unindex = (kind, row) => `
  DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = '${kind}' AND ref_id = ${row}.id);
  DELETE FROM search_docs WHERE kind = '${kind}' AND ref_id = ${row}.id;`;
const index = (kind, column, condition) => `
  INSERT INTO search_docs (kind, ref_id) SELECT '${kind}', new.id WHERE ${condition};
  INSERT INTO search_fts (rowid, text) SELECT id, new.${column} FROM search_docs WHERE kind = '${kind}' AND ref_id = new.id;`;

const ADDITIONS = [
  "CREATE INDEX messages_by_conversation ON messages (conversation_id, created_at)",
  "CREATE INDEX messages_to_purge ON messages (purge_after) WHERE purge_after IS NOT NULL",
  "CREATE INDEX reactions_by_message ON message_reactions (message_id)",
  "CREATE INDEX conversations_by_owner ON conversations (owner_id, archived_at)",
  "CREATE INDEX sides_by_owner ON journal_sides (owner_id)",
  "CREATE UNIQUE INDEX side_key_per_owner ON journal_sides (owner_id, palette_key) WHERE palette_key IS NOT NULL",
  "CREATE TABLE import_map (owner_id text NOT NULL, kind text NOT NULL, source_id text NOT NULL, target_id text NOT NULL, PRIMARY KEY (owner_id, kind, source_id))",
  "CREATE INDEX import_map_by_target ON import_map (target_id)",
  "CREATE TABLE search_docs (id integer PRIMARY KEY, kind text NOT NULL, ref_id text NOT NULL, UNIQUE (kind, ref_id))",
  "CREATE VIRTUAL TABLE search_fts USING fts5(text, tokenize = 'trigram')",
  // Without this, FTS5 keeps deleted words in its index until a later merge.
  "INSERT INTO search_fts (search_fts, rank) VALUES ('secure-delete', 1)",
  `CREATE TRIGGER messages_search_insert AFTER INSERT ON messages BEGIN ${index("message", "body", "new.deleted_at IS NULL")} END`,
  `CREATE TRIGGER messages_search_update AFTER UPDATE OF body, deleted_at ON messages BEGIN ${unindex("message", "old")} ${index("message", "body", "new.deleted_at IS NULL")} END`,
  `CREATE TRIGGER messages_search_delete AFTER DELETE ON messages BEGIN ${unindex("message", "old")} DELETE FROM import_map WHERE target_id = old.id AND kind = 'message'; END`,
  `CREATE TRIGGER conversations_search_insert AFTER INSERT ON conversations BEGIN ${index("conversation", "title", "new.title_auto = 0")} END`,
  `CREATE TRIGGER conversations_search_update AFTER UPDATE OF title, title_auto ON conversations BEGIN ${unindex("conversation", "old")} ${index("conversation", "title", "new.title_auto = 0")} END`,
  `CREATE TRIGGER conversations_search_delete AFTER DELETE ON conversations BEGIN ${unindex("conversation", "old")} DELETE FROM import_map WHERE target_id = old.id AND kind = 'conversation'; END`,
  // Orphaned messages belong to no conversation, so search could never return them.
  "INSERT INTO search_docs (kind, ref_id) SELECT 'message', m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.deleted_at IS NULL",
  "INSERT INTO search_docs (kind, ref_id) SELECT 'conversation', id FROM conversations",
  "INSERT INTO search_fts (rowid, text) SELECT d.id, m.body FROM search_docs d JOIN messages m ON m.id = d.ref_id WHERE d.kind = 'message'",
  "INSERT INTO search_fts (rowid, text) SELECT d.id, c.title FROM search_docs d JOIN conversations c ON c.id = d.ref_id WHERE d.kind = 'conversation'",
  "UPDATE preferences SET appearance = CASE appearance WHEN 'dark' THEN 'night' WHEN 'light' THEN 'day' ELSE 'system' END",
  // Everyone who already has an account skips onboarding.
  "INSERT INTO preferences (owner_id, onboarded) SELECT id, 1 FROM users WHERE true ON CONFLICT (owner_id) DO UPDATE SET onboarded = 1",
];

/** Fills in missing palette keys. A side it can't place keeps a NULL key and still works. */
async function assignPaletteKeys(tx) {
  const missing = (await tx.execute("SELECT id, owner_id, name, color FROM journal_sides WHERE palette_key IS NULL ORDER BY owner_id, position")).rows;
  if (!missing.length) return;
  const taken = new Set((await tx.execute("SELECT owner_id, palette_key FROM journal_sides WHERE palette_key IS NOT NULL")).rows.map((side) => `${side.owner_id}/${side.palette_key}`));
  const left = new Set(missing);
  // Names first, so that a stray side with a matching colour can't take a real side's key.
  for (const matches of [([name], side) => name === side.name, ([, color], side) => color === String(side.color).toLowerCase()]) {
    for (const side of left) {
      const key = PALETTE.find((entry) => matches(entry, side))?.[0];
      if (!key || taken.has(`${side.owner_id}/${key}`)) continue;
      taken.add(`${side.owner_id}/${key}`);
      left.delete(side);
      await tx.execute({ sql: "UPDATE journal_sides SET palette_key = ? WHERE id = ?", args: [key, side.id] });
    }
  }
  if (missing.length > left.size) log(`gave ${missing.length - left.size} sides their palette key`);
  if (left.size) log(`WARNING: ${left.size} sides match no free palette colour. They were left unchanged, without a palette key`);
}

async function inTransaction(client, work) {
  const tx = await client.transaction("write");
  try {
    const result = await work(tx);
    await tx.commit();
    return result;
  } finally {
    tx.close(); // rolls back if the commit was not reached
  }
}

const client = open(path);
try {
  const version = await scalar(client, "PRAGMA user_version");
  if (version < SCHEMA_VERSION) {
    if (await scalar(client, "SELECT count(*) FROM sqlite_master")) log(`safety copy saved to ${await safetyCopy(client, path, `before-v${SCHEMA_VERSION}`)}`);
    await inTransaction(client, async (tx) => {
      await tx.executeMultiple(BASE);
      for (const [table, column, type] of COLUMNS) await tx.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      for (const statement of ADDITIONS) await tx.execute(statement);
      await assignPaletteKeys(tx);
      await tx.execute(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
    log(`schema upgraded from version ${version} to ${SCHEMA_VERSION}`);
  } else if (version > SCHEMA_VERSION) {
    log(`WARNING: the database is at version ${version}, newer than this release (${SCHEMA_VERSION}). Leaving its schema alone`);
  } else {
    // An older release may have added sides without keys while it was rolled back to.
    await inTransaction(client, assignPaletteKeys);
  }

  const now = Date.now();
  const [sessions, , purged] = await client.batch([
    { sql: "DELETE FROM sessions WHERE expires < ?", args: [now] },
    { sql: "DELETE FROM message_reactions WHERE message_id IN (SELECT id FROM messages WHERE purge_after <= ?)", args: [now] },
    { sql: "DELETE FROM messages WHERE purge_after <= ?", args: [now] },
  ], "write");
  log(`removed ${sessions.rowsAffected} expired sessions and ${purged.rowsAffected} messages past their undo window`);
  const pruned = pruneSafetyCopies(path);
  if (pruned) log(`removed ${pruned} old safety copies`);

  if (mode === "allowlist") {
    const refused = (await client.execute("SELECT email FROM users")).rows.filter(({ email }) => !allowed.has(String(email ?? "").toLowerCase())).length;
    if (refused) log(`WARNING: ${refused} existing accounts are not in ALLOWED_EMAILS and will be refused`);
  }
} finally {
  client.close();
}
