import { eq } from "drizzle-orm";
import { ApiError, badRequest, isObject, readJson, route } from "@/lib/api";
import { write } from "@/lib/db";
import { journalSides, preferences } from "@/lib/db/schema";
import { cleanName, ensureSides, publicSide, renameSides, sideRows } from "@/lib/journal-sides";
import { paletteKey } from "@/lib/sides";

/** First-run setup: turns on the chosen sides, turns the rest off, and marks the person as onboarded. */
export const POST = route(async ({ owner, request }) => {
  const input = await readJson(request);
  if (!Array.isArray(input.sides)) throw badRequest("Choose at least two sides");
  const chosen = new Map<string, string>();
  for (const item of input.sides) {
    const key = isObject(item) ? paletteKey(item.paletteKey) : null;
    if (!key) throw badRequest("Unknown palette key");
    if (chosen.has(key)) throw badRequest("Each side can be chosen only once");
    chosen.set(key, cleanName(item.name, key));
  }
  if (chosen.size < 2) throw badRequest("Choose at least two sides");
  const sides = await write(async (tx) => {
    const [preference] = await tx.select().from(preferences).where(eq(preferences.ownerId, owner)).limit(1);
    if (preference?.onboarded) throw new ApiError(409, "You have already set up your sides.", "already_onboarded");
    const existing = await ensureSides(tx, owner);
    const picked = existing.filter((side) => side.paletteKey && chosen.has(side.paletteKey));
    await renameSides(tx, existing, new Map(picked.map((side) => [side.id, chosen.get(side.paletteKey!)!])));
    await tx.update(journalSides).set({ isEnabled: 0 }).where(eq(journalSides.ownerId, owner));
    for (const side of picked) await tx.update(journalSides).set({ isEnabled: 1 }).where(eq(journalSides.id, side.id));
    await tx.insert(preferences).values({ ownerId: owner, onboarded: true }).onConflictDoUpdate({ target: preferences.ownerId, set: { onboarded: true } });
    return sideRows(tx, owner);
  });
  return Response.json({ onboarded: true, sides: sides.map(publicSide) }, { status: 201 });
});
