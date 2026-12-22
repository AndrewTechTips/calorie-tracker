-- 0004 — what the first comparison of production with sql/ turned up.
begin;

-- Four hearts since the mood ladder has four steps; production still said 3.
alter table public.pet_state alter column hearts set default 4;

-- It runs with its owner's rights, so it must not look names up through the
-- caller's search path (the other functions already do not).
alter function public.handle_new_user() set search_path = public;

-- Only triggers call these, and a trigger does not need the permission.
revoke all on function public.handle_new_user() from service_role;
revoke all on function public.sync_daily_calorie_summary() from service_role;
revoke all on function public.sync_daily_calorie_summary_for(uuid, date) from service_role;

insert into public.schema_migrations (version, name) values (4, 'match_the_files') on conflict do nothing;

commit;
notify pgrst, 'reload schema';
