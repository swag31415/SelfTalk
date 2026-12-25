import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { badRequest } from "@/lib/api";
import type { Transaction } from "@/lib/db";
import { conversations, messageReactions, messages } from "@/lib/db/schema";
import { MESSAGE_MAX } from "@/lib/text";

type Reader = Pick<Transaction, "select">;

export const publicMessage = ({ id, conversationId, authorSideId, body, kind, replyToMessageId, createdAt, editedAt }: typeof messages.$inferSelect) => ({ id, conversationId, authorSideId, body, kind, replyToMessageId, createdAt, editedAt });

/** The owner's visible messages, oldest first, with their reactions. */
export async function readMessages(tx: Reader, owner: string, filter: { conversationId?: string; id?: string } = {}) {
  const where = and(
    eq(conversations.ownerId, owner), isNull(messages.deletedAt),
    filter.conversationId ? eq(messages.conversationId, filter.conversationId) : undefined,
    filter.id ? eq(messages.id, filter.id) : undefined,
  );
  const rows = await tx.select({ message: messages }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(where).orderBy(asc(messages.createdAt), sql`${messages}.rowid`);
  const reactions = await tx.select({ reaction: messageReactions }).from(messageReactions).innerJoin(messages, eq(messages.id, messageReactions.messageId)).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(where).orderBy(asc(messageReactions.createdAt), sql`${messageReactions}.rowid`);
  const byMessage = Map.groupBy(reactions.map((row) => row.reaction), (reaction) => reaction.messageId);
  return rows.map(({ message }) => ({ ...publicMessage(message), reactions: byMessage.get(message.id) ?? [] }));
}

export function cleanBody(value: unknown) {
  const body = typeof value === "string" ? value.trim() : "";
  if (!body) throw badRequest("A message is required");
  if (body.length > MESSAGE_MAX) throw badRequest(`Messages can have up to ${MESSAGE_MAX.toLocaleString("en-US")} characters`);
  return body;
}

export async function deleteMessages(tx: Transaction, where: ReturnType<typeof eq>) {
  await tx.delete(messageReactions).where(inArray(messageReactions.messageId, tx.select({ id: messages.id }).from(messages).where(where)));
  await tx.delete(messages).where(where);
}
