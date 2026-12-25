import { eq } from "drizzle-orm";
import { badRequest, readJson, route } from "@/lib/api";
import { db, write } from "@/lib/db";
import { preferences } from "@/lib/db/schema";

const APPEARANCES = ["night", "day", "system"];

async function read(owner: string) {
  const [value] = await db.select().from(preferences).where(eq(preferences.ownerId, owner)).limit(1);
  const { appearance, mirrorFlip, hidePreviews, onboarded } = value ?? { appearance: "system", mirrorFlip: true, hidePreviews: false, onboarded: false };
  return { appearance, mirrorFlip, hidePreviews, onboarded };
}

export const GET = route(async ({ owner }) => Response.json(await read(owner)));

export const PATCH = route(async ({ owner, request }) => {
  const input = await readJson(request);
  const changes: Partial<typeof preferences.$inferInsert> = {};
  if (input.appearance !== undefined) {
    if (!APPEARANCES.includes(input.appearance as string)) throw badRequest("appearance must be night, day or system");
    changes.appearance = input.appearance as string;
  }
  for (const key of ["mirrorFlip", "hidePreviews"] as const) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "boolean") throw badRequest(`${key} must be true or false`);
    changes[key] = input[key];
  }
  if (!Object.keys(changes).length) throw badRequest("Send appearance, mirrorFlip or hidePreviews to change");
  await write(async (tx) => { await tx.insert(preferences).values({ ownerId: owner, ...changes }).onConflictDoUpdate({ target: preferences.ownerId, set: changes }); });
  return Response.json(await read(owner));
});
