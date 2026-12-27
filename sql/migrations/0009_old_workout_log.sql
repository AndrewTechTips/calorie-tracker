-- 0009 — what nothing reads any more.
--
-- workout_logs is the first training log, one row per exercise. schema.sql
-- copied it into workout_sessions and workout_sets long ago, and nothing has
-- written to it since. Checked in production on 2026-12-27: three rows; two are
-- in the new tables set for set, the third was copied too and its session was
-- later deleted in the app.
--
-- Run it AFTER the code that goes with it is live: before that, "Reset
-- progress" still deletes from this table.
begin;

drop table if exists public.workout_logs;

-- The unique key (user_id, weekday) already finds a user's plan.
drop index if exists public.idx_weekly_plan_days_user;

insert into public.schema_migrations (version, name) values (9, 'old_workout_log') on conflict do nothing;

commit;
