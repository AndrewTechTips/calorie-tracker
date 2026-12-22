#!/bin/sh
# One copy of the database a night, on this server: Supabase's free plan keeps
# none you can restore from. Runs in the `backup` service of docker-compose.yml.
#
#   backup.sh          wait for each night
#   backup.sh once     make one now
#   backup.sh check    is the newest one recent? (the container's health)
#
# Holds the app's tables and the accounts (with their password hashes, so
# nobody has to sign up again). Not the nutrition corpus, which is public data
# scripts/ingest_nutrition_corpus.py can fetch again. How to restore: README.md.
set -eu
umask 077
DIR="${BACKUP_DIR:-/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
AT="${BACKUP_AT_HOUR_UTC:-2}"

once() {
    name="ironlog-$(date -u +%Y%m%d-%H%M%S).dump"
    rm -f "$DIR"/*.partial
    pg_dump "$BACKUP_DATABASE_URL" --format=custom --no-owner --no-privileges \
        --table='public.*' --table=auth.users --table=auth.identities \
        --exclude-table-data=public.nutrition_corpus --exclude-table-data=public.schema_migrations \
        --file="$DIR/$name.partial"
    # A file that cannot be read back, or without the accounts, is not a backup.
    for table in 'auth users' 'public profiles' 'public daily_logs'; do
        pg_restore --list "$DIR/$name.partial" | grep -q "TABLE DATA $table " || {
            echo "backup: $table is not in the copy" >&2
            return 1
        }
    done
    mv "$DIR/$name.partial" "$DIR/$name"
    echo "backup: $name, $(du -h "$DIR/$name" | cut -f1)"
    # Only after a good one, so a run of failures never eats the last copies.
    find "$DIR" -name 'ironlog-*.dump' -mtime "+$((KEEP - 1))" -delete
}

case "${1:-}" in
once) once ;;
check) [ -n "$(find "$DIR" -name 'ironlog-*.dump' -mmin -1560)" ] ;; # 26 hours
*)
    [ -n "${BACKUP_DATABASE_URL:-}" ] || { echo "backup: BACKUP_DATABASE_URL is not set" >&2; exit 1; }
    trap 'exit 0' TERM INT
    while :; do
        # At once if there is none from today, so a new server is not without one.
        if [ -n "$(find "$DIR" -name "ironlog-$(date -u +%Y%m%d)-*.dump")" ]; then
            wait_for=$(((86400 + AT * 3600 - $(date -u +%s) % 86400) % 86400))
            [ "$wait_for" -gt 0 ] || wait_for=86400
        elif sh "$0" once; then
            continue
        else
            echo "backup: failed, trying again in an hour" >&2
            wait_for=3600
        fi
        sleep "$wait_for" &
        wait $!
    done
    ;;
esac
