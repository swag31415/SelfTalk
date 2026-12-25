import { and, eq, isNotNull, isNull, max } from "drizzle-orm";
import { setConversation } from "@/lib/conversation-state";
import { conversations } from "@/lib/db/schema";

// A newly pinned conversation goes below the ones already pinned.
export const POST = setConversation(async (conversation, tx) => {
  if (conversation.pinnedAt) return {};
  const [last] = await tx.select({ position: max(conversations.position) }).from(conversations).where(and(eq(conversations.ownerId, conversation.ownerId), isNotNull(conversations.pinnedAt), isNull(conversations.archivedAt)));
  return { pinnedAt: new Date(), position: (last.position ?? -1) + 1 };
});
