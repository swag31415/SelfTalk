import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client } from "@libsql/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FIXED_SIDES } from "@/lib/sides";
import { PALETTE } from "@/scripts/lib/palette.mjs";

let folder: string;
let path: string;
let client: Client;
const now = Date.now();
const TABLES = ["users", "accounts", "sessions", "verification_tokens", "journal_sides", "conversations", "messages", "message_reactions", "preferences"];

function run(script = "migrate.mjs", args: string[] = [], env: Record<string, string> = {}) {
  client.close();
  const { status, stdout, stderr } = spawnSync("node", [`scripts/${script}`, ...args], { encoding: "utf8", env: { ...process.env, DATABASE_URL: `file:${path}`, ...env } });
  // A connection opened before a migration can miss the new columns, so start a fresh one.
  if (existsSync(path)) client = createClient({ url: `file:${path}`, timeout: 5000 });
  return { status, output: stdout + stderr };
}
const all = async (query: string, from = client) => (await from.execute(query)).rows.map((row) => ({ ...row }));
const count = async (table: string, from = client) => Number((await all(`SELECT count(*) AS n FROM ${table}`, from))[0].n);
const snapshot = async (from = client) => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, await all(`SELECT rowid AS row, * FROM ${table} ORDER BY rowid`, from)])));
const copies = () => existsSync(join(folder, "safety-copies")) ? readdirSync(join(folder, "safety-copies")).sort() : [];

/** Made-up data in the shape the live scan described: 31 of 41 messages orphaned, 12 with no side, 2 soft-deleted. */
async function fillLikeLive() {
  await client.executeMultiple(readFileSync("tests/fixtures/schema-b90a4a7.sql", "utf8"));
  const insert = (table: string, row: Record<string, string | number | null>) => client.execute({ sql: `INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => "?")})`, args: Object.values(row) });
  for (let user = 0; user < 3; user++) {
    await insert("users", { id: `u${user}`, name: `Person ${user}`, email: `person${user}@example.com` });
    await insert("accounts", { user_id: `u${user}`, type: "oidc", provider: "google", provider_account_id: `g${user}` });
    for (const [position, { key, color }] of FIXED_SIDES.entries()) await insert("journal_sides", { id: `u${user}s${position}`, owner_id: `u${user}`, color, name: key, position, is_enabled: position % 5 ? 1 : 0, created_at: 1000 });
    await insert("conversations", { id: `c${user}`, owner_id: `u${user}`, title: `Talk ${user}`, position: 0, created_at: 1000, updated_at: 1000 });
  }
  for (let session = 0; session < 6; session++) await insert("sessions", { session_token: `t${session}`, user_id: `u${session % 3}`, expires: session < 4 ? now - 1000 : now + 86_400_000 });
  for (let index = 0; index < 41; index++) {
    const orphan = index >= 10;
    await insert("messages", {
      id: `m${index}`, conversation_id: orphan ? `lost${index % 4}` : `c${index % 3}`, author_side_id: index >= 29 ? `lost${index}` : `u${index % 3}s${index % 16}`,
      body: `made-up text ${index} 😀\n`, reply_to_message_id: index % 7 ? null : "m0", edited_at: index % 5 ? null : 3000, deleted_at: index === 12 || index === 30 ? 4000 : null, created_at: 2000 + (index % 3),
    });
  }
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "selftalk-migrate-"));
  path = join(folder, "selftalk.sqlite");
  writeFileSync(path, "");
  client = createClient({ url: `file:${path}`, timeout: 5000 });
});
afterEach(() => {
  client.close();
  rmSync(folder, { recursive: true, force: true });
});

test("the palettes match", () => expect(PALETTE).toEqual(FIXED_SIDES.map(({ key, color }) => [key, color])));

test("a live-shaped database keeps every row, including orphans and old deletions", async () => {
  await fillLikeLive();
  const before = await snapshot();
  const { status, output } = run();
  expect(status, output).toBe(0);
  expect(output).not.toMatch(/made-up|person\d|Talk \d/i);
  const after = await snapshot();

  for (const table of TABLES.filter((table) => table !== "sessions" && table !== "preferences")) {
    expect(after[table].length).toBe(before[table].length);
    for (const [index, row] of before[table].entries()) expect(after[table][index]).toMatchObject(row);
  }
  expect(after.messages).toHaveLength(41);
  expect(after.messages.every((message: Record<string, unknown>) => message.purge_after === null)).toBe(true);
  expect(after.sessions).toEqual(before.sessions.filter((session: Record<string, unknown>) => Number(session.expires) > now)); // the one clean-up asked for
  expect(after.journal_sides.every((side: Record<string, unknown>) => side.palette_key === side.name)).toBe(true);
  expect(after.preferences).toMatchObject([0, 1, 2].map((user) => ({ owner_id: `u${user}`, appearance: "system", mirror_flip: 1, hide_previews: 0, onboarded: 1 })));
  expect(await count("search_docs WHERE kind = 'message'")).toBe(10);
  expect(await count("search_docs WHERE kind = 'conversation'")).toBe(3);
  expect(await all("PRAGMA integrity_check")).toEqual([{ integrity_check: "ok" }]);
  const indexes = (await all("SELECT name FROM sqlite_master WHERE type = 'index'")).map((row) => row.name);
  expect(indexes).toEqual(expect.arrayContaining(["messages_by_conversation", "reactions_by_message", "conversations_by_owner", "sides_by_owner"]));
  expect(JSON.stringify(await all("EXPLAIN QUERY PLAN SELECT * FROM messages WHERE conversation_id = 'c0' ORDER BY created_at"))).toContain("messages_by_conversation");

  // The copy taken first is the database exactly as it was, for the owner's eyes only.
  expect(copies()).toHaveLength(1);
  const copyPath = join(folder, "safety-copies", copies()[0]);
  expect([statSync(copyPath).mode & 0o777, statSync(join(folder, "safety-copies")).mode & 0o777]).toEqual([0o600, 0o700]);
  const copy = createClient({ url: `file:${copyPath}` });
  const saved = await snapshot(copy);
  copy.close();
  for (const table of TABLES) expect(saved[table].map((row: Record<string, unknown>) => ({ ...row, row: 0 }))).toEqual(before[table].map((row: Record<string, unknown>) => ({ ...row, row: 0 })));

  // Again, twice: nothing changes, and no new copy is made.
  for (let repeat = 0; repeat < 2; repeat++) expect(run().status).toBe(0);
  expect(await snapshot()).toEqual(after);
  expect(copies()).toHaveLength(1);
});

test("a failed migration leaves the original usable", async () => {
  await fillLikeLive();
  await client.execute("CREATE TABLE search_docs (in_the_way text)"); // makes a late step fail
  const before = await snapshot();
  const schema = await all("SELECT * FROM sqlite_master");
  expect(run().status).not.toBe(0);
  expect(await snapshot()).toEqual(before);
  expect(await all("SELECT * FROM sqlite_master")).toEqual(schema);
  expect(await all("PRAGMA user_version")).toEqual([{ user_version: 0 }]);
  expect(copies()).toHaveLength(1);
  await client.execute("DROP TABLE search_docs");
  expect(run().status).toBe(0);
  expect(await count("messages")).toBe(41);
});

test("restarts keep renamed and reordered sides, and purge only what the new code deleted", async () => {
  await fillLikeLive();
  run();
  await client.batch([
    "UPDATE journal_sides SET position = 15 - position",
    "UPDATE journal_sides SET name = 'Dreamer' WHERE id = 'u0s0'",
    `UPDATE messages SET deleted_at = 5000, purge_after = 6000 WHERE id = 'm1'`,
    `UPDATE messages SET deleted_at = ${now}, purge_after = ${now + 3_600_000} WHERE id = 'm2'`,
    "INSERT INTO message_reactions VALUES ('m1', 'u0s0', '👍', 1)",
  ], "write");
  const sides = await all("SELECT * FROM journal_sides ORDER BY id");
  run();
  expect(await all("SELECT * FROM journal_sides ORDER BY id")).toEqual(sides);
  expect((await all("SELECT id FROM messages WHERE deleted_at IS NOT NULL ORDER BY id")).map((row) => row.id)).toEqual(["m12", "m2", "m30"]);
  expect(await count("messages")).toBe(40);
  expect(await count("message_reactions")).toBe(0);
});

test("side names that aren't palette colours are reported, not fatal", async () => {
  await fillLikeLive();
  await client.batch([
    "UPDATE journal_sides SET name = 'Secret name' WHERE id = 'u0s3'", // still has Teal's colour
    "UPDATE journal_sides SET name = 'Odd one', color = 'nonsense' WHERE id = 'u1s4'",
    "INSERT INTO journal_sides VALUES ('extra', 'u2', '#8179c4', 'Extra', 0, 1, 1, NULL)", // a 17th, sharing Violet's colour
  ], "write");
  const { status, output } = run();
  expect(status).toBe(0);
  expect(output).toContain("2 sides match no free palette colour");
  expect(output).not.toMatch(/Secret|Odd|Extra/);
  const keys = Object.fromEntries((await all("SELECT id, palette_key FROM journal_sides")).map((row) => [row.id, row.palette_key]));
  expect(keys).toMatchObject({ u0s3: "Teal", u1s4: null, extra: null, u2s0: "Violet" });
});

test("old copies are dropped by number and age", async () => {
  await fillLikeLive();
  run();
  const make = (name: string, days: number) => { const file = join(folder, "safety-copies", name); writeFileSync(file, ""); utimesSync(file, now / 1000 - days * 86_400, now / 1000 - days * 86_400); };
  const [newest] = copies();
  make("selftalk-before-v1-20200101000000000.sqlite", 1);
  make("selftalk-before-v1-20200102000000000.sqlite", 1);
  make("selftalk-before-v1-20200103000000000.sqlite", 1);
  make("my-own-file.sqlite", 100);
  run();
  expect(copies()).toEqual(["my-own-file.sqlite", "selftalk-before-v1-20200102000000000.sqlite", "selftalk-before-v1-20200103000000000.sqlite", newest]);
  utimesSync(join(folder, "safety-copies", newest), 1, 1);
  run();
  expect(copies()).not.toContain(newest);
});

test("purge-orphans counts by default and deletes only when told to", async () => {
  await fillLikeLive();
  run();
  await client.execute("INSERT INTO message_reactions VALUES ('m20', 'u0s1', '👍', 1), ('m1', 'u0s1', '👍', 1)");
  const before = await snapshot();
  const dry = run("purge-orphans.mjs");
  expect(dry.output).toMatch(/Orphaned messages: 31\n.*side: 19\n.*unknown: 12\n.*soft-deleted: 2\nReactions left behind: 1\nDry run/);
  expect(dry.output).not.toContain("made-up");
  expect(run("purge-orphans.mjs", ["--yes"]).status).not.toBe(0);
  expect(await snapshot()).toEqual(before);
  expect(run("purge-orphans.mjs", ["--delete"]).output).toContain("Deleted 31 messages and 1 reactions.");
  expect((await snapshot()).messages).toEqual(before.messages.slice(0, 10));
  expect(await count("message_reactions")).toBe(1);
  expect(copies()).toHaveLength(2);
});

test("bad access settings stop the start before the database is touched", async () => {
  await fillLikeLive();
  for (const env of [{ ACCESS_MODE: "allowlist" }, { ACCESS_MODE: "allowlist", ALLOWED_EMAILS: " , " }, { ACCESS_MODE: "closed" }] as Record<string, string>[]) expect(run("migrate.mjs", [], env).status).not.toBe(0);
  expect(await all("PRAGMA user_version")).toEqual([{ user_version: 0 }]);
  const { output } = run("migrate.mjs", [], { ACCESS_MODE: "allowlist", ALLOWED_EMAILS: "Person0@example.com" });
  expect(output).toContain("2 existing accounts are not in ALLOWED_EMAILS");
  expect(output).not.toContain("example.com");
});

test("a missing database is never replaced by an empty one", () => {
  client.close();
  rmSync(path);
  expect(run().output).toContain("Refusing to start");
  expect(existsSync(path)).toBe(false);
  expect(run("migrate.mjs", ["--create"]).status).toBe(0);
  expect(copies()).toEqual([]);
});
