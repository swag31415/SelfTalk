import { sql } from "drizzle-orm";
import { db, type Transaction } from "@/lib/db";
import { notFound } from "@/lib/api";
import { singleLine, truncate } from "@/lib/text";

const PREVIEW_MAX = 140;

type Row = {
  id: string; title: string; titleAuto: number; position: number; pinnedAt: number | null; archivedAt: number | null;
  createdAt: number; updatedAt: number; lastActivityAt: number; lastSideId: string | null;
  lastMessageId: string | null; lastBody: string | null; lastAuthor: string | null; lastCreatedAt: number | null;
};

const iso = (value: number | null) => value === null ? null : new Date(value).toISOString();

type Options = { archived?: boolean; id?: string; manual?: boolean };

/** Conversations with their latest message and who has spoken. Always two queries, however many there are. */
export async function listConversations(tx: Pick<Transaction, "all">, owner: string, { archived = false, id, manual = false }: Options) {
  const scope = id !== undefined ? sql`c.id = ${id}` : archived ? sql`c.archived_at IS NOT NULL` : sql`c.archived_at IS NULL`;
  const order = manual ? sql`c.position, lastActivityAt DESC`
    : archived ? sql`c.archived_at DESC`
    : sql`c.pinned_at IS NULL, CASE WHEN c.pinned_at IS NOT NULL THEN c.position END, lastActivityAt DESC`;
  const rows = await tx.all<Row>(sql`
    SELECT c.id AS id, c.title AS title, c.title_auto AS titleAuto, c.position AS position, c.pinned_at AS pinnedAt, c.archived_at AS archivedAt,
      c.created_at AS createdAt, c.updated_at AS updatedAt, max(c.updated_at, coalesce(m.created_at, 0)) AS lastActivityAt, s.id AS lastSideId,
      m.id AS lastMessageId, substr(m.body, 1, 1000) AS lastBody, m.author_side_id AS lastAuthor, m.created_at AS lastCreatedAt
    FROM conversations c
    LEFT JOIN journal_sides s ON s.id = c.last_side_id AND s.owner_id = c.owner_id
    LEFT JOIN messages m ON m.rowid = (SELECT x.rowid FROM messages x WHERE x.conversation_id = c.id AND x.deleted_at IS NULL ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1)
    WHERE c.owner_id = ${owner} AND ${scope} ORDER BY ${order}, c.rowid DESC`);
  const spoken = await tx.all<{ conversationId: string; sideId: string; count: number }>(sql`
    SELECT m.conversation_id AS conversationId, m.author_side_id AS sideId, count(*) AS count
    FROM conversations c JOIN messages m ON m.conversation_id = c.id
    WHERE c.owner_id = ${owner} AND ${scope} AND m.deleted_at IS NULL
    GROUP BY m.conversation_id, m.author_side_id ORDER BY count DESC, max(m.created_at) DESC`);
  const byConversation = Map.groupBy(spoken, (row) => row.conversationId);
  return rows.map((row) => {
    const speakers = byConversation.get(row.id) ?? [];
    return {
      id: row.id, title: row.title, titlePending: Boolean(row.titleAuto), position: row.position,
      pinnedAt: iso(row.pinnedAt), archivedAt: iso(row.archivedAt), createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt), lastActivityAt: iso(row.lastActivityAt),
      lastSideId: row.lastSideId,
      lastMessage: row.lastMessageId === null ? null : { id: row.lastMessageId, body: truncate(singleLine(row.lastBody ?? ""), PREVIEW_MAX), authorSideId: row.lastAuthor, createdAt: iso(row.lastCreatedAt) },
      messageCount: speakers.reduce((sum, speaker) => sum + speaker.count, 0),
      sidesSpoken: speakers.map((speaker) => speaker.sideId),
    };
  });
}

export async function getConversation(owner: string, id: string) {
  const [conversation] = await listConversations(db, owner, { id });
  if (!conversation) throw notFound();
  return conversation;
}
