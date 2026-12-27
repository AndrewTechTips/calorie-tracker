# Changing the database

1. Add the next numbered file here: `0004_what_it_does.sql`. It must be safe to run twice, and
   record itself: `insert into public.schema_migrations (version, name) values (4, 'what_it_does') on conflict do nothing;`
2. Set `LATEST_MIGRATION` in `backend/services/schema_version.py`.
3. `python3 sql/rehearse.py --write` builds everything from nothing in a throwaway Postgres
   (needs Docker), checks the access rules and updates `expected_schema.json`. CI runs it too.
4. Paste the file into Supabase Dashboard → SQL Editor, then
   `cd backend && python3 scripts/check_schema.py` compares the real database with `sql/`.

Apply a migration before the code that needs it goes live. A new function must be closed with
`revoke all ... from public, anon, authenticated`; the rehearsal fails if one is left open.

An applied file is never edited: the database would not notice. `schema.sql` is the starting
point and is frozen for the same reason. They add to what is there, so the code that is
live keeps working while they run; one that removes something says to run it after the deploy. If you ever run `schema.sql` again on an existing database, run
every migration after it: it puts back the first versions of functions they have since fixed.
