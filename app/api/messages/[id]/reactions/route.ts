import { and, eq } from "drizzle-orm";
import { badRequest, enabledSide, notFound, ownedMessage, readJson, route } from "@/lib/api";
import { write } from "@/lib/db";
import { messageReactions } from "@/lib/db/schema";
import { oneGrapheme } from "@/lib/text";

/** Adds the reaction, or removes it if this side already reacted that way. */
export const POST = route(async ({ owner, id, request }) => {
  const input = await readJson(request);
  const active = await write(async (tx) => {
    if ((await ownedMessage(tx, owner, id)).deletedAt) throw notFound();
    const side = await enabledSide(tx, owner, input.sideId);
    const reaction = oneGrapheme(input.reaction);
    if (!reaction) throw badRequest("A reaction must be a single emoji");
    const removed = await tx.delete(messageReactions).where(and(eq(messageReactions.messageId, id), eq(messageReactions.sideId, side.id), eq(messageReactions.reaction, reaction))).returning();
    if (!removed.length) await tx.insert(messageReactions).values({ messageId: id, sideId: side.id, reaction });
    return !removed.length;
  });
  return Response.json({ active });
});
