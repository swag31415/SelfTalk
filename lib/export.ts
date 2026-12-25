import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { conversations, preferences } from "@/lib/db/schema";
import { publicSide, sidesForOwner } from "@/lib/journal-sides";
import { readMessages } from "@/lib/messages";

export const EXPORT_VERSION = 2;

/** Everything the owner can see. Deleted messages are left out. */
export async function buildExport(owner: string) {
  const sides = await sidesForOwner(owner);
  const list = await db.select().from(conversations).where(eq(conversations.ownerId, owner)).orderBy(asc(conversations.createdAt));
  const [preference] = await db.select().from(preferences).where(eq(preferences.ownerId, owner)).limit(1);
  const all = await readMessages(db, owner);
  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    sides: sides.map(publicSide),
    conversations: list.map(({ id, title, titleAuto, position, pinnedAt, archivedAt, createdAt, updatedAt, lastSideId }) => ({ id, title, titlePending: titleAuto, position, pinnedAt, archivedAt, createdAt, updatedAt, lastSideId })),
    messages: all.map((message) => ({ ...message, reactions: undefined })),
    reactions: all.flatMap((message) => message.reactions),
    preferences: preference ? { appearance: preference.appearance, mirrorFlip: preference.mirrorFlip, hidePreviews: preference.hidePreviews } : null,
  };
}

/** Stops a line of journal text from turning into a Markdown heading, list, quote, table or HTML. */
const escapeMarkdown = (text: string) => text
  .replace(/[\\`*_[\]<>]/g, "\\$&")
  .replace(/^(\s*)([#+\-=|~])/gm, "$1\\$2")
  .replace(/^(\s*\d+)([.)])/gm, "$1\\$2");

/** A readable copy: one section per conversation, one heading per day, "Name: message" lines. */
export function readableExport(data: Awaited<ReturnType<typeof buildExport>>, format: "markdown" | "text", timeZone: string) {
  const markdown = format === "markdown";
  const safe = markdown ? escapeMarkdown : (text: string) => text;
  const day = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone });
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
  const names = new Map(data.sides.map((side) => [side.id, side.name]));
  const byConversation = Map.groupBy(data.messages, (message) => message.conversationId);
  const lines = [markdown ? "# SelfTalk journal" : "SelfTalk journal", "", `Exported ${day.format(new Date(data.exportedAt))}. Times are in ${timeZone}.`];
  for (const conversation of data.conversations) {
    const title = safe(conversation.title) + (conversation.archivedAt ? " (archived)" : "");
    lines.push("", ...(markdown ? [`## ${title}`] : [title, "=".repeat(Math.min(title.length, 60))]));
    let current = "";
    for (const message of byConversation.get(conversation.id) ?? []) {
      const date = day.format(message.createdAt);
      if (date !== current) lines.push("", markdown ? `### ${date}` : `-- ${date} --`, "");
      current = date;
      const edited = message.editedAt ? " (edited)" : "";
      const [first, ...rest] = `${safe(names.get(message.authorSideId) ?? "Unknown side")}: ${safe(message.body)}`.split(/\r\n|\r|\n/);
      lines.push(`${markdown ? "- " : ""}${time.format(message.createdAt)}${edited} ${first}`, ...rest.map((line) => `  ${line}`));
    }
  }
  return `${lines.join("\n")}\n`;
}
