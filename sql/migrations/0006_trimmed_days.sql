-- 0006 — a day eaten to "Trim tomorrow" is a good day.
--
-- daily_calorie_summary kept the usual target even for a day whose target had
-- been trimmed, so following the app's advice could count as a missed day. The
-- day now keeps the one it came nearer to, each measured against itself:
-- judged_target in backend/services/effective_targets.py, which says why.
begin;

create or replace function public.sync_daily_calorie_summary_for(p_user_id uuid, p_date date)
returns void as $$
declare
  day_total numeric;
  usual numeric;
  trimmed numeric;
begin
  if p_user_id is null or p_date is null then
    return;
  end if;
  select coalesce(sum(calories), 0) into day_total
    from public.daily_logs where user_id = p_user_id and log_date = p_date;
  if day_total > 0 then
    select daily_calories, case when temp_override_date = p_date then temp_calorie_override end
      into usual, trimmed
      from public.profiles where id = p_user_id;
    usual := coalesce(usual, 2200);
    if abs(day_total - trimmed) * usual < abs(day_total - usual) * trimmed then
      usual := trimmed;
    end if;
    insert into public.daily_calorie_summary (user_id, date, calories, target)
    values (p_user_id, p_date, day_total, usual)
    on conflict (user_id, date)
      do update set calories = excluded.calories, target = excluded.target;
  else
    delete from public.daily_calorie_summary where user_id = p_user_id and date = p_date;
  end if;
end;
$$ language plpgsql security definer set search_path = public;

-- The last trimmed day of each account is still known: put right.
update public.daily_calorie_summary s
   set target = p.temp_calorie_override
  from public.profiles p
 where p.id = s.user_id
   and p.temp_override_date = s.date
   and abs(s.calories - p.temp_calorie_override) * s.target < abs(s.calories - s.target) * p.temp_calorie_override;

insert into public.schema_migrations (version, name) values (6, 'trimmed_days') on conflict do nothing;

commit;
