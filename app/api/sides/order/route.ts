import { eq } from "drizzle-orm";
import { checkOrder, readJson, route } from "@/lib/api";
import { write } from "@/lib/db";
import { journalSides } from "@/lib/db/schema";
import { ensureSides, publicSide, sideRows } from "@/lib/journal-sides";

/** Saves the order of the rail. `order` lists every side id once. */
export const PATCH = route(async ({ owner, request }) => {
  const input = await readJson(request);
  const sides = await write(async (tx) => {
    const order = checkOrder(input.order, (await ensureSides(tx, owner)).map((side) => side.id));
    for (const [position, id] of order.entries()) await tx.update(journalSides).set({ position }).where(eq(journalSides.id, id));
    return sideRows(tx, owner);
  });
  return Response.json(sides.map(publicSide));
});
