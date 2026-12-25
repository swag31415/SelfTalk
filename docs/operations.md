# Running SelfTalk

## Settings

| Variable | Default | Purpose |
|---|---|---|
| `ACCESS_MODE` | `open` | `open` lets in any Google account. `allowlist` lets in only `ALLOWED_EMAILS`, and also applies to people already signed in |
| `ALLOWED_EMAILS` | empty | Addresses separated by commas or spaces. Include everyone who already has a journal. An empty list with `allowlist` stops the app from starting |
| `MESSAGE_UNDO_SECONDS` | `10` | How long a deleted message can be restored |
| `SELFTALK_PORT` | `3002` | Port on this machine. It listens on 127.0.0.1 only |

## What a start does

`scripts/start.sh` gives the data folder and database to the container's `node` user, then runs everything else as that user. `scripts/migrate.mjs` then:

1. Checks the access settings, and stops if they would lock everyone out.
2. If the schema is out of date, saves a copy to `safety-copies/` next to the database and upgrades in one transaction. If anything fails, the database is unchanged and the app doesn't start.
3. Deletes expired sessions.
4. Removes messages whose undo window has passed.
5. Removes safety copies beyond the newest three or older than 14 days. This happens only at a start, so a copy stays longer if the app isn't restarted. You can delete one by hand at any time.

It prints counts, never journal text.

## Schema version 1

- Only adds columns, indexes, tables and triggers. No table is rebuilt and there are no foreign keys, so orphaned rows are neither changed nor a problem.
- `journal_sides.palette_key` is filled from the side's name, or from its colour if the name isn't a palette key. Sides that match neither are left alone and counted in a warning.
- Everyone with an account gets a preferences row with `onboarded` on.
- `messages.purge_after` is empty on every existing row. Only messages deleted from now on get a value, and only those are ever purged.
- The search index is filled from visible messages and titles.
- The old step that rebuilt sides whenever they weren't in palette order is gone. It would have undone reordering and renaming.

## Rolling back

The previous release runs on the upgraded database. It ignores the additions, and the triggers keep the search index right. Two things to know:

- If anyone has reordered their sides, the old startup step puts the 16 back in palette order under their palette names. Messages keep their side; custom names are lost.
- Messages it deletes are only hidden, as before.

To go back to the exact earlier data instead, stop the app and copy the file from `safety-copies/` over the database. That loses everything written since the upgrade.

## Deleted text

A deleted message leaves the database and search index once its undo window passes: at the next request, or within about 30 seconds through the health check. **Its text can remain in older backups and safety copies until those are replaced**, and in unused space inside the database file until SQLite reuses it.

## Orphaned messages

Earlier versions left messages behind when a conversation was deleted. Nothing removes these automatically. To count them, and then delete them if you decide to:

```sh
docker compose exec -u node app node scripts/purge-orphans.mjs
docker compose exec -u node app node scripts/purge-orphans.mjs --delete
```

`--delete` saves a safety copy first.

## Development

Run `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`. Tests make their own temporary databases. For a local database, run `DATABASE_URL=file:<path> node scripts/migrate.mjs --create`.
