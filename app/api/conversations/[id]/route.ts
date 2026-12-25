import { eq } from "drizzle-orm";
import { badRequest, enabledSide, ownedConversation, readJson, route } from "@/lib/api";
import { updateConversation } from "@/lib/conversation-state";
import { getConversation } from "@/lib/conversations";
import { write } from "@/lib/db";
import { conversations, messages } from "@/lib/db/schema";
import { deleteMessages } from "@/lib/messages";
import { TITLE_MAX, truncate } from "@/lib/text";

export const GET = route(async ({ owner, id }) => Response.json(await getConversation(owner, id)));

export const PATCH = route(async ({ owner, id, request }) => {
  const input = await readJson(request);
  await write(async (tx) => {
    await ownedConversation(tx, owner, id);
    const changes: Partial<typeof conversations.$inferInsert> = {};
    if (input.title !== undefined) {
      const title = typeof input.title === "string" ? truncate(input.title.trim(), TITLE_MAX) : "";
      if (!title) throw badRequest("A title is required");
      Object.assign(changes, { title, titleAuto: false });
    }
    if (input.lastSideId !== undefined) changes.lastSideId = (await enabledSide(tx, owner, input.lastSideId)).id;
    if (!Object.keys(changes).length) throw badRequest("Send a title or lastSideId to change");
    await updateConversation(tx, id, changes);
  });
  return Response.json(await getConversation(owner, id));
});

export const DELETE = route(async ({ owner, id }) => {
  await write(async (tx) => {
    await ownedConversation(tx, owner, id);
    await deleteMessages(tx, eq(messages.conversationId, id));
    await tx.delete(conversations).where(eq(conversations.id, id));
  });
  return new Response(null, { status: 204 });
});
