#!/bin/sh
# Container entry point: migrate, then serve, as the unprivileged "node" user.
set -eu

if [ "$(id -u)" = 0 ]; then
  # The data folder has belonged to root until now. Hand over only what the app writes:
  # the folder (SQLite creates its journal there), the database, and its safety copies.
  db="${DATABASE_URL#file:}"
  dir="$(dirname "$db")"
  for path in "$dir" "$db" "$db-journal"; do
    [ ! -e "$path" ] || chown node:node "$path"
  done
  [ ! -d "$dir/safety-copies" ] || chown -R node:node "$dir/safety-copies"
  export HOME=/home/node
  exec su-exec node sh "$0"
fi

node scripts/migrate.mjs
exec node node_modules/next/dist/bin/next start
