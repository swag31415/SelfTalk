import { expect, test, vi } from "vitest";
import { MESSAGE_MAX } from "@/lib/text";
import { rows, writer } from "./client";

type Export = Record<"sides" | "conversations" | "messages" | "reactions", Record<string, unknown>[]> & { version: number; preferences: unknown };

/** An export with ids replaced by position, so exports of two journals can be compared. */
function shape(data: Export) {
  const ids = new Map([...data.sides, ...data.conversations, ...data.messages].map((row, index) => [row.id, index]));
  return JSON.parse(JSON.stringify({ ...data, exportedAt: 0, sides: data.sides.map((side) => ({ ...side, createdAt: 0 })) }), (_, value) => ids.get(value) ?? value);
}

const day = (number: number) => `2026-01-0${number}T08:00:00.000Z`;
/** As written by the version before this one: no palette keys, everything in raw rows. */
const oldExport = () => ({
  version: 1, exportedAt: day(9),
  sides: [
    { id: "s1", ownerId: "o", color: "#8179c4", name: "Violet", position: 0, isEnabled: 1, createdAt: day(1), archivedAt: null },
    { id: "s2", ownerId: "o", color: "#668bb7", name: "Indigo", position: 1, isEnabled: 0, createdAt: day(1), archivedAt: null },
  ],
  conversations: [{ id: "c1", ownerId: "o", title: "Old times", position: 0, archivedAt: null, createdAt: day(1), updatedAt: day(1) }, { id: "c2", ownerId: "o", title: "Put away", position: 1, archivedAt: day(3), createdAt: day(2), updatedAt: day(2) }],
  messages: [
    { id: "m1", conversationId: "c1", authorSideId: "s1", body: "same", kind: "text", replyToMessageId: null, threadRootId: null, editedAt: null, deletedAt: null, createdAt: day(1) },
    { id: "m2", conversationId: "c1", authorSideId: "s1", body: "same", kind: "text", replyToMessageId: null, threadRootId: null, editedAt: null, deletedAt: null, createdAt: day(1) },
    { id: "m3", conversationId: "c1", authorSideId: "s2", body: " spaced \n", kind: "text", replyToMessageId: "m1", threadRootId: null, editedAt: day(3), deletedAt: null, createdAt: day(2) },
    { id: "m4", conversationId: "c1", authorSideId: "s1", body: "removed", kind: "text", replyToMessageId: null, threadRootId: null, editedAt: null, deletedAt: day(4), createdAt: day(3) },
    { id: "m5", conversationId: "c1", authorSideId: "s1", body: "to a missing one", kind: "text", replyToMessageId: "zz", threadRootId: null, editedAt: null, deletedAt: null, createdAt: day(4) },
  ],
  reactions: [{ messageId: "m1", sideId: "s2", reaction: "👍", createdAt: day(2) }, { messageId: "m1", sideId: "s2", reaction: "👍", createdAt: day(2) }],
});

test("re-importing your own export adds nothing", async () => {
  const w = await writer();
  const id = await w.start("Mine");
  const message = await w.say(id, "one");
  await w.say(id, "two", "Blue", message.id);
  const file = await w.ok("GET", "/api/export");
  const nothing = { conversations: { added: 0, skipped: 1 }, messages: { added: 0, skipped: 2, unplaced: 0 }, settingsRestored: false };
  expect(await w.ok("POST", "/api/import/preview", file)).toMatchObject(nothing);
  expect(await w.ok("POST", "/api/import", file)).toMatchObject({ imported: true, ...nothing });
  expect(shape(await w.ok("GET", "/api/export"))).toEqual(shape(file));
});

test("an export moves to another account unchanged, and only once", async () => {
  const a = await writer();
  await a.ok("PATCH", `/api/sides/${a.side("Teal")}`, { name: "Swap" });
  await a.ok("PATCH", `/api/sides/${a.side("Blue")}`, { name: "Teal" });
  await a.ok("PATCH", `/api/sides/${a.side("Teal")}`, { name: "Blue" });
  await a.ok("PATCH", "/api/sides/order", { order: (await a.ok("GET", "/api/sides")).map((side: { id: string }) => side.id).reverse() });
  await a.ok("PATCH", "/api/preferences", { appearance: "day", mirrorFlip: false });
  const [one, two] = [await a.start("One"), await a.start("Two")];
  const first = await a.say(one, "hello\nthere");
  const second = await a.say(one, "reply", "Blue", first.id);
  await a.ok("PATCH", `/api/messages/${second.id}`, { body: "edited reply" });
  await a.ok("POST", `/api/messages/${second.id}/reactions`, { sideId: a.side("Teal"), reaction: "👩🏽‍🚀" });
  await a.say(two, "archived words", "Teal");
  await a.ok("POST", `/api/conversations/${one}/pin`);
  await a.ok("POST", `/api/conversations/${two}/archive`);
  await a.start();
  const file = await a.ok("GET", "/api/export");

  const b = await writer([]);
  const expected = { conversations: { added: 3, skipped: 0 }, messages: { added: 3, skipped: 0, unplaced: 0, overLimit: 0, deleted: 0 }, reactions: { added: 1, skipped: 0 }, settingsRestored: true };
  expect(await b.ok("POST", "/api/import/preview", file)).toEqual(expected);
  expect((await b.ok("GET", "/api/conversations"))).toEqual([]);
  expect(await b.ok("POST", "/api/import", file)).toEqual({ imported: true, ...expected });
  const copy = await b.ok("GET", "/api/export");
  expect(shape(copy)).toEqual(shape(file));
  expect((await b.ok("GET", "/api/preferences")).onboarded).toBe(true);

  expect(await b.ok("POST", "/api/import", file)).toMatchObject({ conversations: { added: 0, skipped: 3 }, messages: { added: 0, skipped: 3 }, reactions: { added: 0 } });
  expect(await b.ok("GET", "/api/export")).toEqual({ ...copy, exportedAt: expect.anything() });
  expect((await b.ok("GET", "/api/search?q=archived")).groups).toHaveLength(1);
});

test("today's export format: dates, edits, deletions, switches and twins are kept", async () => {
  const w = await writer([]);
  expect(await w.ok("POST", "/api/import", oldExport())).toEqual({
    imported: true, conversations: { added: 2, skipped: 0 }, messages: { added: 5, skipped: 0, unplaced: 0, overLimit: 0, deleted: 1 }, reactions: { added: 1, skipped: 1 }, settingsRestored: true,
  });
  const data = await w.ok("GET", "/api/export") as Export;
  expect(data.sides.map((side) => side.isEnabled)).toEqual([1, ...Array(15).fill(0)]);
  expect(data.conversations).toMatchObject([{ title: "Old times", createdAt: day(1), updatedAt: day(1) }, { title: "Put away", archivedAt: day(3) }]);
  expect(data.messages).toMatchObject([{ body: "same", createdAt: day(1) }, { body: "same", createdAt: day(1) }, { body: " spaced \n", createdAt: day(2), editedAt: day(3), replyToMessageId: data.messages[0].id }, { body: "to a missing one", replyToMessageId: expect.any(String) }]);
  const stored = await rows("SELECT deleted_at, purge_after FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE owner_id = ? AND body = 'removed'", w.user.id);
  expect(stored).toMatchObject([{ deleted_at: Date.parse(day(4)), purge_after: null }]);
  expect(await w.ok("POST", "/api/import", oldExport())).toMatchObject({ conversations: { added: 0 }, messages: { added: 0, skipped: 5 }, reactions: { added: 0 } });
});

test("rows without ids are recognised by content, and twins still survive", async () => {
  const w = await writer();
  const file = oldExport();
  for (const message of file.messages) delete (message as { id?: string }).id;
  expect((await w.ok("POST", "/api/import", file)).messages.added).toBe(5);
  expect((await w.ok("POST", "/api/import", file)).messages).toMatchObject({ added: 0, skipped: 5 });
});

test("importing into a journal in use adds chats but leaves its sides alone", async () => {
  const w = await writer(["Violet", "Indigo"]);
  await w.ok("PATCH", `/api/sides/${w.side("Violet")}`, { name: "Mine" });
  await w.start("Existing");
  const before = await w.ok("GET", "/api/sides");
  expect(await w.ok("POST", "/api/import", oldExport())).toMatchObject({ settingsRestored: false, messages: { added: 5 } });
  expect(await w.ok("GET", "/api/sides")).toEqual(before);
  const conversation = (await w.ok("GET", "/api/conversations")).find((item: { title: string }) => item.title === "Old times");
  expect((await w.read(conversation.id)).map((message: { authorSideId: string }) => message.authorSideId)).toEqual(["Violet", "Violet", "Indigo", "Violet"].map(w.side));
});

test("free-form sides from old files map to the nearest free colour", async () => {
  const w = await writer([]);
  const file = { ...oldExport(), sides: [{ id: "s1", name: "The one who worries at night", color: "#8179c5", archivedAt: null }, { id: "s2", name: "Calm", color: "#8179c4", archivedAt: day(1) }] };
  await w.ok("POST", "/api/import", file);
  const sides = (await w.ok("GET", "/api/export")).sides as { name: string; paletteKey: string; isEnabled: number }[];
  expect(sides).toHaveLength(16);
  expect(sides.find((side) => side.paletteKey === "Violet")).toMatchObject({ name: "The one who worries at n", isEnabled: 1 });
  expect(sides.find((side) => side.name === "Calm")).toMatchObject({ isEnabled: 0 });
});

test("text over the limit is imported whole and reported", async () => {
  const w = await writer();
  const file = oldExport();
  const long = "ü".repeat(MESSAGE_MAX + 5000);
  file.messages[0].body = long;
  expect((await w.ok("POST", "/api/import/preview", file)).messages.overLimit).toBe(1);
  await w.ok("POST", "/api/import", file);
  expect((await w.ok("GET", "/api/export")).messages[0].body).toBe(long);
});

test("rows that can't be placed are counted, not hidden", async () => {
  const w = await writer();
  const file = oldExport();
  file.messages[0].conversationId = "missing";
  file.messages[1].authorSideId = "missing";
  file.messages[2].body = "  ";
  expect((await w.ok("POST", "/api/import", file)).messages).toMatchObject({ added: 2, unplaced: 3 });
});

test("a bad or failing import changes nothing", async () => {
  const w = await writer([]);
  const file = oldExport();
  file.messages[4].createdAt = "yesterday-ish";
  expect((await w.call("POST", "/api/import", file)).status).toBe(400);
  expect((await w.call("POST", "/api/import", { ...oldExport(), version: 99 })).status).toBe(400);
  await rows("CREATE TRIGGER broken BEFORE INSERT ON message_reactions BEGIN SELECT RAISE(ABORT, 'broken'); END");
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect((await w.call("POST", "/api/import", oldExport())).status).toBe(500);
  log.mockRestore();
  await rows("DROP TRIGGER broken");
  expect(await w.ok("GET", "/api/conversations")).toEqual([]);
  expect((await w.ok("GET", "/api/preferences")).onboarded).toBe(false);
  expect((await w.ok("POST", "/api/import", oldExport())).messages.added).toBe(5);
});

test("importing brings back what was deleted since, once", async () => {
  const w = await writer();
  const id = await w.start("Backup");
  const message = await w.say(id, "precious");
  const file = await w.ok("GET", "/api/export");
  await w.ok("DELETE", `/api/messages/${message.id}`);
  expect((await w.ok("POST", "/api/import", file)).messages.added).toBe(1);
  expect((await w.call("POST", `/api/messages/${message.id}/restore`)).status).toBe(404);
  expect(await w.read(id)).toMatchObject([{ body: "precious" }]);
  await w.call("DELETE", `/api/conversations/${id}`);
  expect((await w.ok("POST", "/api/import", file)).messages.added).toBe(1);
  expect((await w.ok("POST", "/api/import", file)).messages.added).toBe(0);
});

test("readable exports", async () => {
  const w = await writer();
  await w.ok("PATCH", `/api/sides/${w.side("Violet")}`, { name: "Dreamer" });
  const id = await w.start("A *bold* plan");
  const message = await w.say(id, "# not a heading\nsecond line");
  await rows("UPDATE messages SET created_at = ? WHERE id = ?", Date.parse("2026-01-10T03:30:00Z"), message.id);
  const markdown = await w.call("GET", "/api/export?format=markdown&tz=America/New_York");
  expect(markdown.headers.get("content-disposition")).toContain("selftalk-export.md");
  expect(markdown.body).toContain("## A \\*bold\\* plan\n\n### Friday, January 9, 2026\n\n- 22:30 Dreamer: \\# not a heading\n  second line\n");
  expect((await w.call("GET", "/api/export?format=text")).body).toContain("-- Saturday, January 10, 2026 --\n\n03:30 Dreamer: # not a heading\n  second line\n");
  for (const bad of ["format=pdf", "tz=Mars/Base"]) expect((await w.call("GET", `/api/export?${bad}`)).status).toBe(400);
});
