import { badRequest, route } from "@/lib/api";
import { buildExport, readableExport } from "@/lib/export";

const FORMATS = { json: ["application/json", "json"], markdown: ["text/markdown; charset=utf-8", "md"], text: ["text/plain; charset=utf-8", "txt"] };

function timeZoneFrom(value: string | null) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value || "UTC" }).resolvedOptions().timeZone;
  } catch {
    throw badRequest("Unknown time zone");
  }
}

export const GET = route(async ({ owner, request }) => {
  const query = new URL(request.url).searchParams;
  const format = query.get("format") || "json";
  if (format !== "json" && format !== "markdown" && format !== "text") throw badRequest("format must be json, markdown or text");
  const timeZone = timeZoneFrom(query.get("tz"));
  const data = await buildExport(owner);
  const [type, extension] = FORMATS[format];
  return new Response(format === "json" ? JSON.stringify(data) : readableExport(data, format, timeZone), {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="selftalk-export.${extension}"` },
  });
});
