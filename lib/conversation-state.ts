import { eq } from "drizzle-orm";
import { ownedConversation, route } from "@/lib/api";
import { getConversation } from "@/lib/conversations";
import { write, type Transaction } from "@/lib/db";
import { conversations } from "@/lib/db/schema";

type Conversation = typeof conversations.$inferSelect;
type Changes = Partial<Conversation>;

export async function updateConversation(tx: Transaction, id: string, changes: Changes) {
  if (Object.keys(changes).length) await tx.update(conversations).set(changes).where(eq(conversations.id, id));
}

/** A route that changes one of the owner's conversations and returns it. */
export const setConversation = (changes: (conversation: Conversation, tx: Transaction) => Changes | Promise<Changes>) =>
  route(async ({ owner, id }) => {
    await write(async (tx) => {
      const conversation = await ownedConversation(tx, owner, id);
      await updateConversation(tx, id, await changes(conversation, tx));
    });
    return Response.json(await getConversation(owner, id));
  });
