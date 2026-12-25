import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, vi } from "vitest";

// Every test file gets its own new database, made by the real migration script.
const folder = mkdtempSync(join(tmpdir(), "selftalk-test-"));
process.env.DATABASE_URL = `file:${join(folder, "selftalk.sqlite")}`;
delete process.env.ACCESS_MODE;
delete process.env.ALLOWED_EMAILS;
delete process.env.MESSAGE_UNDO_SECONDS;
execFileSync("node", ["scripts/migrate.mjs", "--create"], { stdio: "pipe" });
afterAll(() => rmSync(folder, { recursive: true, force: true }));

// Stands in for the session lookup only. Everything after it is the real code.
vi.mock("@/lib/auth", async () => {
  const { signedIn } = await import("./session");
  return { auth: async () => signedIn.user && { user: signedIn.user } };
});
