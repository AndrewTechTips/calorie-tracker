-- 0005 — the nightly cleanup must not take the days' totals with it.
--
-- daily_calorie_summary is meant to outlive the meals (90 days against 7). But
-- each meal the cleanup deleted fired the trigger, which counted the day again,
-- found fewer meals or none, and lowered or deleted its total. So nobody ever
-- had more than a week of history.
--
-- A meal past its seven days is being cleaned up, not corrected: its day keeps
-- the total it had. The 7 days are config.py's retention_days and
-- cleanup_old_logs(); change all three together. The 5 minutes cover the
-- server's clock running ahead of the database's.
begin;

create or replace function public.sync_daily_calorie_summary()
returns trigger as $$
begin
  if tg_op = 'DELETE' then
    if old.logged_at >= now() - interval '7 days' + interval '5 minutes' then
      perform public.sync_daily_calorie_summary_for(old.user_id, old.log_date);
    end if;
    return old;
  end if;
  perform public.sync_daily_calorie_summary_for(new.user_id, new.log_date);
  -- An update can move a meal to another day: both change.
  if tg_op = 'UPDATE' and (old.user_id is distinct from new.user_id or old.log_date is distinct from new.log_date) then
    perform public.sync_daily_calorie_summary_for(old.user_id, old.log_date);
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

insert into public.schema_migrations (version, name) values (5, 'keep_daily_totals') on conflict do nothing;

commit;
