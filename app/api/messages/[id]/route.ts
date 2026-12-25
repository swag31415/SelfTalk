import { eq } from "drizzle-orm";
import { badRequest, enabledSide, notFound, ownedMessage, readJson, route } from "@/lib/api";
import { updateConversation } from "@/lib/conversation-state";
import { db, write } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { cleanBody, readMessages } from "@/lib/messages";
import { undoWindowMs } from "@/lib/purge";

export const PATCH = route(async ({ owner, id, request }) => {
  const input = await readJson(request);
  if (input.body === undefined && input.authorSideId === undefined) throw badRequest("Send a body or authorSideId to change");
  await write(async (tx) => {
    const message = await ownedMessage(tx, owner, id);
    if (message.deletedAt) throw notFound();
    const now = new Date();
    const changes: Partial<typeof messages.$inferInsert> = {};
    if (input.authorSideId !== undefined) changes.authorSideId = (await enabledSide(tx, owner, input.authorSideId)).id;
    if (input.body !== undefined) {
      const body = cleanBody(input.body);
      if (body !== message.body) Object.assign(changes, { body, editedAt: now });
    }
    if (!Object.keys(changes).length) return;
    await tx.update(messages).set(changes).where(eq(messages.id, id));
    await updateConversation(tx, message.conversationId, { updatedAt: now });
  });
  return Response.json((await readMessages(db, owner, { id }))[0]);
});

/** Hides the message now. It can be restored until restoreUntil, and is then removed for good. */
export const DELETE = route(async ({ owner, id }) => {
  const restoreUntil = await write(async (tx) => {
    const message = await ownedMessage(tx, owner, id);
    if (message.deletedAt) throw notFound();
    const now = new Date();
    const purgeAfter = new Date(now.getTime() + undoWindowMs());
    await tx.update(messages).set({ deletedAt: now, purgeAfter }).where(eq(messages.id, id));
    return purgeAfter;
  });
  return Response.json({ id, restoreUntil });
});
