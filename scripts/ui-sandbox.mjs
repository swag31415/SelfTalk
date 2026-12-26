// Isolated local UI verification. Never reads .env or connects to a live database.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";
const scratch = mkdtempSync(join(tmpdir(), "selftalk-ui-"));
const env = {
  ...process.env,
  DATABASE_URL: `file:${join(scratch, "journal.sqlite")}`,
  AUTH_SECRET: randomUUID(),
  AUTH_GOOGLE_ID: "local-demo",
  AUTH_GOOGLE_SECRET: "local-demo",
  AUTH_URL: "http://127.0.0.1:3187",
  AUTH_TRUST_HOST: "true",
  ACCESS_MODE: "open",
  ALLOWED_EMAILS: "",
};
execFileSync(process.execPath, ["scripts/migrate.mjs", "--create"], {
  env,
  stdio: "inherit",
});
const db = createClient({ url: env.DATABASE_URL });
for (const id of ["writer", "new-writer"]) {
  await db.execute({
    sql: "INSERT INTO users(id,name,email) VALUES(?,?,?)",
    args: [id, "Demo writer", `${id}@example.test`],
  });
  await db.execute({
    sql: "INSERT INTO sessions(session_token,user_id,expires) VALUES(?,?,?)",
    args: [`demo-${id}`, id, Date.now() + 86400000],
  });
}
db.close();
writeFileSync(
  join(scratch, "sandbox.json"),
  JSON.stringify({ url: env.AUTH_URL, database: env.DATABASE_URL }),
);
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3187",
  ],
  { env, stdio: "inherit" },
);
console.log(`Sandbox app PID ${child.pid}; scratch ${scratch}`);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code || 0));
