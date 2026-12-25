# SelfTalk API

JSON over HTTPS, signed in with the Auth.js session cookie. Everything is limited to the signed-in person's own journal.

## Conventions

- Dates are ISO 8601 strings in UTC. Ids are opaque strings.
- Errors look like `{ "error": "Text you can show", "code": "optional_code" }`.

| Status | Meaning |
|---|---|
| 400 | Invalid JSON or input |
| 401 | Not signed in. Show sign-in |
| 403 | `not_invited`: this account isn't on the allowlist |
| 404 | Doesn't exist, or belongs to someone else |
| 409 | `name_taken` or `already_onboarded` |
| 413 | Request too large (256 KB, or 32 MB for imports) |
| 500 | Unexpected. Nothing was saved |

An account refused while signing in returns to `/?error=not_invited`.

## Sides

A side is `{ id, paletteKey, name, color, position, isEnabled, createdAt }`. `isEnabled` is `0` or `1`.

There are 16 palette keys: Violet, Indigo, Blue, Teal, Moss, Green, Lime, Amber, Orange, Coral, Rose, Pink, Plum, Slate, Stone and Sand. `paletteKey` never changes, so use it to pick colours. `color` is today's dark-theme colour. In rare old data `paletteKey` can be `null`; fall back to `color`.

| Request | Body | Notes |
|---|---|---|
| `GET /api/sides` | | In rail order |
| `PATCH /api/sides/:id` | `{ name?, isEnabled? }` | Names are 1–24 characters and unique, ignoring case (409). A blank name resets to the palette key. The last enabled side can't be turned off |
| `PATCH /api/sides/order` | `{ order: [ids] }` | Every side id, once. Returns the sides |

## Onboarding

New people have all 16 sides turned off and `onboarded: false` in their preferences.

`POST /api/onboarding` with `{ sides: [{ paletteKey, name? }] }` turns on the chosen sides (at least two) and returns `{ onboarded: true, sides }`. It works once; later calls get 409.

Today's interface has no onboarding screen. When it finds no enabled side, it calls this endpoint with all 16. **Remove that step from `components/journal.tsx` when the real screen arrives.**

## Preferences

`GET /api/preferences` returns `{ appearance, mirrorFlip, hidePreviews, onboarded }`. `PATCH` changes any of the first three.

- `appearance`: `night`, `day` or `system` (default)
- `mirrorFlip`: default `true`
- `hidePreviews`: default `false`. The interface applies it; the API still sends previews

## Conversations

```json
{
  "id": "…", "title": "…", "titlePending": false, "position": 0,
  "pinnedAt": null, "archivedAt": null, "createdAt": "…", "updatedAt": "…", "lastActivityAt": "…",
  "lastSideId": "side id or null",
  "lastMessage": { "id": "…", "body": "one line, up to 140 characters", "authorSideId": "…", "createdAt": "…" },
  "messageCount": 12,
  "sidesSpoken": ["side ids, most messages first"]
}
```

`lastMessage` is `null` in an empty conversation.

| Request | Body | Notes |
|---|---|---|
| `GET /api/conversations` | | Pinned first in their manual order, then by latest activity |
| `GET /api/conversations?archived=true` | | Archived only, latest first |
| `GET /api/conversations?sort=manual` | | The dragged order today's interface uses |
| `POST /api/conversations` | `{ title? }` | Without a title it is "Untitled conversation" with `titlePending: true`, and the first message's first six words name it |
| `PATCH /api/conversations` | `{ order: [ids] }` | Every pinned id once, or every unarchived id once |
| `GET /api/conversations/:id` | | |
| `PATCH /api/conversations/:id` | `{ title?, lastSideId? }` | Send `lastSideId` when the writer switches sides. Posting sets it too |
| `DELETE /api/conversations/:id` | | 204. Removes its messages and reactions at once, with no undo |
| `POST /api/conversations/:id/pin`, `/unpin`, `/archive`, `/restore` | | Return the conversation |

Posting and editing count as activity. Renaming, pinning and archiving don't.

## Messages

A message is `{ id, conversationId, authorSideId, body, kind, replyToMessageId, createdAt, editedAt, reactions: [{ messageId, sideId, reaction, createdAt }] }`.

| Request | Body | Notes |
|---|---|---|
| `GET /api/messages?conversationId=` | | Oldest first |
| `POST /api/messages` | `{ conversationId, authorSideId, body, replyToMessageId? }` | 201. Also returns `conversationTitle`, which changes when the first message names the conversation |
| `PATCH /api/messages/:id` | `{ body?, authorSideId? }` | A new body sets `editedAt`. "Say it as another side" (`authorSideId`) doesn't |
| `DELETE /api/messages/:id` | | Returns `{ id, restoreUntil }` |
| `POST /api/messages/:id/restore` | | Undoes a delete until `restoreUntil`, then 404 |
| `POST /api/messages/:id/reactions` | `{ sideId, reaction }` | Toggles one whole emoji. Returns `{ active }` |

- The author must be an enabled side. Bodies are trimmed and hold up to 20,000 characters. Longer messages from before the limit stay readable.
- `replyToMessageId` must be a visible message in the same conversation. If the original is deleted later, the reply keeps the id, so show it as "Original message unavailable" when that id isn't in the list.

## Search

`GET /api/search?q=&sideId=&from=&to=`

Finds text containing every word of `q`, in any case, anywhere in a word. Nothing in `q` is search syntax. `from` and `to` are inclusive dates or date-times; a bare date means the whole day in UTC, so send date-times for the writer's own days. Archived conversations are included.

```json
{
  "truncated": false,
  "groups": [{
    "conversation": { "id": "…", "title": "…", "archivedAt": null },
    "titleHighlights": [[4, 7]],
    "hits": [{
      "messageId": "…", "authorSideId": "…", "createdAt": "…",
      "snippet": { "text": "…", "highlights": [[12, 20]], "startsMidway": true, "endsMidway": false }
    }]
  }]
}
```

Highlights are `[start, end)` offsets for JavaScript's `slice`. Titles are searched only when there is no side or date filter. `truncated` means there were more than the newest 200 hits.

## Export and import

`GET /api/export?format=json|markdown|text&tz=America/New_York`

JSON (the default) can be imported again. The other two are for reading, and `tz` applies to them (default UTC). Deleted messages are never included.

`POST /api/import` takes an export file, from this version or the one before it. `POST /api/import/preview` takes the same body, changes nothing, and returns the same counts:

```json
{
  "conversations": { "added": 1, "skipped": 0 },
  "messages": { "added": 5, "skipped": 0, "unplaced": 0, "overLimit": 0, "deleted": 0 },
  "reactions": { "added": 1, "skipped": 0 },
  "settingsRestored": true
}
```

- An import is saved completely or not at all.
- Importing a file again adds nothing. Rows are recognised by their id in the file, or by content if they have none. If a row already exists here, the version here is kept.
- `unplaced` messages have no conversation or side in the file, or no text. They can't be imported, so show the number.
- `overLimit` messages are longer than 20,000 characters. They are imported whole.
- `deleted` messages were already deleted when an older version made the file. They stay deleted and hidden.
- Side names, order, switches and preferences are restored only into a journal with no conversations (`settingsRestored`). A journal in use keeps its own.

## Data and health

- `DELETE /api/data` removes the person's conversations, messages, reactions, sides, preferences, import history and search entries, including messages left behind by conversations deleted in older versions. The account stays, and onboarding starts again.
- `GET /api/health` needs no session. It returns `{ "ok": true }`, or 503 if the database can't be read.
