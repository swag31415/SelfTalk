import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";

const HIT_LIMIT = 200;
const SNIPPET_BEFORE = 60;
const SNIPPET_LENGTH = 200;

type Span = [start: number, end: number];

/** Splits a query into plain words. Nothing in it is treated as search syntax. */
export const searchTerms = (query: string) => query.toWellFormed().replace(/\p{Cc}/gu, " ").split(/\s+/).filter(Boolean);

/** Where the terms occur, as merged UTF-16 [start, end) offsets. */
export function findSpans(text: string, terms: string[]): Span[] {
  const pattern = new RegExp(terms.map((term) => term.replace(/[\\^$.*+?()[\]{}|/-]/g, (char) => char === "-" ? "\\x2d" : `\\${char}`)).join("|"), "giu");
  const spans: Span[] = [];
  for (const match of text.matchAll(pattern)) {
    const last = spans.at(-1);
    if (last && match.index <= last[1]) last[1] = match.index + match[0].length;
    else spans.push([match.index, match.index + match[0].length]);
  }
  return spans;
}

/** A cut must not land between the two halves of an emoji. */
const safeCut = (text: string, at: number) => /[\uDC00-\uDFFF]/.test(text[at] ?? "") && /[\uD800-\uDBFF]/.test(text[at - 1] ?? "") ? at - 1 : at;

export function snippet(body: string, terms: string[]) {
  const spans = findSpans(body, terms);
  const start = safeCut(body, Math.max(0, (spans[0]?.[0] ?? 0) - SNIPPET_BEFORE));
  const end = safeCut(body, Math.min(body.length, start + SNIPPET_LENGTH));
  return {
    text: body.slice(start, end),
    highlights: spans.filter(([from]) => from < end).map(([from, to]): Span => [from - start, Math.min(to, end) - start]),
    startsMidway: start > 0, endsMidway: end < body.length,
  };
}

/**
 * Matches `column` when it contains every term. The trigram index needs three characters,
 * so shorter terms are compared directly against the owner's own rows. CROSS JOIN makes SQLite
 * run the text match once; left to choose, it repeats the match for every indexed row.
 */
function contains(kind: "message" | "conversation", id: SQL, column: SQL, terms: string[]) {
  const long = terms.filter((term) => [...term].length >= 3);
  const conditions = terms.filter((term) => !long.includes(term)).map((term) => {
    const like = (value: string) => sql`${column} LIKE ${`%${value.replace(/[\\%_]/g, "\\$&")}%`} ESCAPE '\\'`;
    // LIKE ignores case for ASCII only.
    return sql`(${like(term.toLowerCase())} OR ${like(term.toUpperCase())})`;
  });
  if (long.length) {
    const match = long.map((term) => `"${term.replaceAll('"', '""')}"`).join(" AND ");
    conditions.push(sql`${id} IN (SELECT d.ref_id FROM search_fts CROSS JOIN search_docs d ON d.id = search_fts.rowid WHERE search_fts MATCH ${match} AND d.kind = ${kind})`);
  }
  return sql.join(conditions, sql` AND `);
}

type Filters = { sideId?: string; from?: Date; to?: Date };

export async function search(owner: string, terms: string[], { sideId, from, to }: Filters) {
  const hits = await db.all<{ id: string; conversationId: string; authorSideId: string; createdAt: number; body: string }>(sql`
    SELECT m.id AS id, m.conversation_id AS conversationId, m.author_side_id AS authorSideId, m.created_at AS createdAt, m.body AS body
    FROM conversations c JOIN messages m ON m.conversation_id = c.id
    WHERE c.owner_id = ${owner} AND m.deleted_at IS NULL AND ${contains("message", sql`m.id`, sql`m.body`, terms)}
      ${sideId ? sql`AND m.author_side_id = ${sideId}` : sql``}
      ${from ? sql`AND m.created_at >= ${from.getTime()}` : sql``}
      ${to ? sql`AND m.created_at <= ${to.getTime()}` : sql``}
    ORDER BY m.created_at DESC, m.rowid DESC LIMIT ${HIT_LIMIT + 1}`);
  const truncated = hits.length > HIT_LIMIT;
  const byConversation = Map.groupBy(hits.slice(0, HIT_LIMIT), (hit) => hit.conversationId);

  // A title has no side or date, so title matches are left out when filtering by those.
  const titleMatch = sideId || from || to ? sql`0` : sql`(c.title_auto = 0 AND ${contains("conversation", sql`c.id`, sql`c.title`, terms)})`;
  const found = await db.all<{ id: string; title: string; archivedAt: number | null; titleMatches: number }>(sql`
    SELECT c.id AS id, c.title AS title, c.archived_at AS archivedAt, ${titleMatch} AS titleMatches FROM conversations c
    WHERE c.owner_id = ${owner} AND (titleMatches OR c.id IN (SELECT value FROM json_each(${JSON.stringify([...byConversation.keys()])})))
    ORDER BY c.updated_at DESC`);
  const latest = (id: string) => byConversation.get(id)?.[0].createdAt ?? 0;
  return {
    truncated,
    groups: found.sort((a, b) => latest(b.id) - latest(a.id)).map((conversation) => ({
      conversation: { id: conversation.id, title: conversation.title, archivedAt: conversation.archivedAt === null ? null : new Date(conversation.archivedAt).toISOString() },
      titleHighlights: conversation.titleMatches ? findSpans(conversation.title, terms) : [],
      hits: (byConversation.get(conversation.id) ?? []).map((hit) => ({ messageId: hit.id, authorSideId: hit.authorSideId, createdAt: new Date(hit.createdAt).toISOString(), snippet: snippet(hit.body, terms) })),
    })),
  };
}
