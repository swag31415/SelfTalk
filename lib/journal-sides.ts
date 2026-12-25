import { asc, eq } from "drizzle-orm";
import { badRequest, ApiError } from "@/lib/api";
import { db, write, type Transaction } from "@/lib/db";
import { journalSides, preferences } from "@/lib/db/schema";
import { NAME_MAX, singleLine } from "@/lib/text";
import { FIXED_SIDES } from "@/lib/sides";

export type SideRow = typeof journalSides.$inferSelect;
type Reader = Pick<Transaction, "select">;

export const publicSide = ({ id, paletteKey, name, color, position, isEnabled, createdAt }: SideRow) => ({ id, paletteKey, name, color, position, isEnabled, createdAt });

export const sideRows = (tx: Reader, owner: string) =>
  tx.select().from(journalSides).where(eq(journalSides.ownerId, owner)).orderBy(asc(journalSides.position), asc(journalSides.createdAt));

/** Makes sure the owner has a side for every palette key, and returns all their sides. */
export async function ensureSides(tx: Transaction, owner: string): Promise<SideRow[]> {
  const existing = await sideRows(tx, owner);
  const missing = FIXED_SIDES.map((side, position) => ({ ...side, position })).filter(({ key }) => !existing.some((side) => side.paletteKey === key));
  if (!missing.length) return existing;
  const [preference] = await tx.select().from(preferences).where(eq(preferences.ownerId, owner)).limit(1);
  // New people start with every side off and choose theirs in onboarding.
  const isEnabled = !existing.length && preference?.onboarded ? 1 : 0;
  const names = new Set(existing.map((side) => side.name.toLowerCase()));
  await tx.insert(journalSides).values(missing.map(({ key, color, position }) => {
    let name: string = key;
    for (let number = 2; names.has(name.toLowerCase()); number++) name = `${key} ${number}`;
    names.add(name.toLowerCase());
    return { id: crypto.randomUUID(), ownerId: owner, paletteKey: key, name, color, position, isEnabled };
  }));
  return sideRows(tx, owner);
}

export async function sidesForOwner(owner: string) {
  const rows = await sideRows(db, owner);
  return rows.filter((side) => side.paletteKey).length === FIXED_SIDES.length ? rows : write((tx) => ensureSides(tx, owner));
}

/** Trims a new name. Blank means "back to the palette name". */
export function cleanName(value: unknown, fallback: string | null) {
  if (value !== undefined && value !== null && typeof value !== "string") throw badRequest("A name must be text");
  const name = singleLine(value ?? "") || fallback;
  if (!name) throw badRequest("A name is required");
  if (name.length > NAME_MAX) throw badRequest(`Names can have up to ${NAME_MAX} characters`);
  return name;
}

/** Applies new names (side id → name), refusing any that another of the owner's sides would share. */
export async function renameSides(tx: Transaction, sides: SideRow[], names: Map<string, string>) {
  for (const [id, name] of names) {
    if (sides.some((side) => side.id !== id && (names.get(side.id) ?? side.name).toLowerCase() === name.toLowerCase()))
      throw new ApiError(409, `You already have a side called “${name}”.`, "name_taken");
  }
  // In two steps, so that sides can swap names under the unique index.
  for (const id of names.keys()) await tx.update(journalSides).set({ name: `renaming ${id}` }).where(eq(journalSides.id, id));
  for (const [id, name] of names) await tx.update(journalSides).set({ name }).where(eq(journalSides.id, id));
}
