import { purgeDeleted } from "@/lib/purge";

export const dynamic = "force-dynamic";

/**
 * For the container healthcheck. The purge reads the database, which proves it is reachable,
 * and means deleted messages are removed on time even when nobody is using the app.
 */
export async function GET() {
  try {
    await purgeDeleted();
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
