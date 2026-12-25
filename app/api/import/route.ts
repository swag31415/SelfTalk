import { IMPORT_LIMIT, readJson, route } from "@/lib/api";
import { write } from "@/lib/db";
import { applyImport, parseExport } from "@/lib/import";

export const POST = route(async ({ owner, request }) => {
  const file = parseExport(await readJson(request, IMPORT_LIMIT));
  return Response.json({ imported: true, ...await write((tx) => applyImport(tx, owner, file)) });
});
