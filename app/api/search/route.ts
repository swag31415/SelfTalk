import { and, eq } from "drizzle-orm";
import { badRequest, notFound, route } from "@/lib/api";
import { db } from "@/lib/db";
import { journalSides } from "@/lib/db/schema";
import { search, searchTerms } from "@/lib/search";

const QUERY_MAX = 200;

function dateFrom(value: string | null, name: string, endOfDay: boolean) {
  if (!value) return undefined;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly && endOfDay ? `${value}T23:59:59.999Z` : value);
  if (Number.isNaN(date.getTime())) throw badRequest(`${name} must be a date such as 2026-01-31 or 2026-01-31T09:00:00Z`);
  return date;
}

export const GET = route(async ({ owner, request }) => {
  const query = new URL(request.url).searchParams;
  const q = query.get("q") ?? "";
  if (q.length > QUERY_MAX) throw badRequest(`Searches can have up to ${QUERY_MAX} characters`);
  const terms = searchTerms(q);
  if (!terms.length) throw badRequest("Type something to search for");
  const sideId = query.get("sideId") || undefined;
  if (sideId && !(await db.select({ id: journalSides.id }).from(journalSides).where(and(eq(journalSides.id, sideId), eq(journalSides.ownerId, owner)))).length) throw notFound();
  return Response.json(await search(owner, terms, { sideId, from: dateFrom(query.get("from"), "from", false), to: dateFrom(query.get("to"), "to", true) }));
});
