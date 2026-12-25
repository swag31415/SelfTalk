import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { badRequest, isObject, type Json } from "@/lib/api";
import type { Transaction } from "@/lib/db";
import { conversations, importMap, journalSides, messageReactions, messages, preferences } from "@/lib/db/schema";
import { EXPORT_VERSION } from "@/lib/export";
import { ensureSides, renameSides, type SideRow } from "@/lib/journal-sides";
import { deleteMessages } from "@/lib/messages";
import { FIXED_SIDES, paletteKey, type PaletteKey } from "@/lib/sides";
import { MESSAGE_MAX, NAME_MAX, oneGrapheme, singleLine, TITLE_MAX, truncate } from "@/lib/text";

type Kind = "conversation" | "message";
/** `key` identifies a row across imports: its id in the file, or a hash of its content if it has none. */
type Entry<T> = T & { key: string; sourceId: string | null };
type SourceSide = { id: string; key: PaletteKey; name: string; position: number; isEnabled: boolean };
type SourceReaction = { messageId: string; sideId: string; reaction: string | null; createdAt: Date | null };

const text = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : "";
const integer = (value: unknown) => Number.isSafeInteger(value) ? value as number : 0;

function date(value: unknown, where: string) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = typeof value === "string" || typeof value === "number" ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) throw badRequest(`${where} is not a valid date`);
  return parsed;
}

function list(data: Json, name: string, optional = false) {
  const value = data[name];
  if (optional && (value === undefined || value === null)) return [];
  if (!Array.isArray(value) || !value.every(isObject)) throw badRequest("This isn’t a SelfTalk export");
  return value;
}

/** Gives every row a key, numbering repeats so that identical rows in one file all survive. */
function keyed<T extends object>(rows: Json[], parse: (row: Json, where: string) => T, name: string, contentOf: (row: Json) => unknown[]): Entry<T>[] {
  const seen = new Map<string, number>();
  return rows.map((row, position) => {
    const sourceId = text(row.id) || null;
    const base = sourceId ? `id:${sourceId}` : `hash:${createHash("sha256").update(JSON.stringify(contentOf(row))).digest("hex")}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { ...parse(row, `${name}[${position}]`), key: count === 1 ? base : `${base}#${count}`, sourceId: count === 1 ? sourceId : null };
  });
}

const channels = (color: string) => /^#[0-9a-f]{6}$/i.test(color) ? [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16)) : [128, 128, 128];
const distance = (a: string, b: string) => { const other = channels(b); return channels(a).reduce((sum, value, index) => sum + (value - other[index]) ** 2, 0); };

/** Matches imported sides to the fixed 16: by palette key, then name, then nearest free colour. */
function parseSides(rows: Json[]): SourceSide[] {
  const matches = rows.map((row) => paletteKey(row.paletteKey) ?? paletteKey(row.name));
  const free = new Set<PaletteKey>(FIXED_SIDES.map((side) => side.key).filter((key) => !matches.includes(key)));
  return rows.map((row, index) => {
    let key = matches[index];
    if (!key) {
      const color = text(row.color);
      const choices = FIXED_SIDES.filter((side) => !free.size || free.has(side.key));
      key = choices.reduce((best, side) => distance(color, side.color) < distance(color, best.color) ? side : best).key;
      free.delete(key);
    }
    // Exports from before the fixed grid marked a side as off by archiving it.
    const isEnabled = row.isEnabled === undefined ? !row.archivedAt : Boolean(row.isEnabled);
    return { id: text(row.id), key, name: truncate(singleLine(text(row.name)), NAME_MAX).trim() || key, position: integer(row.position), isEnabled };
  });
}

/** Checks an export file. Accepts version 1 (before palette keys) and the current version. */
export function parseExport(data: Json) {
  if (data.version !== undefined && (!Number.isInteger(data.version) || (data.version as number) > EXPORT_VERSION)) throw badRequest("This export comes from a newer version of SelfTalk");
  return {
    sides: parseSides(list(data, "sides")),
    conversations: keyed(list(data, "conversations"), (row, where) => ({
      title: truncate(text(row.title).trim(), TITLE_MAX) || "Imported conversation", titlePending: row.titlePending === true, position: integer(row.position),
      createdAt: date(row.createdAt, `${where}.createdAt`), updatedAt: date(row.updatedAt, `${where}.updatedAt`),
      archivedAt: date(row.archivedAt, `${where}.archivedAt`), pinnedAt: date(row.pinnedAt, `${where}.pinnedAt`), lastSideId: text(row.lastSideId),
    }), "conversations", (row) => [row.title, row.createdAt]),
    messages: keyed(list(data, "messages"), (row, where) => {
      if (typeof row.body !== "string") throw badRequest(`${where}.body must be text`);
      return {
        conversationId: text(row.conversationId), authorSideId: text(row.authorSideId), body: row.body, replyToMessageId: text(row.replyToMessageId) || null,
        createdAt: date(row.createdAt, `${where}.createdAt`), editedAt: date(row.editedAt, `${where}.editedAt`), deletedAt: date(row.deletedAt, `${where}.deletedAt`),
      };
    }, "messages", (row) => [row.conversationId, row.authorSideId, row.body, row.createdAt]),
    reactions: list(data, "reactions", true).map((row, position): SourceReaction => ({ messageId: text(row.messageId), sideId: text(row.sideId), reaction: oneGrapheme(row.reaction), createdAt: date(row.createdAt, `reactions[${position}].createdAt`) })),
    preferences: isObject(data.preferences) ? data.preferences : null,
  };
}

/** Works out what importing would do, without writing anything. */
export async function planImport(tx: Pick<Transaction, "select">, owner: string, file: ReturnType<typeof parseExport>) {
  const ownConversations = new Set((await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.ownerId, owner))).map((row) => row.id));
  const ownMessages = await tx.select({ id: messages.id, purgeAfter: messages.purgeAfter }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(eq(conversations.ownerId, owner));
  // A message waiting out its undo window counts as gone: the import adds it again, and the old row goes now.
  const pending = new Set(ownMessages.filter((row) => row.purgeAfter).map((row) => row.id));
  const present = { conversation: ownConversations, message: new Set(ownMessages.filter((row) => !row.purgeAfter).map((row) => row.id)) };
  const imported = new Map((await tx.select().from(importMap).where(eq(importMap.ownerId, owner))).map((row) => [`${row.kind}/${row.sourceId}`, row.targetId]));
  const replaced = new Set<string>();

  /** The local id for a row, and whether it is already here (imported before, or this very journal's own). */
  function resolve(kind: Kind, entry: Entry<object>) {
    for (const id of [imported.get(`${kind}/${entry.key}`), entry.sourceId]) {
      if (id && present[kind].has(id)) return { id, isNew: false };
      if (id && kind === "message" && pending.has(id)) replaced.add(id);
    }
    return { id: crypto.randomUUID() as string, isNew: true };
  }

  const sideKeys = new Map(file.sides.map((side) => [side.id, side.key]));
  const conversationPlan = file.conversations.map((source) => ({ source, ...resolve("conversation", source) }));
  const conversationIds = new Map(conversationPlan.filter(({ source }) => source.sourceId).map(({ source, id }) => [source.sourceId!, id]));
  const placeable = file.messages.filter((message) => conversationIds.has(message.conversationId) && sideKeys.has(message.authorSideId) && message.body.trim());
  const messagePlan = placeable.map((source) => ({ source, ...resolve("message", source) }));
  const messageIds = new Map(messagePlan.filter(({ source }) => source.sourceId).map(({ source, id }) => [source.sourceId!, id]));
  const newMessages = messagePlan.filter((item) => item.isNew);

  // Reactions come along with new messages only, so a second import can't bring back one that was removed.
  const newIds = new Set(newMessages.map((item) => item.id));
  const usable = file.reactions.filter((item) => item.reaction && messageIds.has(item.messageId) && sideKeys.has(item.sideId));
  const reactionPlan = new Map(usable.filter((item) => newIds.has(messageIds.get(item.messageId)!)).map((item) => [JSON.stringify([messageIds.get(item.messageId), sideKeys.get(item.sideId), item.reaction]), item]));

  const count = <T extends { isNew: boolean }>(items: T[]) => ({ added: items.filter((item) => item.isNew).length, skipped: items.filter((item) => !item.isNew).length });
  return {
    sideKeys, conversationIds, messageIds, replaced: [...replaced],
    conversations: conversationPlan.filter((item) => item.isNew), messages: newMessages, reactions: [...reactionPlan.values()],
    // Side names and switches are restored into an empty journal, and never overwrite one in use.
    restoreSettings: !ownConversations.size && file.sides.length > 0,
    summary: {
      conversations: count(conversationPlan),
      messages: {
        ...count(messagePlan),
        /** Can't be imported: the file has no such conversation or side, or the text is empty. */
        unplaced: file.messages.length - placeable.length,
        /** Longer than the limit for new messages. Imported in full. */
        overLimit: newMessages.filter(({ source }) => source.body.length > MESSAGE_MAX).length,
        /** Already deleted when the file was made. Imported as deleted, so not shown anywhere. */
        deleted: newMessages.filter(({ source }) => source.deletedAt).length,
      },
      reactions: { added: reactionPlan.size, skipped: file.reactions.length - reactionPlan.size },
      settingsRestored: !ownConversations.size && file.sides.length > 0,
    },
  };
}

function chunks<T>(rows: T[], size = 200) {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, (index + 1) * size));
}

async function restoreSettings(tx: Transaction, owner: string, sides: SideRow[], file: ReturnType<typeof parseExport>) {
  const wanted = new Map(file.sides.toReversed().map((side) => [side.key, side]));
  const byKey = new Map(sides.map((side) => [side.paletteKey, side]));
  const unique = (names: Map<string, string>) => new Set([...names.values()].map((name) => name.toLowerCase())).size === names.size;
  const current = new Map(sides.map((side) => [side.id, side.name]));
  const all = new Map([...current, ...[...wanted].map(([key, { name }]): [string, string] => [byKey.get(key)!.id, name])]);
  let names = all;
  if (!unique(all)) {
    // Names that clash, which only a hand-edited file or one from before the fixed grid has: keep each that fits.
    names = current;
    for (const [id, name] of all) if (unique(new Map(names).set(id, name))) names.set(id, name);
  }
  await renameSides(tx, sides, names);
  const order = [...file.sides].sort((a, b) => a.position - b.position).map((side) => side.key as string);
  const rank = (side: SideRow) => { const index = order.indexOf(side.paletteKey ?? ""); return index < 0 ? order.length + side.position : index; };
  const anyEnabled = [...wanted.values()].some((side) => side.isEnabled);
  for (const [position, side] of sides.toSorted((a, b) => rank(a) - rank(b)).entries()) {
    const source = wanted.get(side.paletteKey as PaletteKey);
    await tx.update(journalSides).set({ position, isEnabled: source ? Number(source.isEnabled || !anyEnabled) : side.isEnabled }).where(eq(journalSides.id, side.id));
  }
  const saved = file.preferences;
  const values = {
    onboarded: true,
    ...(["night", "day", "system"].includes(saved?.appearance as string) ? { appearance: saved!.appearance as string } : {}),
    ...(typeof saved?.mirrorFlip === "boolean" ? { mirrorFlip: saved.mirrorFlip } : {}),
    ...(typeof saved?.hidePreviews === "boolean" ? { hidePreviews: saved.hidePreviews } : {}),
  };
  await tx.insert(preferences).values({ ownerId: owner, ...values }).onConflictDoUpdate({ target: preferences.ownerId, set: values });
}

/** Imports the file. Call inside write(): either all of it is saved, or none. */
export async function applyImport(tx: Transaction, owner: string, file: ReturnType<typeof parseExport>) {
  // Up to 64 MB of page cache. New rows land all over the indexes, and rereading them from a Docker bind mount is slow.
  await tx.run(sql`PRAGMA cache_size = -65536`);
  const plan = await planImport(tx, owner, file);
  const sides = await ensureSides(tx, owner);
  if (plan.restoreSettings) await restoreSettings(tx, owner, sides, file);
  const byKey = new Map(sides.map((side) => [side.paletteKey, side.id]));
  const sideId = (source: string) => byKey.get(plan.sideKeys.get(source) ?? "") ?? null;
  const now = new Date();

  for (const ids of chunks(plan.replaced)) await deleteMessages(tx, inArray(messages.id, ids));
  for (const rows of chunks(plan.conversations)) {
    await tx.insert(conversations).values(rows.map(({ id, source }) => ({
      id, ownerId: owner, title: source.title, titleAuto: source.titlePending, position: source.position, pinnedAt: source.pinnedAt, archivedAt: source.archivedAt,
      createdAt: source.createdAt ?? now, updatedAt: source.updatedAt ?? source.createdAt ?? now, lastSideId: sideId(source.lastSideId),
    })));
  }
  for (const rows of chunks(plan.messages)) {
    await tx.insert(messages).values(rows.map(({ id, source }) => ({
      id, conversationId: plan.conversationIds.get(source.conversationId)!, authorSideId: sideId(source.authorSideId)!, body: source.body,
      // A reply whose original is gone keeps a reference to nothing, so it still shows as a reply.
      replyToMessageId: source.replyToMessageId && (plan.messageIds.get(source.replyToMessageId) ?? crypto.randomUUID()),
      createdAt: source.createdAt ?? now, editedAt: source.editedAt, deletedAt: source.deletedAt,
    })));
  }
  for (const rows of chunks(plan.reactions)) {
    await tx.insert(messageReactions).values(rows.map((item) => ({ messageId: plan.messageIds.get(item.messageId)!, sideId: sideId(item.sideId)!, reaction: item.reaction!, createdAt: item.createdAt ?? now })));
  }
  const links = [...plan.conversations.map((item) => ({ ...item, kind: "conversation" })), ...plan.messages.map((item) => ({ ...item, kind: "message" }))]
    .map(({ kind, source, id }) => ({ ownerId: owner, kind, sourceId: source.key, targetId: id }));
  for (const rows of chunks(links)) await tx.insert(importMap).values(rows).onConflictDoUpdate({ target: [importMap.ownerId, importMap.kind, importMap.sourceId], set: { targetId: sql`excluded.target_id` } });
  return plan.summary;
}
