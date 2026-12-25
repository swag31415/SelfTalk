import { and, eq, isNull } from "drizzle-orm";
import { badRequest, enabledSide, ownedConversation, readJson, route } from "@/lib/api";
import { updateConversation } from "@/lib/conversation-state";
import { getConversation } from "@/lib/conversations";
import { db, write } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { cleanBody, publicMessage, readMessages } from "@/lib/messages";
import { titleFromMessage } from "@/lib/text";

export const GET = route(async ({ owner, request }) => {
  const { id } = await getConversation(owner, new URL(request.url).searchParams.get("conversationId") ?? "");
  return Response.json(await readMessages(db, owner, { conversationId: id }));
});

export const POST = route(async ({ owner, request }) => {
  const input = await readJson(request);
  const result = await write(async (tx) => {
    const conversation = await ownedConversation(tx, owner, input.conversationId);
    const side = await enabledSide(tx, owner, input.authorSideId);
    const body = cleanBody(input.body);
    const replyToMessageId = input.replyToMessageId || null;
    if (replyToMessageId) {
      const [original] = typeof replyToMessageId === "string" ? await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.id, replyToMessageId), eq(messages.conversationId, conversation.id), isNull(messages.deletedAt))).limit(1) : [];
      if (!original) throw badRequest("The message you’re replying to is no longer in this conversation");
    }
    const [message] = await tx.insert(messages).values({ id: crypto.randomUUID(), conversationId: conversation.id, authorSideId: side.id, body, replyToMessageId: replyToMessageId as string | null }).returning();
    const title = conversation.titleAuto ? titleFromMessage(body) : conversation.title;
    await updateConversation(tx, conversation.id, { title, titleAuto: false, lastSideId: side.id, updatedAt: message.createdAt });
    return { ...publicMessage(message), reactions: [], conversationTitle: title };
  });
  return Response.json(result, { status: 201 });
});
