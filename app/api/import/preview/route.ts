import { IMPORT_LIMIT, readJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { parseExport, planImport } from "@/lib/import";

/** What POST /api/import would do with this file. Changes nothing. */
export const POST = route(async ({ owner, request }) => {
  const file = parseExport(await readJson(request, IMPORT_LIMIT));
  return Response.json((await planImport(db, owner, file)).summary);
});
