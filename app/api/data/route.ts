import { and, eq, exists, inArray, ne, notExists, or } from "drizzle-orm";
import { route } from "@/lib/api";
import { write } from "@/lib/db";
import { conversations, importMap, journalSides, messageReactions, messages, preferences } from "@/lib/db/schema";
import { deleteMessages } from "@/lib/messages";

/** Deletes everything traceable to the owner. Triggers clear the search index. */
export const DELETE = route(async ({ owner }) => {
  await write(async (tx) => {
    const ownSides = tx.select({ id: journalSides.id }).from(journalSides).where(eq(journalSides.ownerId, owner));
    const conversation = (whose: ReturnType<typeof eq>) => tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.id, messages.conversationId), whose));
    await deleteMessages(tx, or(
      exists(conversation(eq(conversations.ownerId, owner))),
      // Messages left behind by conversations deleted in older versions.
      and(inArray(messages.authorSideId, ownSides), notExists(conversation(ne(conversations.ownerId, owner)))),
    )!);
    await tx.delete(messageReactions).where(inArray(messageReactions.sideId, ownSides));
    await tx.delete(conversations).where(eq(conversations.ownerId, owner));
    await tx.delete(importMap).where(eq(importMap.ownerId, owner));
    await tx.delete(journalSides).where(eq(journalSides.ownerId, owner));
    await tx.delete(preferences).where(eq(preferences.ownerId, owner));
  });
  return new Response(null, { status: 204 });
});
