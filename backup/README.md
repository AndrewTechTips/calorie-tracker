# Backups

Supabase's free plan keeps no copy you can restore from. The `backup` service makes one every
night at 02:00 UTC, on the server, which is a different company's machine: losing the Supabase
project does not lose the copy. It holds the app's tables and the accounts with their password
hashes, so treat a copy like the database itself. The last 14 days are kept.

## Turning it on

In `.env` on the server:

```
COMPOSE_PROFILES=backup
BACKUP_DATABASE_URL=postgresql://postgres.<project>:<password>@<region>.pooler.supabase.com:5432/postgres
```

The address is in Supabase under **Connect → Session pooler** (the direct one needs IPv6, the
transaction pooler on port 6543 cannot be copied from). Symbols in the password must be
percent-encoded. Then `docker compose up -d`, and `docker compose logs backup` shows the first copy.

`docker compose ps` says `unhealthy` when the newest copy is more than 26 hours old.
`docker compose exec backup sh /backup.sh once` makes one now.

## Restoring

Into an empty project: run `sql/schema.sql` and every file in `sql/migrations/` first (an older
copy fits: migrations only add). Then, in `docker compose exec backup sh`, from `/backups`, with
`FILE` the copy and `NEW_DATABASE_URL` the new project's session pooler address:

<!-- restore -->
```bash
export PGOPTIONS='-c session_replication_role=replica'
pg_restore --data-only --no-owner --exit-on-error --single-transaction --dbname="$NEW_DATABASE_URL" "$FILE"
```

`replica` keeps the triggers quiet, or signing everybody up again would create each profile
twice. Everything is restored or nothing is. The nutrition corpus is not in the copy:
`backend/scripts/ingest_nutrition_corpus.py` fetches it. People sign in with the same password or
Google account, once, because the new project signs its own tokens.

`python3 backup/rehearse.py` does all of this with throwaway containers.
