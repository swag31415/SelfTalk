import { eq } from "drizzle-orm";
import { ApiError, ownedMessage, route } from "@/lib/api";
import { db, write } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { readMessages } from "@/lib/messages";

export const POST = route(async ({ owner, id }) => {
  await write(async (tx) => {
    const message = await ownedMessage(tx, owner, id);
    if (!message.deletedAt) return;
    if (!message.purgeAfter || message.purgeAfter <= new Date()) throw new ApiError(404, "This message can no longer be restored.");
    await tx.update(messages).set({ deletedAt: null, purgeAfter: null }).where(eq(messages.id, id));
  });
  return Response.json((await readMessages(db, owner, { id }))[0]);
});
