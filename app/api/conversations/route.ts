import { and, eq, isNull } from "drizzle-orm";
import { badRequest, checkOrder, readJson, route } from "@/lib/api";
import { updateConversation } from "@/lib/conversation-state";
import { getConversation, listConversations } from "@/lib/conversations";
import { db, write } from "@/lib/db";
import { conversations } from "@/lib/db/schema";
import { TITLE_MAX, truncate, UNTITLED } from "@/lib/text";

export const GET = route(async ({ owner, request }) => {
  const query = new URL(request.url).searchParams;
  return Response.json(await listConversations(db, owner, { archived: query.get("archived") === "true", manual: query.get("sort") === "manual" }));
});

export const POST = route(async ({ owner, request }) => {
  const input = await readJson(request);
  if (input.title !== undefined && input.title !== null && typeof input.title !== "string") throw badRequest("A title must be text");
  const title = truncate((input.title ?? "").trim(), TITLE_MAX);
  const id = crypto.randomUUID();
  // Without a title, the first message names the conversation.
  await write(async (tx) => { await tx.insert(conversations).values({ id, ownerId: owner, title: title || UNTITLED, titleAuto: !title }); });
  return Response.json(await getConversation(owner, id), { status: 201 });
});

/** Saves the manual order of the pinned conversations, or of all of them (today's interface). */
export const PATCH = route(async ({ owner, request }) => {
  const input = await readJson(request);
  const order = await write(async (tx) => {
    const active = await tx.select({ id: conversations.id, pinnedAt: conversations.pinnedAt }).from(conversations).where(and(eq(conversations.ownerId, owner), isNull(conversations.archivedAt)));
    const ids = checkOrder(input.order, active.filter((item) => item.pinnedAt).map((item) => item.id), active.map((item) => item.id));
    for (const [position, id] of ids.entries()) await updateConversation(tx, id, { position });
    return ids;
  });
  return Response.json({ order });
});
