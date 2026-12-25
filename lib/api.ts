import { and, eq } from "drizzle-orm";
import { isInvited } from "@/lib/access";
import { auth } from "@/lib/auth";
import type { Transaction } from "@/lib/db";
import { conversations, journalSides, messages } from "@/lib/db/schema";
import { purgeDeleted } from "@/lib/purge";

export const BODY_LIMIT = 256 * 1024;
export const IMPORT_LIMIT = 32 * 1024 * 1024;

/** Thrown by route code to answer with a status and a message for the user. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}
export const badRequest = (message: string) => new ApiError(400, message);
export const notFound = () => new ApiError(404, "Not found");

// Next.js passes no params at run time for routes without a [segment], whatever its types say.
type Context = { params: Promise<Record<string, string>> };
type Input = { owner: string; request: Request; id: string };

/**
 * Wraps a journal route: signed-in, invited users only; past-window deletions are purged
 * first; ApiErrors become JSON. `id` is the [id] path segment, or "" where there is none.
 */
export function route(handler: (input: Input) => Promise<Response>) {
  return async (request: Request, context: Context) => {
    try {
      const session = await auth();
      const owner = session?.user?.id;
      if (!owner) throw new ApiError(401, "Unauthorized");
      if (!isInvited(session.user?.email)) throw new ApiError(403, "This Google account isn’t invited to SelfTalk.", "not_invited");
      await purgeDeleted();
      const response = await handler({ owner, request, id: (await context.params)?.id ?? "" });
      if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      if (error instanceof ApiError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
      // Database errors quote the query's values, which can be journal text. Log only the type and place.
      const cause = error instanceof Error ? (error.cause as { code?: string } | undefined) : undefined;
      const place = (error instanceof Error && error.stack?.split("\n").find((line) => /^\s+at /.test(line))) || "";
      console.error(`${request.method} ${new URL(request.url).pathname.replace(/[0-9a-f-]{36}/g, ":id")} failed: ${error instanceof Error ? error.name : "unknown"} ${cause?.code ?? ""}${place}`);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}

export type Json = Record<string, unknown>;

/** Reads a JSON object from the request body, refusing anything over `limit` bytes. */
export async function readJson(request: Request, limit = BODY_LIMIT): Promise<Json> {
  const tooLarge = () => new ApiError(413, "That is too large to accept.");
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Counted while reading, because Content-Length can be missing.
  for await (const chunk of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw badRequest("The request isn’t valid JSON.");
  }
  if (!isObject(value)) throw badRequest("The request must be a JSON object.");
  return value;
}

export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

export async function ownedConversation(tx: Transaction, owner: string, id: unknown) {
  if (typeof id !== "string") throw badRequest("A conversation is required");
  const [conversation] = await tx.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.ownerId, owner))).limit(1);
  if (!conversation) throw notFound();
  return conversation;
}

/** A message in one of the owner's conversations, deleted or not. */
export async function ownedMessage(tx: Transaction, owner: string, id: string) {
  const [row] = await tx.select({ message: messages }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(and(eq(messages.id, id), eq(conversations.ownerId, owner))).limit(1);
  if (!row) throw notFound();
  return row.message;
}

export async function enabledSide(tx: Transaction, owner: string, id: unknown) {
  const [side] = typeof id === "string" ? await tx.select().from(journalSides).where(and(eq(journalSides.id, id), eq(journalSides.ownerId, owner), eq(journalSides.isEnabled, 1))).limit(1) : [];
  if (!side) throw badRequest("Choose an available side");
  return side;
}

/** Checks that `order` lists exactly the ids in one of `sets`, each once. */
export function checkOrder(order: unknown, ...sets: string[][]): string[] {
  const valid = Array.isArray(order) && new Set(order).size === order.length && sets.some((ids) => ids.length === order.length && ids.every((id) => order.includes(id)));
  if (!valid) throw badRequest("The order must list every item exactly once");
  return order;
}
