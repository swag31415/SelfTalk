import { eq } from "drizzle-orm";
import { badRequest, notFound, readJson, route } from "@/lib/api";
import { write } from "@/lib/db";
import { journalSides } from "@/lib/db/schema";
import { cleanName, ensureSides, publicSide, renameSides } from "@/lib/journal-sides";

export const PATCH = route(async ({ owner, id, request }) => {
  const input = await readJson(request);
  if (input.name === undefined && input.isEnabled === undefined) throw badRequest("Send a name or isEnabled to change");
  if (input.isEnabled !== undefined && ![true, false, 0, 1].includes(input.isEnabled as boolean)) throw badRequest("isEnabled must be true or false");
  const updated = await write(async (tx) => {
    const sides = await ensureSides(tx, owner);
    const side = sides.find((item) => item.id === id);
    if (!side) throw notFound();
    if (input.name !== undefined) await renameSides(tx, sides, new Map([[id, cleanName(input.name, side.paletteKey)]]));
    if (input.isEnabled !== undefined) {
      if (!input.isEnabled && side.isEnabled && sides.filter((item) => item.isEnabled).length <= 1) throw badRequest("Keep at least one side available");
      await tx.update(journalSides).set({ isEnabled: input.isEnabled ? 1 : 0 }).where(eq(journalSides.id, id));
    }
    const [row] = await tx.select().from(journalSides).where(eq(journalSides.id, id));
    return row;
  });
  return Response.json(publicSide(updated));
});
