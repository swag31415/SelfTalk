import { beforeAll, expect, test } from "vitest";
import { snippet } from "@/lib/search";
import { rows, writer } from "./client";

let w: Awaited<ReturnType<typeof writer>>;
let house: string;
let garden: string;
const find = async (q: string, more = "") => (await w.ok("GET", `/api/search?q=${encodeURIComponent(q)}${more}`)).groups as { conversation: { id: string; title: string }; titleHighlights: number[][]; hits: { messageId: string; snippet: { text: string; highlights: [number, number][] } }[] }[];
const marked = (groups: Awaited<ReturnType<typeof find>>) => groups.flatMap((group) => group.hits.flatMap(({ snippet }) => snippet.highlights.map(([from, to]) => snippet.text.slice(from, to))));

beforeAll(async () => {
  w = await writer();
  house = await w.start("The old house");
  garden = await w.start("Garden notes");
  await w.say(house, "The kitchen smelled of cinnamon");
  await w.say(house, 'She said "never again" AND left (maybe) NOT* sure', "Blue");
  await w.say(garden, "Cinnamon ferns by the wall, 100% green_leaf 😀 ok", "Blue");
  await w.say(garden, "ÉCLAIR and 日本語のメモ");
});

test("finds messages in any case, grouped by conversation, with highlight offsets", async () => {
  const groups = await find("CINNAMON");
  expect(groups.map((group) => group.conversation.id)).toEqual([garden, house]);
  expect(marked(groups)).toEqual(["Cinnamon", "cinnamon"]);
  expect(marked(await find("éclair"))).toEqual(["ÉCLAIR"]);
  expect(marked(await find("本語の"))).toEqual(["本語の"]);
  expect(marked(await find("cinnamon wall"))).toEqual(["Cinnamon", "wall"]);
  expect(await find("cinnamon missing")).toEqual([]);
});

test("short words and emoji work too", async () => {
  expect(marked(await find("😀"))).toEqual(["😀"]);
  expect(marked(await find("0%"))).toEqual(["0%"]);
  expect(marked(await find("n_l"))).toEqual(["n_l"]);
  expect(await find("%%")).toEqual([]);
  expect(marked(await find("OK ferns"))).toEqual(["ferns", "ok"]);
});

test("titles match, unless filtering by side or date", async () => {
  expect(await find("old house")).toMatchObject([{ conversation: { id: house }, titleHighlights: [[4, 7], [8, 13]], hits: [] }]);
  expect(await find("old house", `&sideId=${w.side("Violet")}`)).toEqual([]);
  await w.ok("PATCH", `/api/conversations/${house}`, { title: "Harbour" });
  expect(await find("old house")).toEqual([]);
  expect(await find("harbour")).toHaveLength(1);
});

test("search syntax is plain text", async () => {
  for (const q of ['"never again"', "AND", "NOT*", "(maybe)", '"', "'", "NEAR(a b)", "body:never", "^never", "a OR b", "-never", "never*", "\\", "a\u0000b", "[", "{x}", "/", "$^", "--", "; DROP TABLE messages"])
    expect((await w.call("GET", `/api/search?q=${encodeURIComponent(q)}`)).status, q).toBe(200);
  expect(marked(await find('"never again"'))).toEqual(['"never', 'again"']);
  for (const q of ["", "  ", "\u0000", "x".repeat(201)]) expect((await w.call("GET", `/api/search?q=${encodeURIComponent(q)}`)).status).toBe(400);
});

test("filters by side and date", async () => {
  expect((await find("cinnamon", `&sideId=${w.side("Blue")}`)).map((group) => group.conversation.id)).toEqual([garden]);
  await rows("UPDATE messages SET created_at = ? WHERE conversation_id = ?", Date.parse("2026-01-10T12:00:00Z"), house);
  expect((await find("cinnamon", "&from=2026-01-10&to=2026-01-10")).map((group) => group.conversation.id)).toEqual([house]);
  expect(await find("cinnamon", "&to=2026-01-10T11:59:59Z")).toEqual([]);
  expect((await w.call("GET", "/api/search?q=cinnamon&from=soon")).status).toBe(400);
});

test("edits and deletes reach the index", async () => {
  const message = await w.say(garden, "marmalade");
  await w.ok("PATCH", `/api/messages/${message.id}`, { body: "chutney" });
  expect([await find("marmalade"), (await find("chutney")).length]).toEqual([[], 1]);
  await w.ok("DELETE", `/api/messages/${message.id}`);
  expect(await find("chutney")).toEqual([]);
  expect(await rows("INSERT INTO search_fts (search_fts) VALUES ('integrity-check')")).toEqual([]);
});

test("snippets centre on the match without splitting emoji", () => {
  const body = `${"😀".repeat(100)}needle${"😀".repeat(200)}`;
  const { text, highlights, startsMidway, endsMidway } = snippet(body, ["needle"]);
  expect(text.isWellFormed()).toBe(true);
  expect(text.slice(...highlights[0])).toBe("needle");
  expect([startsMidway, endsMidway]).toEqual([true, true]);
});
