import { lte } from "drizzle-orm";
import { db, write } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { deleteMessages } from "@/lib/messages";

/** How long a deleted message can be restored. */
export const undoWindowMs = () => {
  const seconds = Number(process.env.MESSAGE_UNDO_SECONDS || 10);
  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : 10) * 1000;
};

/**
 * Removes messages whose undo window has passed. Messages deleted before undo existed have
 * no purge_after, so they never match.
 */
export async function purgeDeleted() {
  const due = lte(messages.purgeAfter, new Date());
  const [any] = await db.select({ id: messages.id }).from(messages).where(due).limit(1);
  if (!any) return;
  await write((tx) => deleteMessages(tx, due));
}
