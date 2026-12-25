import { readdirSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { checkSignIn } from "@/lib/access";
import { call, METHODS, ROUTES, rows, writer } from "./client";

afterEach(() => vi.unstubAllEnvs());

const everyRoute = ROUTES.flatMap(([url, module]) => METHODS.filter((method) => module[method]).map((method) => ({ method, url: url.replace(":id", crypto.randomUUID()) })));

test("the route list covers every journal route", () => {
  const files = readdirSync("app/api", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("route.ts"));
  expect(files.length).toBe(ROUTES.length + 2); // plus auth and health
});

test.each(everyRoute)("signed out: $method $url is 401", async ({ method, url }) => {
  expect(await call(null, method, url, method === "GET" ? undefined : {})).toMatchObject({ status: 401, body: { error: "Unauthorized" } });
});

test.each(everyRoute.filter(({ method }) => method === "POST" || method === "PATCH"))("$method $url never answers bad input with 500", async ({ method, url }) => {
  const { call } = await writer();
  for (const raw of ["", "{", "null", "[]", "5", '"text"', "{}", '{"order":5,"sides":[null],"conversations":[7],"messages":{},"title":{},"body":[],"name":4,"isEnabled":"x","appearance":[],"reaction":{},"sideId":{},"conversationId":{},"authorSideId":[]}'])
    expect((await call(method, url, raw, true)).status, raw).toBeLessThan(500);
});

test("invalid JSON is 400", async () => {
  const { call } = await writer();
  for (const url of ["/api/conversations", "/api/messages", "/api/import", "/api/import/preview", "/api/onboarding"])
    for (const raw of ["", "{", "null", "[]"]) expect((await call("POST", url, raw, true)).status).toBe(400);
});

test("oversized requests are 413, with more room for imports", async () => {
  const { call } = await writer();
  const large = JSON.stringify({ title: "x".repeat(300 * 1024) });
  expect((await call("POST", "/api/conversations", large, true)).status).toBe(413);
  expect((await call("POST", "/api/import", large, true)).status).toBe(400); // read in full; just not an export
});

test("one person can't see or change another's journal", async () => {
  const [ana, ben] = [await writer(), await writer()];
  const conversationId = await ana.start("Ana private");
  const message = await ana.say(conversationId, "anasecret words");
  await ana.ok("POST", `/api/messages/${message.id}/reactions`, { sideId: ana.side("Blue"), reaction: "👍" });
  const benConversation = await ben.start("Ben");
  const benMessage = await ben.say(benConversation, "ben words");
  const before = JSON.stringify(await ana.ok("GET", "/api/export"), (key, value) => key === "exportedAt" ? 0 : value);

  const attempts: [string, string, unknown?][] = [
    ["GET", `/api/conversations/${conversationId}`], ["PATCH", `/api/conversations/${conversationId}`, { title: "Taken" }], ["DELETE", `/api/conversations/${conversationId}`],
    ["POST", `/api/conversations/${conversationId}/archive`], ["POST", `/api/conversations/${conversationId}/restore`], ["POST", `/api/conversations/${conversationId}/pin`], ["POST", `/api/conversations/${conversationId}/unpin`],
    ["GET", `/api/messages?conversationId=${conversationId}`], ["POST", "/api/messages", { conversationId, authorSideId: ben.side("Violet"), body: "hello" }],
    ["PATCH", `/api/messages/${message.id}`, { body: "changed" }], ["DELETE", `/api/messages/${message.id}`], ["POST", `/api/messages/${message.id}/restore`],
    ["POST", `/api/messages/${message.id}/reactions`, { sideId: ben.side("Violet"), reaction: "👎" }],
    ["PATCH", `/api/sides/${ana.side("Violet")}`, { name: "Taken" }], ["GET", `/api/search?q=words&sideId=${ana.side("Violet")}`],
  ];
  for (const [method, url, body] of attempts) expect((await ben.call(method, url, body)).status, `${method} ${url}`).toBe(404);

  const own = { conversationId: benConversation, authorSideId: ben.side("Violet"), body: "hello" };
  const refused: [string, string, unknown][] = [
    ["POST", "/api/messages", { ...own, authorSideId: ana.side("Violet") }], ["POST", "/api/messages", { ...own, replyToMessageId: message.id }],
    ["PATCH", `/api/messages/${benMessage.id}`, { authorSideId: ana.side("Violet") }], ["POST", `/api/messages/${benMessage.id}/reactions`, { sideId: ana.side("Violet"), reaction: "👎" }],
    ["PATCH", `/api/conversations/${benConversation}`, { lastSideId: ana.side("Violet") }],
    ["PATCH", "/api/conversations", { order: [conversationId] }], ["PATCH", "/api/conversations", { order: [benConversation, conversationId] }],
    ["PATCH", "/api/sides/order", { order: (await ana.ok("GET", "/api/sides")).map((side: { id: string }) => side.id) }],
  ];
  for (const [method, url, body] of refused) expect((await ben.call(method, url, body)).status, `${method} ${url}`).toBe(400);

  for (const url of ["/api/conversations", "/api/conversations?archived=true", "/api/export", "/api/export?format=markdown", "/api/search?q=anasecret", "/api/search?q=private", "/api/search?q=an"]) {
    const text = JSON.stringify((await ben.call("GET", url)).body);
    for (const secret of ["anasecret", "Ana private", conversationId, message.id, ana.user.id]) expect(text).not.toContain(secret);
  }

  // Ben imports Ana's file: he gets his own copy, and Ana's rows aren't touched or linked to.
  const file = await ana.ok("GET", "/api/export");
  expect((await ben.ok("POST", "/api/import", file)).messages).toMatchObject({ added: 1, skipped: 0 });
  expect(JSON.stringify((await ben.ok("GET", "/api/export")).messages)).not.toContain(message.id);
  await ben.ok("DELETE", "/api/data");
  expect(JSON.stringify(await ana.ok("GET", "/api/export"), (key, value) => key === "exportedAt" ? 0 : value)).toBe(before);
});

test("open mode lets anyone in", async () => {
  expect(checkSignIn("anyone@example.com", true)).toBe(true);
  expect(checkSignIn(null, false)).toBe(true);
});

test("allowlist mode refuses new sign-ins and existing sessions", async () => {
  const [ana, ben] = [await writer(), await writer()];
  vi.stubEnv("ACCESS_MODE", "allowlist");
  vi.stubEnv("ALLOWED_EMAILS", `someone@example.com, ${ana.user.email.toUpperCase()}`);
  expect((await ana.call("GET", "/api/sides")).status).toBe(200);
  expect(await ben.call("GET", "/api/sides")).toMatchObject({ status: 403, body: { code: "not_invited" } });
  expect((await ben.call("DELETE", "/api/data")).status).toBe(403);
  expect(checkSignIn(ana.user.email, true)).toBe(true);
  expect(checkSignIn(ana.user.email, false)).toBe("/?error=not_invited");
  expect(checkSignIn(ben.user.email, true)).toBe("/?error=not_invited");
  expect(checkSignIn(null, true)).toBe("/?error=not_invited");
  vi.stubEnv("ALLOWED_EMAILS", "");
  expect((await ana.call("GET", "/api/sides")).status).toBe(403);
  vi.stubEnv("ACCESS_MODE", "alowlist");
  expect((await ana.call("GET", "/api/sides")).status).toBe(403);
});

test("the health check answers without a session", async () => {
  expect(await (await health()).json()).toEqual({ ok: true });
});

test("an unexpected failure is logged without journal text", async () => {
  const { call, side, start } = await writer();
  const conversationId = await start("Log");
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await rows("CREATE TRIGGER broken BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'broken'); END");
  const response = await call("POST", "/api/messages", { conversationId, authorSideId: side("Violet"), body: "very private words" });
  await rows("DROP TRIGGER broken");
  expect(response.status).toBe(500);
  expect(JSON.stringify([log.mock.calls, response.body])).not.toContain("private words");
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
  // The write queue still works after a failure.
  expect((await call("POST", "/api/messages", { conversationId, authorSideId: side("Violet"), body: "next" })).status).toBe(201);
});
