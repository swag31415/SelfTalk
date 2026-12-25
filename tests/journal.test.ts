import { expect, test, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { MESSAGE_MAX } from "@/lib/text";
import { newUser, call, rows, writer } from "./client";

const count = async (query: string, ...args: string[]) => Number((await rows(`SELECT count(*) AS n FROM ${query}`, ...args))[0].n);

async function after(seconds: number, work: () => Promise<void>) {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + seconds * 1000 });
  try { await work(); } finally { vi.useRealTimers(); }
}

test("deleting a conversation removes its messages, reactions and index entries", async () => {
  const w = await writer();
  const [doomed, kept] = [await w.start("Doomed"), await w.start("Kept")];
  const message = await w.say(doomed, "zebra one");
  await w.ok("POST", `/api/messages/${message.id}/reactions`, { sideId: w.side("Blue"), reaction: "👍" });
  const other = await w.say(kept, "zebra two");
  expect((await w.call("DELETE", `/api/conversations/${doomed}`)).status).toBe(204);
  expect(await count("messages WHERE conversation_id = ?", doomed)).toBe(0);
  expect(await count("message_reactions WHERE message_id = ?", message.id)).toBe(0);
  expect(await count("search_docs WHERE ref_id IN (?, ?)", doomed, message.id)).toBe(0);
  expect(await w.read(kept)).toMatchObject([{ id: other.id }]);
});

test("a failed conversation delete changes nothing", async () => {
  const w = await writer();
  const id = await w.start("Stays");
  await w.say(id, "still here");
  await rows("CREATE TRIGGER broken BEFORE DELETE ON conversations BEGIN SELECT RAISE(ABORT, 'broken'); END");
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect((await w.call("DELETE", `/api/conversations/${id}`)).status).toBe(500);
  log.mockRestore();
  await rows("DROP TRIGGER broken");
  expect(await w.read(id)).toHaveLength(1);
});

test("a deleted message disappears everywhere, and can be restored inside the window", async () => {
  const w = await writer();
  const id = await w.start("Undo");
  const message = await w.say(id, "xylophone");
  await w.ok("POST", `/api/messages/${message.id}/reactions`, { sideId: w.side("Blue"), reaction: "👍" });
  const { restoreUntil } = await w.ok("DELETE", `/api/messages/${message.id}`);
  expect(Date.parse(restoreUntil) - Date.now()).toBeGreaterThan(9000);

  expect(await w.read(id)).toEqual([]);
  expect((await w.ok("GET", "/api/search?q=xylophone")).groups).toEqual([]);
  expect(JSON.stringify(await w.ok("GET", "/api/export"))).not.toContain("xylophone");
  expect(await w.ok("GET", "/api/export?format=text")).not.toContain("xylophone");
  expect((await w.ok("GET", "/api/conversations"))[0]).toMatchObject({ lastMessage: null, messageCount: 0, sidesSpoken: [] });
  expect((await w.call("PATCH", `/api/messages/${message.id}`, { body: "edit" })).status).toBe(404);
  expect((await w.call("POST", `/api/messages/${message.id}/reactions`, { sideId: w.side("Blue"), reaction: "👎" })).status).toBe(404);
  expect((await w.call("DELETE", `/api/messages/${message.id}`)).status).toBe(404);
  expect((await w.call("POST", "/api/messages", { conversationId: id, authorSideId: w.side("Violet"), body: "re", replyToMessageId: message.id })).status).toBe(400);

  expect(await w.ok("POST", `/api/messages/${message.id}/restore`)).toMatchObject({ id: message.id, body: "xylophone", reactions: [{ reaction: "👍" }] });
  expect((await w.ok("GET", "/api/search?q=xylophone")).groups).toHaveLength(1);
  await after(60, async () => { expect(await w.read(id)).toHaveLength(1); });
});

test("after the window the next request removes the text for good, and replies still show", async () => {
  const w = await writer();
  const id = await w.start("Purge");
  const message = await w.say(id, "quokka");
  const reply = await w.say(id, "answer", "Blue", message.id);
  await w.ok("DELETE", `/api/messages/${message.id}`);
  await after(11, async () => {
    expect((await w.call("POST", `/api/messages/${message.id}/restore`)).status).toBe(404);
    expect(await count("messages WHERE id = ?", message.id)).toBe(0);
    expect(await w.read(id)).toMatchObject([{ id: reply.id, body: "answer", replyToMessageId: message.id }]);
  });
  expect(await count("search_docs WHERE ref_id = ?", message.id)).toBe(0);
  const index = await rows("SELECT block FROM search_fts_data");
  expect(index.some((row) => Buffer.from(row.block as unknown as ArrayBuffer).includes("quo"))).toBe(false);
});

test("the health check purges too, but never messages deleted before undo existed", async () => {
  const w = await writer();
  const id = await w.start("Old");
  const [old, recent] = [await w.say(id, "old one"), await w.say(id, "recent one")];
  await rows("UPDATE messages SET deleted_at = 1000 WHERE id = ?", old.id);
  await w.ok("DELETE", `/api/messages/${recent.id}`);
  await after(11, async () => { await health(); });
  expect(await count("messages WHERE id = ?", recent.id)).toBe(0);
  expect(await rows("SELECT body FROM messages WHERE id = ?", old.id)).toMatchObject([{ body: "old one" }]);
  expect((await w.call("POST", `/api/messages/${old.id}/restore`)).status).toBe(404);
});

test("the undo window can be configured", async () => {
  vi.stubEnv("MESSAGE_UNDO_SECONDS", "120");
  const w = await writer();
  const message = await w.say(await w.start("Long"), "slow");
  await w.ok("DELETE", `/api/messages/${message.id}`);
  vi.unstubAllEnvs();
  await after(60, async () => { await w.ok("POST", `/api/messages/${message.id}/restore`); });
});

test("delete all data removes everything traceable to the owner, and nobody else's", async () => {
  const [ana, ben] = [await writer(), await writer()];
  const id = await ana.start("Mine");
  const message = await ana.say(id, "mine");
  const benId = await ben.start("Ben");
  await ben.say(benId, "bens");
  await ana.ok("POST", "/api/import", { version: 1, sides: [{ id: "s", name: "Violet" }], conversations: [{ id: "c", title: "In" }], messages: [{ id: "m", conversationId: "c", authorSideId: "s", body: "in" }] });
  // Left behind by a conversation deleted in an older version, one with a known side and one without.
  for (const [orphan, side] of [["traceable", ana.side("Blue")], ["untraceable", "gone"]])
    await rows("INSERT INTO messages (id, conversation_id, author_side_id, body, created_at) VALUES (?, 'gone', ?, 'x', 1)", orphan, side);
  expect((await ana.call("DELETE", "/api/data")).status).toBe(204);
  for (const table of ["conversations", "journal_sides", "preferences", "import_map"]) expect(await count(`${table} WHERE owner_id = ?`, ana.user.id), table).toBe(0);
  expect(await count("messages WHERE id IN (?, 'traceable')", message.id)).toBe(0);
  expect(await count("messages WHERE id = 'untraceable'")).toBe(1);
  expect(await count("search_docs WHERE ref_id IN (?, ?)", id, message.id)).toBe(0);
  expect(await ben.read(benId)).toHaveLength(1);
  expect(await count("users WHERE id = ?", ana.user.id)).toBe(1);
});

test("message text: trimmed, required and limited, but old long messages stay usable", async () => {
  const w = await writer();
  const id = await w.start("Limits");
  const send = (body: unknown) => w.call("POST", "/api/messages", { conversationId: id, authorSideId: w.side("Violet"), body });
  for (const bad of ["", "   ", null, 5, {}, "x".repeat(MESSAGE_MAX + 1)]) expect((await send(bad)).status).toBe(400);
  const message = (await send(` ${"x".repeat(MESSAGE_MAX)} `)).body;
  expect(message.body).toHaveLength(MESSAGE_MAX);
  expect((await w.call("PATCH", `/api/messages/${message.id}`, { body: "x".repeat(MESSAGE_MAX + 1) })).status).toBe(400);
  const long = "é".repeat(MESSAGE_MAX * 3);
  await rows("UPDATE messages SET body = ? WHERE id = ?", long, message.id);
  expect((await w.read(id))[0].body).toBe(long);
  expect((await w.ok("PATCH", `/api/messages/${message.id}`, { authorSideId: w.side("Blue") })).body).toBe(long);
  expect((await w.ok("GET", "/api/export")).messages[0].body).toBe(long);
});

test("reactions hold one whole emoji and toggle", async () => {
  const w = await writer();
  const message = await w.say(await w.start("React"), "hi");
  const react = (reaction: unknown) => w.call("POST", `/api/messages/${message.id}/reactions`, { sideId: w.side("Blue"), reaction });
  for (const emoji of ["👨‍👩‍👧‍👦", "👩🏽‍❤️‍💋‍👨🏿", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "❤️"]) {
    expect((await react(emoji)).body).toEqual({ active: true });
    expect(await rows("SELECT reaction FROM message_reactions WHERE message_id = ?", message.id)).toMatchObject([{ reaction: emoji }]);
    expect((await react(emoji)).body).toEqual({ active: false });
  }
  for (const bad of ["", "👍👎", "yes", 5, `a${"́".repeat(100)}`]) expect((await react(bad)).status).toBe(400);
});

test("a reply must point at a visible message in the same conversation", async () => {
  const w = await writer();
  const [one, two] = [await w.start("One"), await w.start("Two")];
  const message = await w.say(one, "original");
  expect(await w.say(one, "reply", "Blue", message.id)).toMatchObject({ replyToMessageId: message.id });
  for (const replyToMessageId of [message.id, "nope", { a: 1 }])
    expect((await w.call("POST", "/api/messages", { conversationId: two, authorSideId: w.side("Violet"), body: "x", replyToMessageId })).status).toBe(400);
});

test("editing marks a message as edited; saying it as another side doesn't", async () => {
  const w = await writer();
  const id = await w.start("Edit");
  const message = await w.say(id, "first");
  expect(message.editedAt).toBeNull();
  const moved = await w.ok("PATCH", `/api/messages/${message.id}`, { authorSideId: w.side("Blue") });
  expect(moved).toMatchObject({ authorSideId: w.side("Blue"), body: "first", editedAt: null });
  const edited = await w.ok("PATCH", `/api/messages/${message.id}`, { body: "second" });
  expect(edited.editedAt).toBeTruthy();
  expect(await w.read(id)).toEqual([edited]);
  for (const bad of [{}, { authorSideId: w.side("Sand") }, { body: "" }]) expect((await w.call("PATCH", `/api/messages/${message.id}`, bad)).status).toBe(400);
});

test("new people start with every side off and choose theirs", async () => {
  const w = await writer([]);
  const sides = await w.ok("GET", "/api/sides");
  expect(sides).toHaveLength(16);
  expect(sides.every((side: { isEnabled: number; name: string; paletteKey: string }) => !side.isEnabled && side.name === side.paletteKey)).toBe(true);
  expect((await w.ok("GET", "/api/preferences")).onboarded).toBe(false);
  const post = (sides: unknown) => w.call("POST", "/api/onboarding", { sides });
  for (const bad of [undefined, [], [{ paletteKey: "Violet" }], [{ paletteKey: "Violet" }, { paletteKey: "violet" }], [{ paletteKey: "Violet" }, { paletteKey: "Puce" }], [{ paletteKey: "Violet" }, { paletteKey: "Blue", name: "x".repeat(25) }]])
    expect((await post(bad)).status).toBe(400);
  expect((await post([{ paletteKey: "Violet", name: "Same" }, { paletteKey: "Blue", name: "same" }])).status).toBe(409);
  expect((await post([{ paletteKey: "Violet", name: "Sand" }, { paletteKey: "Blue" }])).status).toBe(409);
  expect((await w.ok("GET", "/api/preferences")).onboarded).toBe(false);
  const done = await post([{ paletteKey: "Violet", name: " Dreamer " }, { paletteKey: "Blue" }]);
  expect(done.status).toBe(201);
  expect(done.body.sides.filter((side: { isEnabled: number }) => side.isEnabled).map((side: { name: string }) => side.name)).toEqual(["Dreamer", "Blue"]);
  expect((await w.ok("GET", "/api/preferences")).onboarded).toBe(true);
  expect((await post([{ paletteKey: "Violet" }, { paletteKey: "Blue" }])).status).toBe(409);
});

test("an onboarded person without sides gets all 16 switched on, as before", async () => {
  const user = await newUser();
  await rows("INSERT INTO preferences (owner_id, onboarded) VALUES (?, 1)", user.id);
  const lists = await Promise.all([call(user, "GET", "/api/sides"), call(user, "GET", "/api/sides")]);
  for (const { body } of lists) expect(body.map((side: { isEnabled: number }) => side.isEnabled)).toEqual(Array(16).fill(1));
  expect(await count("journal_sides WHERE owner_id = ?", user.id)).toBe(16);
});

test("sides can be renamed, switched and reordered", async () => {
  const w = await writer(["Violet", "Blue"]);
  const patch = (key: string, body: unknown) => w.call("PATCH", `/api/sides/${w.side(key)}`, body);
  expect((await patch("Violet", { name: "  Night   owl " })).body).toMatchObject({ name: "Night owl", paletteKey: "Violet", isEnabled: 1 });
  expect(await patch("Blue", { name: "night OWL" })).toMatchObject({ status: 409, body: { code: "name_taken" } });
  expect((await patch("Blue", { name: "Violet" })).status).toBe(200);
  expect((await patch("Violet", { name: "" })).status).toBe(409);
  expect((await patch("Blue", { name: "" })).body.name).toBe("Blue");
  expect((await patch("Violet", { name: " " })).body.name).toBe("Violet");
  for (const bad of [{}, { name: "x".repeat(25) }, { name: 5 }, { isEnabled: "no" }]) expect((await patch("Violet", bad)).status).toBe(400);
  expect((await patch("Blue", { isEnabled: false })).body.isEnabled).toBe(0);
  expect((await patch("Violet", { isEnabled: false })).status).toBe(400);

  const ids = (await w.ok("GET", "/api/sides")).map((side: { id: string }) => side.id).reverse();
  expect((await w.ok("PATCH", "/api/sides/order", { order: ids })).map((side: { id: string }) => side.id)).toEqual(ids);
  for (const order of [ids.slice(1), [...ids.slice(1), ids[1]], [...ids.slice(1), "other"], "x", undefined]) expect((await w.call("PATCH", "/api/sides/order", { order })).status).toBe(400);
});

test("a side with no palette key keeps working, and missing palette sides are added switched off", async () => {
  const w = await writer();
  await rows("UPDATE journal_sides SET palette_key = NULL, name = 'Stray' WHERE id = ?", w.side("Sand"));
  await rows("UPDATE journal_sides SET name = 'sand' WHERE id = ?", w.side("Stone"));
  const sides = await w.ok("GET", "/api/sides");
  expect(sides).toHaveLength(17);
  expect(sides.find((side: { paletteKey: string }) => side.paletteKey === "Sand")).toMatchObject({ name: "Sand 2", isEnabled: 0 });
  expect((await w.call("PATCH", `/api/sides/${w.side("Sand")}`, { name: "" })).status).toBe(400);
  expect((await w.call("PATCH", `/api/sides/${w.side("Sand")}`, { name: "Kept" })).status).toBe(200);
});

test("the conversation list has previews, counts and speakers, using a fixed number of queries", async () => {
  const w = await writer();
  const id = await w.start("Busy");
  await w.say(id, "a", "Violet");
  await w.say(id, "b", "Blue");
  const last = await w.say(id, `${"long\n\n".repeat(50)}👨‍👩‍👧‍👦`, "Blue");
  const empty = await w.start("Empty");
  const list = await w.ok("GET", "/api/conversations");
  expect(list.map((item: { id: string }) => item.id)).toEqual([empty, id]);
  expect(list[0]).toMatchObject({ lastMessage: null, messageCount: 0, sidesSpoken: [], lastSideId: null, pinnedAt: null, archivedAt: null });
  expect(list[1]).toMatchObject({ messageCount: 3, sidesSpoken: [w.side("Blue"), w.side("Violet")], lastSideId: w.side("Blue"), lastMessage: { id: last.id, authorSideId: w.side("Blue"), createdAt: last.createdAt } });
  expect(list[1].lastMessage.body.length).toBeLessThanOrEqual(140);
  expect(list[1].lastMessage.body.startsWith("long long")).toBe(true);
});

test("posting and editing move a conversation up; renaming doesn't", async () => {
  const w = await writer();
  const [one, two, three] = [await w.start("One"), await w.start("Two"), await w.start("Three")];
  const order = async (query = "") => (await w.ok("GET", `/api/conversations${query}`)).map((item: { id: string }) => item.id);
  let message: { id: string };
  await after(1, async () => { message = await w.say(one, "hello"); });
  expect(await order()).toEqual([one, three, two]);
  await after(2, async () => { await w.say(two, "hello"); });
  await after(3, async () => { await w.ok("PATCH", `/api/messages/${message.id}`, { body: "edited" }); await w.ok("PATCH", `/api/conversations/${three}`, { title: "Renamed" }); });
  expect(await order()).toEqual([one, two, three]);

  await after(4, async () => { await w.ok("POST", `/api/conversations/${three}/pin`); });
  await after(5, async () => { expect((await w.ok("POST", `/api/conversations/${two}/pin`)).pinnedAt).toBeTruthy(); });
  expect(await order()).toEqual([three, two, one]);
  await w.ok("PATCH", "/api/conversations", { order: [two, three] });
  expect(await order()).toEqual([two, three, one]);
  await w.ok("POST", `/api/conversations/${two}/unpin`);
  expect(await order()).toEqual([three, one, two]);
  // Today's interface drags the whole list and asks for that order back.
  await w.ok("PATCH", "/api/conversations", { order: [two, one, three] });
  expect(await order("?sort=manual")).toEqual([two, one, three]);
  for (const bad of [[one], [one, one, two], [one, two, "x"], "x"]) expect((await w.call("PATCH", "/api/conversations", { order: bad })).status).toBe(400);
});

test("archived conversations are listed separately and can come back", async () => {
  const w = await writer();
  const [one, two] = [await w.start("One"), await w.start("Two")];
  const ids = async (query = "") => (await w.ok("GET", `/api/conversations${query}`)).map((item: { id: string }) => item.id);
  expect((await w.ok("POST", `/api/conversations/${one}/archive`)).archivedAt).toBeTruthy();
  expect([await ids(), await ids("?archived=true")]).toEqual([[two], [one]]);
  expect((await w.ok("POST", `/api/conversations/${one}/restore`)).archivedAt).toBeNull();
  expect(await ids("?archived=true")).toEqual([]);
});

test("an untitled conversation is named by its first message", async () => {
  const w = await writer();
  const id = await w.start();
  expect(await w.ok("GET", `/api/conversations/${id}`)).toMatchObject({ title: "Untitled conversation", titlePending: true });
  expect((await w.ok("GET", "/api/search?q=untitled")).groups).toEqual([]);
  expect((await w.say(id, "  I keep\nthinking about the old house by the sea")).conversationTitle).toBe("I keep thinking about the old");
  await w.say(id, "something else entirely");
  expect(await w.ok("GET", `/api/conversations/${id}`)).toMatchObject({ title: "I keep thinking about the old", titlePending: false });

  const named = await w.start("  ");
  await w.ok("PATCH", `/api/conversations/${named}`, { title: "Chosen" });
  expect((await w.say(named, "first words here")).conversationTitle).toBe("Chosen");
});

test("the last side used is remembered, and forgotten if the side is gone", async () => {
  const w = await writer();
  const id = await w.start("Side");
  const { updatedAt } = await w.ok("GET", `/api/conversations/${id}`);
  expect(await w.ok("PATCH", `/api/conversations/${id}`, { lastSideId: w.side("Teal") })).toMatchObject({ lastSideId: w.side("Teal"), updatedAt });
  for (const lastSideId of [w.side("Sand"), "x", null]) expect((await w.call("PATCH", `/api/conversations/${id}`, { lastSideId })).status).toBe(400);
  await rows("UPDATE conversations SET last_side_id = 'gone' WHERE id = ?", id);
  expect((await w.ok("GET", `/api/conversations/${id}`)).lastSideId).toBeNull();
});

test("preferences", async () => {
  const w = await writer([]);
  expect(await w.ok("GET", "/api/preferences")).toEqual({ appearance: "system", mirrorFlip: true, hidePreviews: false, onboarded: false });
  expect(await w.ok("PATCH", "/api/preferences", { appearance: "night", hidePreviews: true })).toEqual({ appearance: "night", mirrorFlip: true, hidePreviews: true, onboarded: false });
  expect(await w.ok("PATCH", "/api/preferences", { mirrorFlip: false })).toMatchObject({ appearance: "night", mirrorFlip: false });
  for (const bad of [{}, { appearance: "dark" }, { mirrorFlip: 1 }, { onboarded: true }]) expect((await w.call("PATCH", "/api/preferences", bad)).status).toBe(400);
});

test("requests at the same moment don't collide", async () => {
  const w = await writer();
  const id = await w.start("Busy");
  await Promise.all(Array.from({ length: 25 }, (_, index) => w.say(id, `message ${index}`)));
  expect(await w.read(id)).toHaveLength(25);
});
