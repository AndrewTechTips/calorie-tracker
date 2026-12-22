-- 0003 — only the server calls our functions.
--
-- Postgres lets everybody call a new function, and the API publishes every
-- function in `public`. match_nutrition_corpus was never closed: it runs with
-- its owner's rights and takes the account as an argument, so anyone with the
-- public key and an account's id could read that account's saved foods.
-- The others were closed to PUBLIC only, which is not enough on a project
-- whose defaults also grant new functions to `anon` and `authenticated`.
--
-- Triggers are unaffected: a trigger's function runs without this permission.
begin;

revoke all on function public.match_nutrition_corpus(vector, text, integer, uuid) from public, anon, authenticated;
revoke all on function public.cleanup_old_logs() from public, anon, authenticated;
revoke all on function public.sync_daily_calorie_summary_for(uuid, date) from public, anon, authenticated;
revoke all on function public.sync_daily_calorie_summary() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.match_nutrition_corpus(vector, text, integer, uuid) to service_role;

insert into public.schema_migrations (version, name) values (3, 'function_permissions') on conflict do nothing;

commit;
notify pgrst, 'reload schema';
