import { expect } from "vitest";
import * as archive from "@/app/api/conversations/[id]/archive/route";
import * as pin from "@/app/api/conversations/[id]/pin/route";
import * as unarchive from "@/app/api/conversations/[id]/restore/route";
import * as conversation from "@/app/api/conversations/[id]/route";
import * as unpin from "@/app/api/conversations/[id]/unpin/route";
import * as conversations from "@/app/api/conversations/route";
import * as data from "@/app/api/data/route";
import * as exporting from "@/app/api/export/route";
import * as preview from "@/app/api/import/preview/route";
import * as importing from "@/app/api/import/route";
import * as reactions from "@/app/api/messages/[id]/reactions/route";
import * as restore from "@/app/api/messages/[id]/restore/route";
import * as message from "@/app/api/messages/[id]/route";
import * as messages from "@/app/api/messages/route";
import * as onboarding from "@/app/api/onboarding/route";
import * as preferences from "@/app/api/preferences/route";
import * as search from "@/app/api/search/route";
import * as side from "@/app/api/sides/[id]/route";
import * as order from "@/app/api/sides/order/route";
import * as sides from "@/app/api/sides/route";
import { db } from "@/lib/db";
import { signedIn, type TestUser } from "./session";

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Every journal route, in matching order. The auth and health routes are the only ones left out. */
export const ROUTES: [string, Record<string, unknown>][] = [
  ["/api/conversations", conversations], ["/api/conversations/:id", conversation],
  ["/api/conversations/:id/archive", archive], ["/api/conversations/:id/restore", unarchive],
  ["/api/conversations/:id/pin", pin], ["/api/conversations/:id/unpin", unpin],
  ["/api/data", data], ["/api/export", exporting], ["/api/import", importing], ["/api/import/preview", preview],
  ["/api/messages", messages], ["/api/messages/:id", message], ["/api/messages/:id/reactions", reactions], ["/api/messages/:id/restore", restore],
  ["/api/onboarding", onboarding], ["/api/preferences", preferences], ["/api/search", search],
  ["/api/sides", sides], ["/api/sides/order", order], ["/api/sides/:id", side],
];
export const METHODS = ["GET", "POST", "PATCH", "DELETE"];

/** Calls a route the way the server would. `raw` sends a body as is. */
export async function call(user: TestUser | null, method: string, url: string, body?: unknown, raw = false) {
  signedIn.user = user;
  const { pathname } = new URL(url, "http://localhost");
  const [pattern, module] = ROUTES.find(([route]) => new RegExp(`^${route.replace(":id", "[^/]+")}$`).test(pathname))!;
  const id = pathname.split("/")[pattern.split("/").indexOf(":id")];
  // Like Next.js, which passes undefined to routes without a [segment].
  const params = (id === undefined ? undefined : Promise.resolve({ id })) as Promise<Record<string, string>>;
  const request = new Request(new URL(url, "http://localhost"), { method, body: raw ? body as string : body === undefined ? undefined : JSON.stringify(body) });
  const response = await (module[method] as Handler)(request, { params });
  const text = await response.text();
  const json = response.headers.get("content-type")?.includes("json");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, body: (json ? JSON.parse(text) : text) as any, headers: response.headers };
}

let users = 0;

export async function newUser(): Promise<TestUser> {
  const user = { id: crypto.randomUUID(), email: `writer${++users}@example.com` };
  await rows("INSERT INTO users (id, name, email) VALUES (?, 'Test Writer', ?)", user.id, user.email);
  return user;
}

export async function rows(query: string, ...args: (string | number | null)[]) {
  return (await db.$client.execute({ sql: query, args })).rows;
}

/** A user whose requests must succeed, with shortcuts for common steps. */
export async function writer(chosen = ["Violet", "Blue", "Teal"]) {
  const user = await newUser();
  const ok = async (method: string, url: string, body?: unknown) => {
    const response = await call(user, method, url, body);
    expect(response.status, `${method} ${url}: ${JSON.stringify(response.body)}`).toBeLessThan(300);
    return response.body;
  };
  if (chosen.length) await ok("POST", "/api/onboarding", { sides: chosen.map((paletteKey) => ({ paletteKey })) });
  const sideList = await ok("GET", "/api/sides") as { id: string; paletteKey: string }[];
  const side = (key: string) => sideList.find((item) => item.paletteKey === key)!.id;
  return {
    user, ok, side,
    call: (method: string, url: string, body?: unknown, raw = false) => call(user, method, url, body, raw),
    start: async (title?: string) => (await ok("POST", "/api/conversations", { title })).id as string,
    say: async (conversationId: string, body: string, key = "Violet", replyToMessageId?: string) =>
      await ok("POST", "/api/messages", { conversationId, authorSideId: side(key), body, replyToMessageId }),
    read: async (conversationId: string) => await ok("GET", `/api/messages?conversationId=${conversationId}`),
  };
}
