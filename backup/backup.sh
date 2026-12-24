#!/bin/sh
# Nightly SelfTalk SQLite backup: VACUUM INTO a timestamped copy, verify it, keep
# the newest $SELFTALK_BACKUP_KEEP. Run by crond in the backup container, or
# manually: docker exec selftalk-backup-1 /backup.sh
set -eu

SRC=/data/selftalk.sqlite
DEST=/backups
KEEP="${SELFTALK_BACKUP_KEEP:-14}"

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) selftalk-backup: $*"; }
fail() { log "ERROR: $*"; exit 1; }

# An unmounted drive leaves an empty mountpoint; never back up into that.
[ -f "$DEST/.selftalk-backups" ] || fail "$DEST is not the backup drive (no .selftalk-backups marker)"
[ -f "$SRC" ] || fail "$SRC not found"

out="$DEST/selftalk-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
tmp="$out.partial"
rm -f "$tmp"

sqlite3 -readonly -cmd ".timeout 5000" "$SRC" "VACUUM INTO '$tmp'" || { rm -f "$tmp"; fail "VACUUM INTO failed"; }
check="$(sqlite3 -readonly "$tmp" "PRAGMA integrity_check" 2>&1)" || check="$check (sqlite3 exit $?)"
if [ "$check" != "ok" ]; then
  rm -f "$tmp"
  fail "integrity_check on copy: $check"
fi
chmod 600 "$tmp"
mv "$tmp" "$out"

ls -1 "$DEST"/selftalk-2*.sqlite 2>/dev/null | sort -r | tail -n "+$((KEEP + 1))" | while read -r old; do
  rm -f "$old"
  log "pruned $old"
done

log "ok $out ($(wc -c < "$out" | tr -d ' ') bytes, integrity ok); keeping newest $KEEP"
