// Finds messages whose conversation no longer exists, and reactions whose message doesn't.
// Prints counts only. Nothing is deleted unless you pass --delete.
import { databasePath, open, safetyCopy, scalar } from "./lib/database.mjs";

const flags = process.argv.slice(2);
if (flags.some((flag) => flag !== "--delete")) throw new Error("Usage: node scripts/purge-orphans.mjs [--delete]");

const ORPHANS = "conversation_id NOT IN (SELECT id FROM conversations)";
const NO_SIDE = "author_side_id NOT IN (SELECT id FROM journal_sides)";
const LOOSE_REACTIONS = `message_id NOT IN (SELECT id FROM messages WHERE NOT (${ORPHANS}))`;

const path = databasePath();
const client = open(path);
try {
  const count = (table, where) => scalar(client, `SELECT count(*) FROM ${table} WHERE ${where}`);
  console.log(`Orphaned messages: ${await count("messages", ORPHANS)}`);
  console.log(`  traceable to an owner through their side: ${await count("messages", `${ORPHANS} AND NOT (${NO_SIDE})`)}`);
  console.log(`  side also gone, owner unknown: ${await count("messages", `${ORPHANS} AND ${NO_SIDE}`)}`);
  console.log(`  already soft-deleted: ${await count("messages", `${ORPHANS} AND deleted_at IS NOT NULL`)}`);
  console.log(`Reactions left behind: ${await count("message_reactions", LOOSE_REACTIONS)}`);
  if (flags.includes("--delete")) {
    console.log(`Safety copy: ${await safetyCopy(client, path, "before-orphan-purge")}`);
    const [reactions, messages] = await client.batch([`DELETE FROM message_reactions WHERE ${LOOSE_REACTIONS}`, `DELETE FROM messages WHERE ${ORPHANS}`], "write");
    console.log(`Deleted ${messages.rowsAffected} messages and ${reactions.rowsAffected} reactions.`);
  } else {
    console.log("Dry run: nothing was changed. Pass --delete to delete them.");
  }
} finally {
  client.close();
}
