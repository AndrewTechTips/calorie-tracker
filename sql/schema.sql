-- ============================================================================
-- Calorie & Macro Tracker — Supabase Schema, the starting point
--
-- FROZEN since 2026-12-22: do not edit it for a change. A change is a new
-- numbered file in sql/migrations/ (see the README there). A new project runs
-- this file, then those in order, in Supabase Dashboard → SQL Editor.
-- Its comments are of its time: what they name under frontend/js/ is in
-- frontend/src/ today.
-- ============================================================================

create extension if not exists "uuid-ossp";

-- ----------------------------------------------------------------------------
-- profiles — one row per auth user, holds daily targets
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  email                text,
  -- Optional, user-set display name (e.g. "Andrew") — used only for the
  -- greeting ("Good morning, Andrew"), nothing else keys off it.
  display_name         text,
  -- Optional profile picture. Stored as a data: URI (the image bytes
  -- themselves, base64-encoded), not a Storage bucket path — this app has no
  -- Supabase Storage bucket provisioned anywhere else, and a single small
  -- (compressed to ~200x200, see frontend/js/avatar.js) square JPEG easily
  -- fits in a text column. Null means "no custom photo" — the frontend then
  -- renders a deterministic locally-generated initials avatar instead of
  -- calling out to a third-party avatar service (same no-new-external-
  -- dependency posture as everything else in this app — see CLAUDE.md).
  avatar_url            text,
  -- Settings' profile-card cover. "preset:<id>" for one of the bundled
  -- covers (frontend/public/assets/banners/<id>.webp), or the user's own photo
  -- as a JPEG/PNG/WebP data: URI compressed client-side exactly like
  -- avatar_url above. Null means "never chosen" — the frontend shows the
  -- default cover. The accepted shapes are enforced by the backend
  -- (models.is_valid_profile_banner) before anything is written here.
  profile_banner        text,
  daily_calories       numeric      not null default 2200,
  daily_protein        numeric      not null default 150,
  daily_carbs          numeric      not null default 250,
  daily_fats           numeric      not null default 70,
  daily_fiber          numeric      not null default 30,
  daily_water_ml       integer      not null default 3000,
  -- IANA timezone name (e.g. "Europe/Bucharest"), auto-detected client-side
  -- and pushed via PUT /day/timezone — see backend/services/daytime_service.py.
  -- Everything that means "today"/"midnight" for this user is computed from
  -- this, never UTC. Defaults to UTC until the frontend gets a chance to
  -- detect and send the real one.
  timezone             text         not null default 'UTC',
  -- The local calendar date (in the timezone above) on which the user last
  -- pressed "End day", or null if today hasn't been ended. A day is locked
  -- for further logging iff this equals today's local date — see
  -- backend/routers/day.py. Self-clears the moment local midnight passes:
  -- there's no persisted counter or lazy-advance step needed, unlike the
  -- current_day_number/day_boundary model this replaces.
  day_ended_date       date,
  -- When this account finished (or skipped) the first-run onboarding; null
  -- means the next sign-in, on any device, shows it. See
  -- a one-off script (in git history), which also marks every account that existed
  -- before the onboarding shipped as done.
  onboarding_completed_at timestamptz,
  created_at           timestamptz  not null default now(),
  updated_at           timestamptz  not null default now()
);

-- Existing projects: add the new day-tracking columns, and drop the old
-- session-counter ones they replace (current_day_number/day_boundary — see
-- the daily_logs/water_logs migration below for why "logical session" was
-- replaced with "real calendar date"). No historical timezone exists to
-- backfill from, so this can't misdate anything — UTC is just the starting
-- default until the frontend detects and sends the real one on next load.
alter table public.profiles add column if not exists timezone text not null default 'UTC';
alter table public.profiles add column if not exists day_ended_date date;
alter table public.profiles drop column if exists current_day_number;
alter table public.profiles drop column if exists day_boundary;
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists profile_banner text;
alter table public.profiles add column if not exists onboarding_completed_at timestamptz;
alter table public.profiles add column if not exists daily_fiber numeric not null default 30;
-- User's stated goal (cut/maintain/bulk) — lets the dashboard's coaching
-- copy (backend/models.py's TargetsUpdate.goal_type, frontend/js/coach.js)
-- react differently to a calorie overage: a surplus is exactly the point on
-- a bulk, so it's reframed as on-plan instead of the default cautionary
-- tone. Defaults to 'maintain', which keeps today's existing tone
-- completely unchanged for anyone who never sets this.
alter table public.profiles add column if not exists goal_type text not null default 'maintain';
alter table public.profiles
  drop constraint if exists profiles_goal_type_check,
  add constraint profiles_goal_type_check check (goal_type in ('cut', 'maintain', 'bulk'));

-- Optional biometrics for the Predictive Analytics engine
-- (backend/services/analytics_service.py) — Mifflin-St Jeor BMR needs
-- age/height/sex to be more accurate than the weight-only fallback that
-- service uses when any of these three is null. All nullable/defaulted, same
-- "existing users see no behavior change until they opt in" spirit as every
-- other optional column above. Deliberately NOT collected via a dedicated
-- onboarding form: the frontend already asks for exactly these four values
-- in the "Calculate my targets" calculator (index.html's #calculator-sheet,
-- nutritionMath.js's calculateBMR/calculateTargets) — app.js's calculator
-- submit handler now also persists them here alongside applying the
-- suggested targets, so this table fills in for free the first time a user
-- ever uses that tool, no new UI required.
alter table public.profiles add column if not exists age integer;
alter table public.profiles
  drop constraint if exists profiles_age_check,
  add constraint profiles_age_check check (age is null or (age > 0 and age < 120));
alter table public.profiles add column if not exists height_cm numeric;
alter table public.profiles
  drop constraint if exists profiles_height_cm_check,
  add constraint profiles_height_cm_check check (height_cm is null or (height_cm > 0 and height_cm < 300));
-- 'male'/'female' only, matching calculateBMR's own two-branch formula (see
-- nutritionMath.js's comment: "there's no sex-neutral version of this
-- particular formula") — null means "not provided", handled by
-- analytics_service.py's weight-only BMR fallback, not a third enum value.
alter table public.profiles add column if not exists biological_sex text;
alter table public.profiles
  drop constraint if exists profiles_biological_sex_check,
  add constraint profiles_biological_sex_check check (biological_sex is null or biological_sex in ('male', 'female'));
-- Same 5 tiers and default as nutritionMath.js's ACTIVITY_MULTIPLIERS /
-- index.html's #calc-activity options — not nullable (unlike the three
-- above): every profile already effectively has an activity assumption
-- today (the calculator defaults its own <select> to 'moderate'), so
-- defaulting the column the same way costs nothing and lets
-- analytics_service.py always compute a TDEE multiplier without a null check.
alter table public.profiles add column if not exists activity_level text not null default 'moderate';
alter table public.profiles
  drop constraint if exists profiles_activity_level_check,
  add constraint profiles_activity_level_check
    check (activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active'));
-- Adaptive Goals Engine's "Macro Lock" (backend/services/analytics_service.py's
-- rebalance_macros) — which single macro, if any, stays fixed at its current
-- gram value when a suggested calorie adjustment is applied, letting the
-- other two absorb the change. Null (the default) means "no lock": a
-- suggestion recomputes all three from scratch via the same formula
-- calculateTargets already uses (protein per kg by goal, fat as a fraction of
-- calories, carbs fill the remainder).
alter table public.profiles add column if not exists locked_macro text;
alter table public.profiles
  drop constraint if exists profiles_locked_macro_check,
  add constraint profiles_locked_macro_check check (locked_macro is null or locked_macro in ('protein', 'carbs', 'fats'));

-- "Trim tomorrow" (Damage Control — frontend/js/damageControl.js,
-- routers/coach.py's POST /coach/damage-control/trim-tomorrow). A one-day,
-- self-expiring calorie target override: when the user chooses to even out a
-- big overage, the backend writes tomorrow's (gently lowered) target here
-- plus the local date it applies to. Everything that means "today's calorie
-- goal" for the user (backend: services/effective_targets.py; frontend:
-- app.js's effectiveCalorieTarget) uses temp_calorie_override INSTEAD of
-- daily_calories iff temp_override_date equals the user's own local today —
-- so it activates for exactly one day and then falls dormant on its own with
-- no cleanup job, background sweep, or row to purge (same self-clearing
-- shape as profiles.day_ended_date above). Deliberately NOT wired into the
-- historical adherence/streak engine (routers/trends.py stays on
-- daily_calories) — this is a soft dashboard nudge, not a redefinition of
-- what counts as an adherent day.
alter table public.profiles add column if not exists temp_calorie_override numeric;
alter table public.profiles add column if not exists temp_override_date date;
alter table public.profiles
  drop constraint if exists profiles_temp_override_bounded,
  add constraint profiles_temp_override_bounded
    check (temp_calorie_override is null or (temp_calorie_override >= 1000 and temp_calorie_override <= 20000));

-- ----------------------------------------------------------------------------
-- daily_logs — individual food entries. Only the last retention_days days are
-- retained (7 by default — see backend/config.py's retention_days, which
-- this must be kept in sync with; this comment previously said "3 days" and
-- had drifted out of sync with the actual configured value).
-- ----------------------------------------------------------------------------
create table if not exists public.daily_logs (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  food_name   text not null,
  weight_g    numeric not null,
  calories    numeric not null,
  protein     numeric not null default 0,
  carbs       numeric not null default 0,
  fats        numeric not null default 0,
  fiber       numeric not null default 0,
  sugar       numeric not null default 0,
  sodium      numeric not null default 0,
  -- Optional meal-timing context relative to a workout, set by the user in
  -- the logging flow (not AI-inferred) — lets the AI Coach chat give
  -- timing-aware nudges (e.g. flagging a fatty pre-workout meal, or a
  -- post-workout meal light on fast carbs) without guessing intent from the
  -- food itself. 'regular' (the default) means "not tied to a workout" and
  -- is the only value every pre-existing row implicitly has.
  workout_tag text not null default 'regular' check (workout_tag in ('pre_workout', 'post_workout', 'regular')),
  source      text not null default 'ai' check (source in ('ai', 'manual', 'saved_meal')),
  -- The real calendar date this entry belongs to, in the user's own timezone
  -- at the moment it was written (see backend/services/daytime_service.py) —
  -- NOT recomputed later, so a later timezone change never retroactively
  -- re-dates history. This is the entry's actual day identity now: Progress/
  -- trends/Daily History all group by this column directly, one row per
  -- date, guaranteed unique by construction (replaces the old day_number
  -- logical-session counter, which could put two "days" on the same date).
  log_date    date not null default (now() at time zone 'utc')::date,
  logged_at   timestamptz not null default now()
);

-- image_url was never populated (scanned photos are analyzed in-memory and
-- discarded, never persisted — deliberate, to avoid storage cost) — dropped
-- as dead schema. Safe/no-op if the column was never created either.
alter table public.daily_logs drop column if exists image_url;

-- Existing projects: add log_date, backfill it from logged_at's UTC date as a
-- one-time best-effort (no historical per-user timezone exists to do
-- better — any misdated legacy row ages out within retention_days regardless
-- of this), then drop the old day_number session-counter column it replaces.
alter table public.daily_logs add column if not exists log_date date;
update public.daily_logs set log_date = (logged_at at time zone 'utc')::date where log_date is null;
alter table public.daily_logs alter column log_date set not null;
alter table public.daily_logs alter column log_date set default (now() at time zone 'utc')::date;
alter table public.daily_logs add column if not exists fiber numeric not null default 0;
-- Sugar/sodium (Phase: expanded micronutrient tracking) and the pre/post-
-- workout meal-timing tag — see this table's own column comments above for
-- what each means. Same "safe to paste and re-run anytime" migration shape
-- as every other column added here.
alter table public.daily_logs add column if not exists sugar numeric not null default 0;
alter table public.daily_logs add column if not exists sodium numeric not null default 0;
alter table public.daily_logs add column if not exists workout_tag text not null default 'regular';
alter table public.daily_logs
  drop constraint if exists daily_logs_workout_tag_check,
  add constraint daily_logs_workout_tag_check check (workout_tag in ('pre_workout', 'post_workout', 'regular'));
drop index if exists idx_daily_logs_user_day;
alter table public.daily_logs drop column if exists day_number;

-- Per-ingredient breakdown (e.g. "Porridge with banana" -> oats/banana/milk as
-- separate rows), nullable/jsonb rather than a child table: bounded to 15
-- items x ~6 small fields by backend/models.py's IngredientItem, and this
-- table is already retention-capped at 7 days, so worst-case row growth
-- self-purges quickly instead of accumulating. null means "no breakdown on
-- record" (legacy rows, or a rename that collapsed back to one item) — both
-- the API and frontend treat that the same as a single implicit ingredient
-- equal to the row's own aggregate fields. Shape: array of
-- {food_name, weight_g, calories, protein, carbs, fats, fiber}.
alter table public.daily_logs add column if not exists ingredients jsonb;

-- Defense-in-depth, mirroring backend/models.py's IngredientItem list
-- (max_length=15): the service-role backend is the only writer and already
-- enforces this via Pydantic before it ever reaches Postgres, but a SQL-level
-- bound costs nothing on a column this small and guards against a future
-- direct-write path (see CLAUDE.md's note on RLS being defense-in-depth for
-- the same reason) ever silently writing an unbounded array.
alter table public.daily_logs
  drop constraint if exists daily_logs_ingredients_bounded,
  add constraint daily_logs_ingredients_bounded
    check (ingredients is null or (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 15));

-- Defense-in-depth numeric bounds, mirroring backend/models.py's
-- DailyLogCreate/DailyLogCorrection Field(...) limits exactly (same
-- generous-upper-bound-only-to-stop-absurd-values spirit as those comments
-- explain) — the service-role backend already enforces these via Pydantic
-- before a request ever reaches Postgres, but a column this cheap to bound
-- costs nothing and guards against a future direct-write path (an admin
-- script, a Supabase dashboard edit, a bug in write_tolerant's column-drop
-- retry) ever silently writing a negative or absurd value that then
-- corrupts every trends/analytics aggregation reading this table.
alter table public.daily_logs
  drop constraint if exists daily_logs_weight_g_bounded,
  add constraint daily_logs_weight_g_bounded check (weight_g > 0 and weight_g <= 10000);
alter table public.daily_logs
  drop constraint if exists daily_logs_calories_bounded,
  add constraint daily_logs_calories_bounded check (calories >= 0 and calories <= 20000);
alter table public.daily_logs
  drop constraint if exists daily_logs_protein_bounded,
  add constraint daily_logs_protein_bounded check (protein >= 0 and protein <= 2000);
alter table public.daily_logs
  drop constraint if exists daily_logs_carbs_bounded,
  add constraint daily_logs_carbs_bounded check (carbs >= 0 and carbs <= 2000);
alter table public.daily_logs
  drop constraint if exists daily_logs_fats_bounded,
  add constraint daily_logs_fats_bounded check (fats >= 0 and fats <= 2000);
alter table public.daily_logs
  drop constraint if exists daily_logs_fiber_bounded,
  add constraint daily_logs_fiber_bounded check (fiber >= 0 and fiber <= 500);
alter table public.daily_logs
  drop constraint if exists daily_logs_sugar_bounded,
  add constraint daily_logs_sugar_bounded check (sugar >= 0 and sugar <= 2000);
alter table public.daily_logs
  drop constraint if exists daily_logs_sodium_bounded,
  add constraint daily_logs_sodium_bounded check (sodium >= 0 and sodium <= 20000);

-- Discover "closing the loop" (Phase 2). When a row was logged from a
-- Discover catalog recipe — the detail sheet's "Log this" or Cook Mode's
-- finish screen (frontend/js/discover.js::persistRecipeLog via
-- POST /meals/{id}/log) — this holds that recipe's stable string id
-- (backend/data/discover_data.py's RECIPES[*]["id"], e.g.
-- "ro-sarmale"). Null for every other logging path (manual/scan/barcode/
-- a plain saved-meal quick-log), which is the overwhelming majority of
-- rows. NOT a foreign key: the catalog is a Python module, not a table
-- (same reasoning as ai_feature_usage.feature) — it's just a tag the
-- read-time "X of N cooked" + "Your rotation" aggregation
-- (services/discover_service.py) groups on. Nullable, no default: a
-- brand-new column added purely additively, so existing rows read back as
-- null (= "not a Discover cook") with nothing to backfill, and
-- write_tolerant() drops it and retries on a project that hasn't run this
-- migration yet, exactly like ingredients/sugar/sodium above.
alter table public.daily_logs add column if not exists discover_recipe_id text;
-- Same defense-in-depth spirit as the numeric bounds above: the recipe ids
-- this app actually ships are all well under 64 chars; anything longer is a
-- bug or a bad direct write, not a real value.
alter table public.daily_logs
  drop constraint if exists daily_logs_discover_recipe_id_bounded,
  add constraint daily_logs_discover_recipe_id_bounded
    check (discover_recipe_id is null or char_length(discover_recipe_id) <= 64);

create index if not exists idx_daily_logs_user_time on public.daily_logs (user_id, logged_at desc);
-- Serves the retention cleanup's `where logged_at < cutoff` (no user_id
-- predicate) — the composite index above can't be used efficiently for a
-- query that only filters on its second column.
create index if not exists idx_daily_logs_logged_at on public.daily_logs (logged_at);
-- Re-added (this file previously dropped it, on the claim that nothing
-- filtered by log_date — that's no longer true): routers/coach.py's
-- _remaining_macros() (shared by POST /coach/damage-control and POST
-- /coach/suggest-meals) filters daily_logs by exactly (user_id, log_date)
-- to total up "today so far", so this composite index serves that query
-- directly instead of falling back to a per-user scan over
-- idx_daily_logs_user_time.
create index if not exists idx_daily_logs_user_date on public.daily_logs (user_id, log_date);
-- Serves the Discover activity aggregation (GET /discover/activity ->
-- services/discover_service.py): "every Discover-cooked row for this user"
-- over the retained window. Partial — only the small minority of rows that
-- actually carry a discover_recipe_id are indexed, so it stays tiny
-- regardless of overall daily_logs volume — with discover_recipe_id itself
-- in the key so the "distinct recipes cooked" + per-recipe counts are
-- answered straight from the index.
create index if not exists idx_daily_logs_discover_recipe
  on public.daily_logs (user_id, discover_recipe_id)
  where discover_recipe_id is not null;

-- ----------------------------------------------------------------------------
-- daily_calorie_summary — one row per user per day that has ≥1 food log,
-- holding that day's total calories and the calorie target in force that day.
--
-- Why a persisted aggregate here, when trends/streaks are deliberately
-- computed at read time with NO summary table (see routers/trends.py): those
-- only ever need the 7-day retention window, which is small enough to
-- re-aggregate on every read. This table exists for the things that need
-- LONGITUDINAL history past that window — the Damage Control "zoom-out"
-- sparkline (14 days: config.py's damage_control_sparkline_days) and, later,
-- the Phase 2 Weekly Recap insights engine comparing a week against a
-- 4-/8-week baseline. daily_logs itself can't serve those: it's purged at 7
-- days (cleanup_old_logs / cleanup_service.py).
--
-- Kept deliberately tiny — user_id + date + two numerics, no id column (the
-- (user_id, date) pair IS the identity), one row per user per logged day.
-- Even a year of daily use is ~365 rows/user. Pruned at
-- summary_retention_days (90) by both cleanup paths below.
--
-- Maintained entirely by the trigger below — the FastAPI backend never
-- writes it directly (no extra round-trip on the hot POST /logs path), and
-- it can never drift from daily_logs because every daily_logs mutation
-- recomputes the affected day from scratch.
-- ----------------------------------------------------------------------------
create table if not exists public.daily_calorie_summary (
  user_id   uuid    not null references auth.users(id) on delete cascade,
  date      date    not null,
  calories  numeric not null default 0,
  -- Snapshot of profiles.daily_calories AS IT WAS when this day was last
  -- touched — so a later target change doesn't retroactively rewrite what
  -- the goal was on a past day (which is exactly the baseline an insights
  -- engine needs to compare "was I adherent that week").
  target    numeric not null default 2200,
  primary key (user_id, date)
);

-- Same "new table needs an explicit grant" rule as weight_logs /
-- push_subscriptions etc. — without this the service-role client gets a live
-- "permission denied for table daily_calorie_summary", not a silent no-op.
grant select, insert, update, delete on public.daily_calorie_summary to service_role, authenticated;

-- Recompute one (user, date) bucket from daily_logs and upsert it — or
-- delete it if that day no longer has any logs, keeping the table sparse.
-- SECURITY DEFINER (like handle_new_user / the quota RPCs) so it runs with
-- full rights regardless of which role's write fired the trigger; explicit
-- search_path is the standard hardening for a SECURITY DEFINER function.
create or replace function public.sync_daily_calorie_summary_for(p_user_id uuid, p_date date)
returns void as $$
declare
  day_total numeric;
  day_target numeric;
begin
  if p_user_id is null or p_date is null then
    return;
  end if;
  select coalesce(sum(calories), 0) into day_total
    from public.daily_logs where user_id = p_user_id and log_date = p_date;
  if day_total > 0 then
    select coalesce(daily_calories, 2200) into day_target
      from public.profiles where id = p_user_id;
    insert into public.daily_calorie_summary (user_id, date, calories, target)
    values (p_user_id, p_date, day_total, coalesce(day_target, 2200))
    on conflict (user_id, date)
      do update set calories = excluded.calories, target = excluded.target;
  else
    delete from public.daily_calorie_summary where user_id = p_user_id and date = p_date;
  end if;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.sync_daily_calorie_summary_for(uuid, date) from public;

create or replace function public.sync_daily_calorie_summary()
returns trigger as $$
begin
  -- On INSERT/DELETE only one (user, date) is affected. On an UPDATE that
  -- moves a row to a different day (a backdated correction), BOTH the old
  -- and new dates need recomputing.
  if tg_op = 'DELETE' then
    perform public.sync_daily_calorie_summary_for(old.user_id, old.log_date);
    return old;
  end if;
  perform public.sync_daily_calorie_summary_for(new.user_id, new.log_date);
  if tg_op = 'UPDATE' and (old.user_id is distinct from new.user_id or old.log_date is distinct from new.log_date) then
    perform public.sync_daily_calorie_summary_for(old.user_id, old.log_date);
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.sync_daily_calorie_summary() from public;

drop trigger if exists trg_sync_daily_calorie_summary on public.daily_logs;
create trigger trg_sync_daily_calorie_summary
  after insert or update or delete on public.daily_logs
  for each row execute procedure public.sync_daily_calorie_summary();

-- One-time backfill (idempotent — safe to re-run with the rest of this
-- script). Only ~7 days of daily_logs exist at any time, so this seeds at
-- most a week; the 14-day sparkline fills in the rest over its first fortnight
-- of use, then stays complete from the trigger onward.
insert into public.daily_calorie_summary (user_id, date, calories, target)
  select l.user_id, l.log_date, sum(l.calories), coalesce(p.daily_calories, 2200)
    from public.daily_logs l
    left join public.profiles p on p.id = l.user_id
   group by l.user_id, l.log_date, p.daily_calories
  on conflict (user_id, date) do update
    set calories = excluded.calories, target = excluded.target;

-- ----------------------------------------------------------------------------
-- saved_meals — user favorites/templates for instant logging (no AI call)
-- ----------------------------------------------------------------------------
create table if not exists public.saved_meals (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  weight_g    numeric not null,
  calories    numeric not null,
  protein     numeric not null default 0,
  carbs       numeric not null default 0,
  fats        numeric not null default 0,
  fiber       numeric not null default 0,
  sugar       numeric not null default 0,
  sodium      numeric not null default 0,
  -- Lets a user separate quick single-ingredient staples (yogurt, a banana)
  -- from full multi-ingredient meals when saving — purely a client-side
  -- filter/grouping label (two tabs in the Saved view), no backend behavior
  -- differs between the two. POST /meals/{id}/log doesn't care either way.
  type        text not null default 'meal' check (type in ('meal', 'product')),
  created_at  timestamptz not null default now()
);

alter table public.saved_meals add column if not exists fiber numeric not null default 0;
-- Same sugar/sodium addition as daily_logs above — a saved meal is a
-- template, so its snapshot should carry the same nutrient fields a fresh
-- log of it would.
alter table public.saved_meals add column if not exists sugar numeric not null default 0;
alter table public.saved_meals add column if not exists sodium numeric not null default 0;
alter table public.saved_meals add column if not exists type text not null default 'meal' check (type in ('meal', 'product'));
-- Same per-ingredient breakdown as daily_logs.ingredients above — a saved
-- meal is a template, so its breakdown (if any) is what gets copied into a
-- new daily_logs row on POST /meals/{id}/log.
alter table public.saved_meals add column if not exists ingredients jsonb;
-- How many servings this saved snapshot's weight_g/macros represent — plain
-- single-serving meals/products default to 1 (identical behavior to before
-- this column existed). A recipe built from several combined saved meals
-- (frontend's Recipe Builder) can set this >1, letting the frontend log any
-- fraction of it (see nutritionMath.js's scaleMacrosByWeight) instead of only
-- ever being able to log the whole batch at once. POST /meals/{id}/log
-- itself is unaware of this — logging still writes the stored snapshot
-- as-is; the per-serving math happens client-side before that call.
alter table public.saved_meals add column if not exists servings numeric not null default 1;
alter table public.saved_meals
  drop constraint if exists saved_meals_servings_positive,
  add constraint saved_meals_servings_positive check (servings > 0 and servings <= 100);

-- Same defense-in-depth bound as daily_logs.ingredients above.
alter table public.saved_meals
  drop constraint if exists saved_meals_ingredients_bounded,
  add constraint saved_meals_ingredients_bounded
    check (ingredients is null or (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 15));

-- Same defense-in-depth numeric bounds as daily_logs above, mirroring
-- backend/models.py's SavedMealCreate Field(...) limits exactly — a saved
-- meal is a template that gets copied verbatim into daily_logs on
-- POST /meals/{id}/log, so an unbounded value here would corrupt every
-- future log made from it, not just this row.
alter table public.saved_meals
  drop constraint if exists saved_meals_weight_g_bounded,
  add constraint saved_meals_weight_g_bounded check (weight_g > 0 and weight_g <= 10000);
alter table public.saved_meals
  drop constraint if exists saved_meals_calories_bounded,
  add constraint saved_meals_calories_bounded check (calories >= 0 and calories <= 20000);
alter table public.saved_meals
  drop constraint if exists saved_meals_protein_bounded,
  add constraint saved_meals_protein_bounded check (protein >= 0 and protein <= 2000);
alter table public.saved_meals
  drop constraint if exists saved_meals_carbs_bounded,
  add constraint saved_meals_carbs_bounded check (carbs >= 0 and carbs <= 2000);
alter table public.saved_meals
  drop constraint if exists saved_meals_fats_bounded,
  add constraint saved_meals_fats_bounded check (fats >= 0 and fats <= 2000);
alter table public.saved_meals
  drop constraint if exists saved_meals_fiber_bounded,
  add constraint saved_meals_fiber_bounded check (fiber >= 0 and fiber <= 500);
alter table public.saved_meals
  drop constraint if exists saved_meals_sugar_bounded,
  add constraint saved_meals_sugar_bounded check (sugar >= 0 and sugar <= 2000);
alter table public.saved_meals
  drop constraint if exists saved_meals_sodium_bounded,
  add constraint saved_meals_sodium_bounded check (sodium >= 0 and sodium <= 20000);

-- Composite, not just (user_id): every query filters by user_id AND orders by
-- created_at desc (see backend/routers/meals.py), so one index should serve
-- both the filter and the sort instead of filtering then sorting separately.
-- (Supersedes the old single-column idx_saved_meals_user, dropped below —
-- it's redundant once the composite index exists, since any query that could
-- use a user_id-only index can use the composite one too.)
drop index if exists idx_saved_meals_user;
create index if not exists idx_saved_meals_user_created on public.saved_meals (user_id, created_at desc);

-- daily_logs.saved_meal_id, down here because the table it points at has to
-- exist first.
--
-- Which saved meal this row was logged from, when it was logged from one
-- (the Saved tab's own cards or its Ready Now shelf, via POST /meals/{id}/log
-- or POST /logs). Null for every other path — manual entry, a photo/barcode
-- scan, a Discover cook — which is most rows.
--
-- `source` already said "saved_meal", but only in general: it could not say
-- WHICH one. That gap was a real bug, not a missing nicety. The Pantry's usage
-- tally (frontend/js/savedMealStats.js) increments when you log a saved meal
-- and decrements on the immediate Undo, but a journal entry deleted later —
-- minutes or days after — had nothing to trace back to, so counts only ever
-- climbed and never self-corrected. Matching on food_name instead was
-- rejected outright: two saved items can share a name, and decrementing the
-- wrong meal's history is worse than not decrementing at all.
--
-- A REAL foreign key (unlike discover_recipe_id above, which points at a
-- Python module rather than a table), and deliberately `on delete set null`,
-- NOT cascade: deleting a saved meal must never delete the food you actually
-- ate from it. Nulling the link is exactly right — the tally for that meal is
-- discarded wholesale at the same moment anyway (savedMealPhotos/-Stats'
-- teardown), so there is nothing left for the link to point at.
--
-- Nullable with no default, purely additive: existing rows read back as null
-- ("can't be attributed", which the frontend treats as a no-op rather than a
-- guess), nothing to backfill, and write_tolerant() drops the key and retries
-- on a project that hasn't run this migration yet — same rollout shape as
-- fiber/sugar/sodium/discover_recipe_id above.
--
-- No index: nothing queries BY this column. It is read back as a plain field
-- on rows already being fetched by (user_id, logged_at), so an index would be
-- write cost for no read.
alter table public.daily_logs add column if not exists saved_meal_id uuid
  references public.saved_meals(id) on delete set null;

-- ----------------------------------------------------------------------------
-- water_logs — individual +ml entries. Also retained retention_days days
-- (same rolling window as daily_logs above).
-- ----------------------------------------------------------------------------
create table if not exists public.water_logs (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  amount_ml   integer not null,
  -- Same real-calendar-date tagging as daily_logs.log_date above — see that
  -- column's comment.
  log_date    date not null default (now() at time zone 'utc')::date,
  logged_at   timestamptz not null default now()
);

-- Existing projects: same migration shape as daily_logs.log_date above.
alter table public.water_logs add column if not exists log_date date;
update public.water_logs set log_date = (logged_at at time zone 'utc')::date where log_date is null;
alter table public.water_logs alter column log_date set not null;
alter table public.water_logs alter column log_date set default (now() at time zone 'utc')::date;
drop index if exists idx_water_logs_user_day;
alter table public.water_logs drop column if exists day_number;

create index if not exists idx_water_logs_user_time on public.water_logs (user_id, logged_at desc);
create index if not exists idx_water_logs_logged_at on public.water_logs (logged_at); -- same reasoning as daily_logs above
create index if not exists idx_water_logs_user_date on public.water_logs (user_id, log_date);

-- Defense-in-depth bound, mirroring backend/models.py's WaterLogCreate.amount_ml
-- (Field(gt=0, le=5000)) exactly — see daily_logs' equivalent bounds above
-- for the full reasoning. Also keeps a single row incapable of blowing past
-- routers/water.py's own MAX_DAILY_WATER_ML=10000 daily-total guard by
-- itself (5000 is still comfortably under that per-entry).
alter table public.water_logs
  drop constraint if exists water_logs_amount_ml_bounded,
  add constraint water_logs_amount_ml_bounded check (amount_ml > 0 and amount_ml <= 5000);

-- ----------------------------------------------------------------------------
-- weight_logs — body-weight check-ins. Deliberately NOT part of the retention
-- window above: a weight trend is only useful across weeks/months (tracking a
-- cut/bulk/maintain), and a single row (one numeric + one timestamp) is tiny
-- enough that keeping it forever costs essentially nothing even at scale. The
-- cleanup job / cleanup_old_logs() below must never be extended to this table.
-- ----------------------------------------------------------------------------
create table if not exists public.weight_logs (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  weight_kg   numeric not null check (weight_kg > 0 and weight_kg < 500),
  logged_at   timestamptz not null default now()
);

create index if not exists idx_weight_logs_user_time on public.weight_logs (user_id, logged_at desc);

-- Tables created at project setup got these grants automatically as part of
-- Supabase's initial `public` schema configuration — that doesn't apply
-- retroactively to a table created later by hand, so it's granted
-- explicitly here (this is what "permission denied for table weight_logs"
-- from the service-role client means, if you hit it before this line ran).
grant select, insert, update, delete on public.weight_logs to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- custom_foods — the user's OWN nutrition facts, per 100g (Diagnostic F8/H3).
--
-- THE PROBLEM THIS SOLVES. No model and no public database will ever know a
-- local Romanian supplement's exact formulation. The reported case was
-- "Orez pudra Vitabolic" coming back at 85g carbs when its own label says 76:
-- USDA has no coverage, Open Food Facts has no entry, so the pipeline fell to
-- AI recall, which correctly returned a generic milled-rice figure. That gap
-- is not closable by prompting, by a bigger model, or by embeddings.
--
-- It IS closable by the one genuinely authoritative source the app already
-- had in the room and was throwing away: a person reading the label. Before
-- this table, a manual macro correction was written onto ONE daily_logs row
-- and discarded — the same product was re-estimated from scratch the next
-- day and got 85g again, forever. Now the correction is captured once and
-- reused, which makes the app's accuracy improve with use instead of
-- resetting daily.
--
-- KEY IS (user_id, normalized_name), not a barcode or a product id. The user
-- names the food in their own words, so the key has to be their words,
-- normalized (lowercased, diacritics folded, punctuation stripped, whitespace
-- collapsed — see services/custom_food_service.py::normalize_name, which MUST
-- stay in sync with this comment since Postgres never recomputes it). Storing
-- display_name alongside keeps the user's own capitalisation/diacritics for
-- anything that shows the name back to them.
--
-- PER 100G, not per portion. The correction arrives as totals for whatever
-- weight the user logged; the route divides by that weight before storing, so
-- one correction on a 38g scoop prices every future portion of any size. This
-- is also what lets the value slot into _resolve_ingredient's existing
-- per-100g trust order without a special case.
--
-- NOT part of RESET_TABLES (routers/account.py). Reset Progress wipes logged
-- HISTORY; this is reusable reference data the user built up, in the same
-- category as saved_meals and profile targets. Deleting the account still
-- removes it, via the on delete cascade below.
-- ----------------------------------------------------------------------------
create table if not exists public.custom_foods (
  id                 uuid primary key default uuid_generate_v4(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  -- The lookup key. Written by the backend only, never by a client.
  normalized_name    text not null check (length(normalized_name) between 1 and 200),
  -- What the user actually typed, for display.
  display_name       text not null check (length(display_name) between 1 and 200),
  -- The 4 required macros. Bounds mirror models.py's own field limits, and
  -- exist so a divide-by-a-tiny-weight can never persist an absurd figure.
  calories_per_100g  numeric not null check (calories_per_100g >= 0 and calories_per_100g <= 1000),
  protein_per_100g   numeric not null check (protein_per_100g >= 0 and protein_per_100g <= 100),
  carbs_per_100g     numeric not null check (carbs_per_100g >= 0 and carbs_per_100g <= 100),
  fats_per_100g      numeric not null check (fats_per_100g >= 0 and fats_per_100g <= 100),
  -- Secondary fields — default 0 rather than null, because unlike a database
  -- match (where 0 vs absent is a real distinction, see nutrition_db_service's
  -- _search_off comment) a user-entered value of 0 is a genuine reading.
  fiber_per_100g     numeric not null default 0 check (fiber_per_100g >= 0 and fiber_per_100g <= 100),
  sugar_per_100g     numeric not null default 0 check (sugar_per_100g >= 0 and sugar_per_100g <= 100),
  sodium_per_100g    numeric not null default 0 check (sodium_per_100g >= 0 and sodium_per_100g <= 100000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- One entry per food per user — a later correction of the same food UPDATES
-- it rather than accumulating duplicates that would race each other on read.
-- This is also the conflict target the upsert in custom_food_service relies on.
create unique index if not exists idx_custom_foods_user_name
  on public.custom_foods (user_id, normalized_name);

alter table public.custom_foods enable row level security;

-- Defense-in-depth only, like every other policy in this file: the backend
-- reads and writes this through the service-role client and filters by
-- user_id explicitly (see CLAUDE.md's "Two Supabase clients, two trust
-- levels"). These matter if the frontend ever queries Supabase directly.
drop policy if exists "Users manage own custom foods" on public.custom_foods;
create policy "Users manage own custom foods" on public.custom_foods
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- REQUIRED for a table added after initial project setup — see weight_logs'
-- identical comment above. Without this the service-role client gets a live
-- 500 ("permission denied for table custom_foods"), not a silent no-op.
grant select, insert, update, delete on public.custom_foods to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- body_measurements — free-form body-part measurements (waist, chest, arm,
-- etc. — the user names the measurement themselves, there's no fixed list).
-- Same "kept indefinitely" reasoning as weight_logs above: a body-measurement
-- trend is only useful across weeks/months, and the storage cost is
-- negligible. Unlike weight_logs, logged_at is user-specified (not always
-- "now") — measurements are often logged after the fact, so the frontend's
-- add/edit form lets the user pick the actual day and time.
-- ----------------------------------------------------------------------------
create table if not exists public.body_measurements (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  value       numeric not null check (value > 0),
  unit        text not null default 'cm',
  logged_at   timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

create index if not exists idx_body_measurements_user_time on public.body_measurements (user_id, logged_at desc);

-- Tightened to match backend/models.py's MeasurementCreate.value
-- (Field(gt=0, lt=1000)) exactly — the inline check above (value > 0) only
-- ever guarded the lower bound; this closes the same upper-bound gap
-- daily_logs/saved_meals/water_logs' bounds above close for their own
-- numeric fields.
alter table public.body_measurements
  drop constraint if exists body_measurements_value_bounded,
  add constraint body_measurements_value_bounded check (value > 0 and value < 1000);

grant select, insert, update, delete on public.body_measurements to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- workout_logs — training log: one row per exercise entry (sets/reps/weight).
-- Same "kept indefinitely" reasoning as weight_logs/body_measurements above —
-- a training log is only useful across weeks/months of progressive-overload
-- history, and the storage cost per row is negligible. Like body_measurements
-- (and unlike weight_logs), logged_at is user-specified: workouts are almost
-- always logged after the fact (at the gym, then reviewed later), not always
-- "right now". reps/weight_kg are per-set values assumed uniform across a
-- given entry's sets — a session with genuinely different reps per set (e.g.
-- a drop set) is logged as separate entries, same as how a user would write
-- it down on paper, rather than modeling arbitrary per-set variation.
-- ----------------------------------------------------------------------------
create table if not exists public.workout_logs (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  exercise_name text not null,
  sets          integer not null check (sets > 0 and sets <= 50),
  reps          integer not null check (reps > 0 and reps <= 200),
  weight_kg     numeric not null default 0 check (weight_kg >= 0 and weight_kg < 500),
  logged_at     timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index if not exists idx_workout_logs_user_time on public.workout_logs (user_id, logged_at desc);

grant select, insert, update, delete on public.workout_logs to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- workout_sessions / workout_sets — the Workout Diary: one row per gym
-- session, with per-set granularity (reps/weight/RPE) underneath it. This
-- supersedes workout_logs above (kept in place, unused going forward, so no
-- existing data is lost — see the guarded migration below; safe to drop
-- workout_logs manually later once you've verified the migration in
-- production). Kept indefinitely like workout_logs was, same reasoning: a
-- training log is only useful across weeks/months of history and the
-- storage cost is negligible.
--
-- calories_burned is a cached, server-computed estimate (see
-- backend/services/workout_service.py — a MET-based formula using the
-- user's latest weight_logs entry and an RPE-scaled effort factor),
-- recomputed on every set mutation rather than derived on read, so
-- trends_service and the dashboard's Activity Burn stat can read it
-- directly without recomputing.
-- ----------------------------------------------------------------------------
create table if not exists public.workout_sessions (
  id              uuid primary key default uuid_generate_v4(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  session_date    date not null default (now()::date),
  name            text,
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  notes           text,
  calories_burned numeric,
  -- Non-null only for rows created by the one-time workout_logs migration
  -- below — an idempotency marker (not a real foreign key: the source row
  -- lives in a table this feature no longer writes to) so re-running this
  -- script never re-migrates the same old entry twice.
  migrated_from_log_id uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_workout_sessions_user_date on public.workout_sessions (user_id, session_date desc);

grant select, insert, update, delete on public.workout_sessions to service_role, authenticated;

create table if not exists public.workout_sets (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  session_id    uuid not null references public.workout_sessions(id) on delete cascade,
  exercise_name text not null,
  -- Muscle-group/category snapshot from the exercise library
  -- (backend/data/discover_data.py / wger.de) at the moment this set was
  -- logged, used to look up a MET value — kept as its own copy per set
  -- rather than joined live, since the exercise library isn't a real table
  -- (curated data + a live external proxy) and a snapshot survives that
  -- data changing shape later.
  category      text,
  set_number    integer not null check (set_number > 0 and set_number <= 50),
  reps          integer not null check (reps > 0 and reps <= 200),
  weight_kg     numeric not null default 0 check (weight_kg >= 0 and weight_kg < 500),
  -- Rate of Perceived Exertion, 1-10, half-point increments allowed (e.g.
  -- 7.5) — null means the user skipped it for this set.
  rpe           numeric check (rpe is null or (rpe >= 1 and rpe <= 10)),
  logged_at     timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index if not exists idx_workout_sets_session on public.workout_sets (session_id);
create index if not exists idx_workout_sets_user_time on public.workout_sets (user_id, logged_at desc);

grant select, insert, update, delete on public.workout_sets to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- workout_routines / weekly_plan_days — the Weekly Plan Builder (Phase 2 of
-- the openGym-inspired upgrade). Deliberately separate from workout_sessions/
-- workout_sets above: a routine is a reusable *template* ("Push Day" ->
-- {Bench Press, Overhead Press, ...}), never logged history — starting a
-- planned workout still creates a normal workout_sessions row and logs real
-- workout_sets against it exactly as today, just pre-seeded from a routine's
-- exercise list rather than typed from scratch (backend/routers/routines.py,
-- frontend/js/routines.js). This is what moves the Workout Diary from
-- log-first (open it, decide what to do) to plan-first (the plan already
-- says what today is, logging just confirms it happened).
-- ----------------------------------------------------------------------------
create table if not exists public.workout_routines (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 100),
  -- Ordered list of {exercise_name, category, target_sets, target_reps} — a
  -- JSONB blob rather than a routine_exercises join table, since this is
  -- always read and written as one whole ordered list and never queried or
  -- filtered at the individual-exercise level the way workout_sets genuinely
  -- needs to be. "Start workout" copies these values in as each set's
  -- starting target; it never references this row live, so editing a
  -- routine later has no effect on sessions already started from it.
  exercises   jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_workout_routines_user on public.workout_routines (user_id);

grant select, insert, update, delete on public.workout_routines to service_role, authenticated;

-- Sparse — a weekday with no row here is simply unplanned/a rest day, the
-- same "row only exists if it means something" shape push_subscriptions
-- already uses, rather than pre-seeding 7 rows for every new user.
create table if not exists public.weekly_plan_days (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  -- 0=Monday..6=Sunday, matching the Workout Diary calendar's own
  -- Monday-first convention (frontend/js/workoutDiary.js::renderCalendar).
  weekday     smallint not null check (weekday >= 0 and weekday <= 6),
  routine_id  uuid not null references public.workout_routines(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (user_id, weekday)
);

create index if not exists idx_weekly_plan_days_user on public.weekly_plan_days (user_id);

grant select, insert, update, delete on public.weekly_plan_days to service_role, authenticated;

-- cardio_sessions — one duration-based cardio effort (Phase 3), attached to the
-- SAME workout_sessions row a strength session uses. A session can therefore
-- hold lifting and a finisher on the bike, and the dashboard's Activity chip,
-- trends and analytics all keep reading calories_burned from one place.
--
-- Its own table rather than widening workout_sets, because a cardio effort has
-- no reps, no weight, no set number and no RPE-scaled category MET — it has a
-- machine and that machine's own console readings. Widening workout_sets would
-- make six columns nullable-and-meaningless for every strength set ever logged
-- and put two different calorie engines behind one row shape.
--
-- Kept indefinitely, like workout_sessions and for the same reason (see that
-- table's own comment) — NOT part of the 7-day retention window, and
-- deliberately absent from cleanup_service/cleanup_old_logs().
create table if not exists public.cardio_sessions (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  session_id  uuid not null references public.workout_sessions(id) on delete cascade,
  -- 'treadmill' | 'stairmaster' | 'bike' | 'rower' | 'elliptical' | 'outdoor' |
  -- or free text for anything unrecognised, which
  -- services/cardio_service.py prices from the flat MET table instead.
  machine     text not null check (char_length(machine) between 1 and 60),
  -- Per-machine console readings. JSONB because the KEYS DIFFER BY MACHINE
  -- (speed_kmh/incline_percent vs steps_per_min vs watts vs split_seconds) and
  -- are always read and written as one whole blob, never filtered on
  -- individually — the same argument workout_routines.exercises already makes.
  params      jsonb not null default '{}'::jsonb,
  duration_minutes numeric not null check (duration_minutes > 0 and duration_minutes <= 600),
  calories_burned  numeric,
  -- Provenance, so the UI never has to guess which method produced a figure and
  -- a later equation change stays auditable against rows computed by the old
  -- one. 'acsm_walking' | 'acsm_running' | 'acsm_stepping' |
  -- 'acsm_leg_ergometry' | 'concept2_split_to_watts' | 'met_band_elliptical' |
  -- 'flat_met' — see services/cardio_service.py.
  equation_id text,
  -- True when the inputs fell outside the equation's published validity band,
  -- or when no published equation exists for that machine at all.
  is_estimate boolean not null default false,
  -- Phase 5: 'net' | 'gross' — which basis calories_burned is on. NET excludes
  -- the resting metabolism that would have happened anyway; GROSS includes it.
  -- The session's cached calories_burned is net, so a row has to say which one
  -- its own figure is, or the total would be a quiet sum of two different
  -- questions. Nullable and defaulted rather than `not null`: every row written
  -- before this column existed is net (js/workouts/cardio.js has always
  -- hardcoded it), which is exactly how routers/workouts.py reads a null.
  basis       text default 'net' check (basis is null or basis in ('net','gross')),
  logged_at   timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

-- Adding the column to a project that already ran the Phase 3 cardio migration.
-- Safe to re-run; `if not exists` makes it a no-op once applied.
alter table public.cardio_sessions
  add column if not exists basis text default 'net'
  check (basis is null or basis in ('net','gross'));

create index if not exists idx_cardio_sessions_session on public.cardio_sessions (session_id);
create index if not exists idx_cardio_sessions_user_time on public.cardio_sessions (user_id, logged_at desc);

-- REQUIRED for a table added after the initial Supabase project setup — without
-- it the service-role client gets a live 500 ("permission denied for table
-- cardio_sessions"), not a silent no-op. Same note weight_logs and
-- push_subscriptions already carry.
grant select, insert, update, delete on public.cardio_sessions to service_role, authenticated;

-- One-time migration of pre-existing workout_logs rows into the new
-- session/set shape, guarded by migrated_from_log_id so it's safe to leave
-- in this script permanently (like every other `if not exists` migration
-- here) — re-running it after the first successful pass is a no-op. Each
-- old row (a single exercise entry with a uniform sets/reps/weight_kg)
-- becomes one session plus N generated per-set rows; RPE is left null
-- since the old schema never captured it.
do $$
declare
  log record;
  new_session_id uuid;
begin
  for log in
    select wl.* from public.workout_logs wl
    where not exists (
      select 1 from public.workout_sessions ws where ws.migrated_from_log_id = wl.id
    )
  loop
    insert into public.workout_sessions
      (user_id, session_date, started_at, migrated_from_log_id, created_at)
    values
      (log.user_id, log.logged_at::date, log.logged_at, log.id, log.created_at)
    returning id into new_session_id;

    insert into public.workout_sets
      (user_id, session_id, exercise_name, set_number, reps, weight_kg, logged_at, created_at)
    select
      log.user_id, new_session_id, log.exercise_name, gs, log.reps, log.weight_kg, log.logged_at, log.created_at
    from generate_series(1, log.sets) as gs;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- ai_feature_usage — per-user, per-feature, per-UTC-day AI call counters.
-- This is the enforcement backbone for backend/services/ai_usage_service.py
-- (every AI-calling route's server-side quota guard) and the Settings → AI
-- Limits section in the frontend. Deliberately a real table, not in-memory
-- like services/quota_service.py / the old coach-chat-only counter it
-- replaces: those track shared PROVIDER-side capacity (same number for
-- every user, fine to lose on a restart), this tracks a PER-USER
-- entitlement that must survive a container restart/redeploy without silently
-- resetting everyone's daily allowance back to full.
--
-- `feature` is a small fixed set of string keys owned by ai_usage_service.py
-- (e.g. "scan", "scan_describe", "log_correction", "coach_chat",
-- "weekly_recap", "damage_control", "suggest_meals") — not a foreign key to
-- anything, since the set is tiny and defined in code, not user data.
-- (user_id, feature, usage_date) is the primary key so a single atomic
-- upsert (see increment_ai_feature_usage below) is all a call needs.
-- ----------------------------------------------------------------------------
create table if not exists public.ai_feature_usage (
  user_id     uuid not null references auth.users(id) on delete cascade,
  feature     text not null,
  usage_date  date not null,
  call_count  integer not null default 0 check (call_count >= 0),
  -- How many CAPPED refunds this row has handed back today — see
  -- refund_ai_feature_usage below. Added 2026-10-01; the ALTER below brings
  -- an existing project up to date.
  refund_count integer not null default 0 check (refund_count >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, feature, usage_date)
);

alter table public.ai_feature_usage
  add column if not exists refund_count integer not null default 0 check (refund_count >= 0);

create index if not exists idx_ai_feature_usage_user_date on public.ai_feature_usage (user_id, usage_date);

grant select, insert, update, delete on public.ai_feature_usage to service_role, authenticated;

-- Atomic increment-or-insert for one (user, feature, today) row — the plain
-- Supabase REST client can't do a race-free "read count, +1, write" itself,
-- so this is a real RPC. Superseded as the enforcement path by
-- try_consume_ai_feature_usage() below (which closes the check-then-act race
-- a bare increment still leaves for the caller to introduce) but kept as a
-- standalone primitive.
-- SECURITY DEFINER because the backend always calls this off its
-- service-role client anyway; kept explicit here so the function's own
-- permissions aren't accidentally dependent on which role calls it.
--
-- IMPORTANT: PostgreSQL grants EXECUTE on every newly created function to
-- PUBLIC by default (unlike tables) — that default silently survives a
-- later `create or replace function` too, since replacing a function does
-- not touch its existing grants. A bare `grant ... to service_role,
-- authenticated` line therefore does NOT stop other roles (anon, or PUBLIC
-- generally) from also calling it; only an explicit `revoke ... from
-- public` actually removes the default. This matters a lot here
-- specifically: this function is SECURITY DEFINER (bypasses RLS) and takes
-- an arbitrary p_user_id with no check that it matches the caller's own
-- auth.uid() — it trusts the backend to only ever pass the authenticated
-- user's own id (see ai_usage_service.py). Previously granted to
-- `authenticated` too, which let ANY logged-in user call this directly via
-- the public anon key + their own session and pass a DIFFERENT user's id,
-- inflating a stranger's quota counters to lock them out of AI features —
-- entirely bypassing the FastAPI backend. Restricted to service_role only:
-- this RPC is never meant to be reachable from the frontend.
--
-- NOTE on statement order: the `revoke` below must come AFTER `create or
-- replace function`, not before — on a brand-new database (this script's
-- very first run) the function doesn't exist yet at the top of the file, and
-- `revoke ... on function <not-yet-existing>` errors out, breaking this
-- script's "safe to paste and re-run anytime, even on a fresh project"
-- property (see this file's own comment on `create policy` above for the
-- same idempotency goal).
create or replace function public.increment_ai_feature_usage(p_user_id uuid, p_feature text)
returns integer as $$
declare
  new_count integer;
begin
  insert into public.ai_feature_usage (user_id, feature, usage_date, call_count, updated_at)
  values (p_user_id, p_feature, (now() at time zone 'utc')::date, 1, now())
  on conflict (user_id, feature, usage_date)
  do update set call_count = public.ai_feature_usage.call_count + 1, updated_at = now()
  returning call_count into new_count;
  return new_count;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.increment_ai_feature_usage(uuid, text) from public;
grant execute on function public.increment_ai_feature_usage(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- ai_feature_usage_monthly — same shape and purpose as ai_feature_usage
-- above, one calendar-month bucket instead of one UTC day. Only a handful of
-- features actually need this (currently just "weekly_recap" —
-- backend/services/ai_usage_service.py's _FEATURE_MONTHLY_LIMIT_SETTINGS):
-- a feature whose real, product-level cadence is "roughly weekly" (already
-- cached 7 days server-side, see coach_cache_service.py) makes little sense
-- gated by a DAILY count alone — "N times a day" was never a real usage
-- pattern for it, only a monthly ceiling actually matches how often it's
-- meant to be regenerated. Kept as a genuinely separate table rather than
-- computed by summing ai_feature_usage's daily rows over a month: that
-- table's own cleanup job only keeps ~2 days of history (it only ever needs
-- "today"), so a month-long SUM would silently undercount once those rows
-- age out. `usage_month` is always the first-of-month date (never the exact
-- day), so (user_id, feature, usage_month) stays a stable primary key
-- regardless of which day within the month a call lands on.
-- ----------------------------------------------------------------------------
create table if not exists public.ai_feature_usage_monthly (
  user_id      uuid not null references auth.users(id) on delete cascade,
  feature      text not null,
  usage_month  date not null,
  call_count   integer not null default 0 check (call_count >= 0),
  updated_at   timestamptz not null default now(),
  primary key (user_id, feature, usage_month)
);

create index if not exists idx_ai_feature_usage_monthly_user_month on public.ai_feature_usage_monthly (user_id, usage_month);

grant select, insert, update, delete on public.ai_feature_usage_monthly to service_role, authenticated;

-- Same atomic upsert-increment shape as increment_ai_feature_usage above,
-- just bucketed to the first of the current UTC month instead of today.
-- Same "service_role only, explicit revoke from public" reasoning too —
-- see increment_ai_feature_usage's comment above (including the note on why
-- the revoke must come AFTER create, not before).
create or replace function public.increment_ai_feature_usage_monthly(p_user_id uuid, p_feature text)
returns integer as $$
declare
  new_count integer;
begin
  insert into public.ai_feature_usage_monthly (user_id, feature, usage_month, call_count, updated_at)
  values (p_user_id, p_feature, date_trunc('month', now() at time zone 'utc')::date, 1, now())
  on conflict (user_id, feature, usage_month)
  do update set call_count = public.ai_feature_usage_monthly.call_count + 1, updated_at = now()
  returning call_count into new_count;
  return new_count;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.increment_ai_feature_usage_monthly(uuid, text) from public;
grant execute on function public.increment_ai_feature_usage_monthly(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- try_consume_ai_feature_usage — the real enforcement primitive every AI
-- route should call instead of the old has_capacity()-then-record_usage()
-- two-step. That two-step is a classic check-then-act race: two concurrent
-- requests from the same user can both run the has_capacity() SELECT and
-- both see "1 remaining" before either has recorded its own call, so both
-- proceed — a user with exactly 1 call left could fire N concurrent
-- requests and get up to N of them through. A bare increment RPC's own
-- upsert is individually atomic (no lost updates to the counter itself),
-- but nothing serialized the CHECK against the INCREMENT as one unit, which
-- is what actually enforces the cap.
--
-- This function closes that gap by doing the check and the increment (both
-- the daily counter, and — when p_monthly_limit is not null — the monthly
-- one too) as a single statement sequence inside one round trip. The
-- `insert ... on conflict (...) do update ... returning` pattern takes a
-- real row-level lock on the target (user, feature, day) row for the
-- duration of this function call, so a second concurrent caller for the
-- SAME row blocks until the first one commits or rolls back and only then
-- sees the post-increment count — there is no window where two callers can
-- both observe "room available" before either has actually spent it.
--
-- If either axis is over its limit, the RAISE below is caught by the
-- EXCEPTION block, which — because it's the same PL/pgSQL block that made
-- the writes — rolls back every insert/update this call made (daily AND
-- monthly, if both were attempted) via an implicit savepoint, releasing the
-- row lock(s) along with it. A rejected call therefore never costs the user
-- any quota, and the two axes move together or not at all (never a daily
-- increment with no matching monthly one, or vice versa).
create or replace function public.try_consume_ai_feature_usage(
  p_user_id uuid,
  p_feature text,
  p_daily_limit integer,
  p_monthly_limit integer default null
)
returns table(allowed boolean, daily_count integer, monthly_count integer) as $$
declare
  v_daily_count integer;
  v_monthly_count integer := null;
begin
  insert into public.ai_feature_usage (user_id, feature, usage_date, call_count, updated_at)
  values (p_user_id, p_feature, (now() at time zone 'utc')::date, 1, now())
  on conflict (user_id, feature, usage_date)
  do update set call_count = public.ai_feature_usage.call_count + 1, updated_at = now()
  returning call_count into v_daily_count;

  if v_daily_count > p_daily_limit then
    raise exception 'ai_feature_usage_over_limit';
  end if;

  if p_monthly_limit is not null then
    insert into public.ai_feature_usage_monthly (user_id, feature, usage_month, call_count, updated_at)
    values (p_user_id, p_feature, date_trunc('month', now() at time zone 'utc')::date, 1, now())
    on conflict (user_id, feature, usage_month)
    do update set call_count = public.ai_feature_usage_monthly.call_count + 1, updated_at = now()
    returning call_count into v_monthly_count;

    if v_monthly_count > p_monthly_limit then
      raise exception 'ai_feature_usage_over_limit';
    end if;
  end if;

  return query select true, v_daily_count, v_monthly_count;
exception
  when raise_exception then
    -- Every write this call made above is rolled back automatically here
    -- (this EXCEPTION block is what makes the enclosing statements act as
    -- one all-or-nothing unit) — the caller spent nothing on a rejected
    -- attempt.
    return query select false, null::integer, null::integer;
end;
$$ language plpgsql security definer set search_path = public;

-- Same reasoning as increment_ai_feature_usage above: service_role only,
-- never `authenticated` — this takes a caller-supplied p_user_id and must
-- only ever be invoked by the trusted backend on the authenticated user's
-- own behalf, never directly by a client.
revoke all on function public.try_consume_ai_feature_usage(uuid, text, integer, integer) from public;
grant execute on function public.try_consume_ai_feature_usage(uuid, text, integer, integer) to service_role;

-- ----------------------------------------------------------------------------
-- refund_ai_feature_usage — the exact inverse of try_consume_ai_feature_usage
-- above, and the piece that was missing entirely (Diagnostic F5).
--
-- try_consume() deliberately spends a unit BEFORE the provider call, which is
-- the only ordering that can close the check-then-act race documented above.
-- The cost of that ordering is that a call which never produced an answer —
-- a provider timeout, a 5xx, an exhausted fallover chain, a dropped mobile
-- upload — had permanently consumed one of the user's 8 daily scans, with no
-- operation anywhere in the codebase able to give it back. A transient
-- infrastructure fault became a permanent entitlement loss.
--
-- What this does NOT undo: an attempt the provider actually answered. An
-- invalid_input verdict is a real, billed round trip in which a model looked
-- at the input and judged it non-food — the caller keeps charging for those
-- (see routers/scan.py, which refunds from its generic exception handler and
-- explicitly not from its InvalidFoodInputError handler).
--
-- CLAMPED AT ZERO, and only ever touches an EXISTING row. The
-- `call_count > 0` guard in the `where` means a duplicate or spurious refund can never mint
-- free quota or leave a negative counter behind — the worst case is a no-op.
-- That property matters because the caller invokes this from an exception
-- path, which is exactly where retries and double-handling are most likely.
--
-- p_refund_monthly mirrors try_consume's p_monthly_limit being non-null: the
-- two axes were spent together as one unit, so they must be returned together
-- as one unit, or a monthly-gated feature (weekly_recap) would drift.
--
-- DAILY REFUND CAP (2026-10-01). Every failure refunded here was still a
-- BILLED provider call, so an uncapped refund let anyone able to provoke
-- failures make paid calls forever without their counter moving. With
-- p_max_refunds set, a row gives back at most that many units per day,
-- tracked in refund_count; past it this returns false and the attempt stays
-- charged. The cap check and the decrement are ONE conditional UPDATE, and
-- PostgreSQL re-evaluates its WHERE against the latest row version when two
-- refunds race on the same row, so concurrent failures cannot both slip
-- under the cap. The value is passed by the backend
-- (ai_usage_service._DAILY_REFUND_LIMIT), exactly like try_consume's limits.
--
-- p_max_refunds NULL = uncapped AND uncounted. That is both the backend's
-- choice for a failure that made no provider call at all (the account-wide
-- ProviderCapacityError stop — it cost nothing) and what an older backend
-- calling with only the first three arguments gets, i.e. the pre-cap
-- behaviour, so this can be applied before or after the code deploys.
--
-- Returns whether a unit was actually given back. The return type changed
-- (void -> boolean) along with the new argument, which CREATE OR REPLACE
-- cannot do — hence the DROP of the old three-argument signature first.
drop function if exists public.refund_ai_feature_usage(uuid, text, boolean);

create or replace function public.refund_ai_feature_usage(
  p_user_id uuid,
  p_feature text,
  p_refund_monthly boolean default false,
  p_max_refunds integer default null
)
returns boolean as $$
begin
  update public.ai_feature_usage
     set call_count = call_count - 1,
         refund_count = refund_count + (case when p_max_refunds is null then 0 else 1 end),
         updated_at = now()
   where user_id = p_user_id
     and feature = p_feature
     and usage_date = (now() at time zone 'utc')::date
     and call_count > 0
     and (p_max_refunds is null or refund_count < p_max_refunds);

  if not found then
    -- Nothing spent today, or this user's refunds for the feature are used
    -- up. Either way nothing is returned, monthly axis included.
    return false;
  end if;

  if p_refund_monthly then
    update public.ai_feature_usage_monthly
       set call_count = greatest(0, call_count - 1), updated_at = now()
     where user_id = p_user_id
       and feature = p_feature
       and usage_month = date_trunc('month', now() at time zone 'utc')::date;
  end if;

  return true;
end;
$$ language plpgsql security definer set search_path = public;

-- Same reasoning as the two functions above: service_role only. This one is
-- if anything MORE important to lock down — a client able to call it directly
-- could refund its own quota in a loop and make the per-user cap meaningless.
revoke all on function public.refund_ai_feature_usage(uuid, text, boolean, integer) from public;
grant execute on function public.refund_ai_feature_usage(uuid, text, boolean, integer) to service_role;

-- SUPABASE-SPECIFIC HARDENING (2026-10-01 quota audit). `revoke ... from
-- public` above removes PostgreSQL's own default grant, but a Supabase
-- project ALSO carries `alter default privileges in schema public grant all
-- on functions to anon, authenticated, service_role`, which grants EXECUTE to
-- those roles BY NAME. A revoke from PUBLIC does not touch a grant made to a
-- named role, so on a stock project all four quota functions could still be
-- reachable through PostgREST (`supabase.rpc(...)`) with nothing but the
-- public anon key. For refund_ai_feature_usage that means unlimited AI scans;
-- for try_consume/increment it means locking another user out by passing
-- their id. Revoking from the named roles explicitly is a no-op where the
-- grant never existed, so this is safe to re-run on any project.
revoke all on function public.increment_ai_feature_usage(uuid, text) from anon, authenticated;
revoke all on function public.increment_ai_feature_usage_monthly(uuid, text) from anon, authenticated;
revoke all on function public.try_consume_ai_feature_usage(uuid, text, integer, integer) from anon, authenticated;
revoke all on function public.refund_ai_feature_usage(uuid, text, boolean, integer) from anon, authenticated;

-- The usage tables are written only by the SECURITY DEFINER functions above
-- (and the service-role backend). RLS already allows `authenticated` nothing
-- but SELECT on its own rows, but the table-level grant above still lists
-- insert/update/delete — narrowed here so a future permissive policy cannot
-- silently turn into a way to delete one's own counter.
revoke insert, update, delete on public.ai_feature_usage from authenticated, anon;
revoke insert, update, delete on public.ai_feature_usage_monthly from authenticated, anon;

-- ----------------------------------------------------------------------------
-- push_subscriptions — one row per (account, physical install) a user has
-- granted Web Push permission on (a user can have several: phone + laptop +
-- a second browser).
--
-- `device_id` — NOT `endpoint` — is the identity of "one device". A browser
-- silently rotates `endpoint` on its own initiative (key refresh, storage
-- pressure) and fires `pushsubscriptionchange`; if the upsert keyed on
-- `endpoint`, every rotation would leave the pre-rotation row behind as a
-- still-briefly-deliverable ORPHAN, and the user would get two identical
-- notifications for the one device (this was the actual duplicate-push bug).
-- `device_id` is a UUID the client generates once and keeps in localStorage
-- (frontend/js/notifications.js::getDeviceId) — stable across every endpoint
-- rotation, so upserting on (user_id, device_id) collapses all of a device's
-- churn back onto its single row. It is nullable only for rows written by a
-- client older than this column; NULLs are distinct in the partial unique
-- index below, so those legacy rows neither collide nor block the new key.
--
-- `endpoint` is still globally unique (the push service mints a fresh one
-- per (device, browser profile, origin), never reused) and kept `unique` as
-- a second guard + the conflict target for the endpoint-unchanged
-- resubscribe path. p256dh/auth_key are the subscription's own public key +
-- auth secret (PushSubscriptionJSON.keys from the browser), required by the
-- Web Push encryption spec (RFC 8291) — both opaque, non-secret-to-us blobs
-- the push service itself needs, not credentials for this app. Deliberately
-- no RLS-bypassing read path from the frontend: subscriptions are
-- written/read only by this user's own browser (via the backend) and
-- consumed only by the backend's own scheduler (service-role client), never
-- listed back to the frontend.
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth_key     text not null,
  -- Free-text browser UA at subscribe time — purely a debugging aid for
  -- "why didn't my phone get a notification", never parsed/branched on.
  user_agent   text,
  -- Client-generated, localStorage-persisted per-install UUID. The real
  -- upsert key (see this table's header comment) — one row per (user_id,
  -- device_id) no matter how often the browser rotates `endpoint`.
  device_id    text,
  created_at   timestamptz not null default now(),
  -- Bumped on every successful send AND every app-open resubscribe (see
  -- backend/services/push_service.py + routers/notifications.py) — so a row
  -- that's gone cold for months is a device that's really gone, and
  -- cleanup_old_logs() / cleanup_service.py prune it. That matters because
  -- some push services silently blackhole a dead endpoint instead of ever
  -- returning the 404/410 that would trigger the inline self-clean below.
  last_seen_at timestamptz not null default now()
);
create index if not exists idx_push_subscriptions_user_id on public.push_subscriptions(user_id);

-- Existing projects created before device_id existed: add it BEFORE creating
-- the unique index that depends on it.
alter table public.push_subscriptions add column if not exists device_id text;
-- One row per (account, physical install). Partial (device_id not null) so
-- rows from an older client — which never sent a device_id — don't collide
-- with each other on a shared NULL.
create unique index if not exists uq_push_subscriptions_user_device
  on public.push_subscriptions(user_id, device_id) where device_id is not null;

-- Tables created after initial project setup don't automatically inherit
-- Supabase's default `public`-schema grants (see weight_logs' identical
-- comment above, first hit with this exact "permission denied for table X"
-- error from the service-role client) — granted explicitly here for the
-- same reason.
grant select, insert, update, delete on public.push_subscriptions to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- notification_preferences — one row per user, account configuration (same
-- category as profiles itself, not history) so it's deliberately excluded
-- from backend/routers/account.py's RESET_TABLES the same way profiles is.
-- The last_*_sent columns are the server-side equivalent of the old
-- frontend-only localStorage "have I already reminded today" keys
-- (frontend/js/reminders.js's KEY_LAST_FIRED etc.) — they have to live here
-- now instead, since the whole point of real Web Push is firing while no
-- tab is open to hold that state client-side.
-- ----------------------------------------------------------------------------
create table if not exists public.notification_preferences (
  user_id                  uuid primary key references auth.users(id) on delete cascade,
  -- Master switch — distinct from the browser's own Notification permission
  -- grant. Flipped on only after a real PushManager.subscribe() succeeds
  -- (frontend/js/notifications.js). Turning it back OFF deliberately does a
  -- full teardown (browser-side subscription.unsubscribe() + DELETE
  -- /notifications/subscribe), not just this flag — a subscription this
  -- user has switched off would otherwise never be attempted again, so it
  -- would never hit the 410-Gone self-cleaning path in
  -- backend/services/push_service.py either, leaving a permanently-idle row
  -- behind forever. Re-enabling later costs one fresh, instant
  -- pushManager.subscribe() call, no new permission prompt (browser
  -- Notification permission and the push subscription itself are two
  -- separate things — permission, once granted, stays granted).
  push_enabled             boolean not null default false,
  daily_reminder_enabled   boolean not null default true,
  -- "fixed" = one reminder at daily_reminder_time; "interval" = a repeating
  -- check-in every reminder_interval_hours instead of a single daily time —
  -- the "or an interval" option from the product ask. Both modes still
  -- respect quiet_hours_start/end below.
  reminder_mode            text not null default 'fixed' check (reminder_mode in ('fixed', 'interval')),
  -- "HH:MM" 24h, interpreted in the user's own profiles.timezone — validated
  -- by backend/models.py, not a DB constraint (keeping the validation regex
  -- in one place). Only meaningful when reminder_mode = 'fixed'.
  daily_reminder_time      text not null default '19:00',
  -- Only meaningful when reminder_mode = 'interval'. Bounded 1-12: below 1
  -- is indistinguishable from spam, above 12 is indistinguishable from once
  -- a day (which 'fixed' already covers better, with a time the user
  -- actually chose).
  reminder_interval_hours  integer not null default 4 check (reminder_interval_hours between 1 and 12),
  smart_nudges_enabled     boolean not null default true,
  weekly_recap_enabled     boolean not null default true,
  -- Quiet hours suppress every push type below, not just the smart nudges —
  -- a user picking a daily-reminder time that lands inside their own quiet
  -- hours is an intentional choice already reflected in daily_reminder_time,
  -- but a computed "how far off are you today" nudge always defers to this
  -- window instead. May wrap midnight (e.g. 22:00 -> 08:00) — see
  -- services/notification_service.py::in_quiet_hours for the wraparound
  -- handling.
  quiet_hours_start        text not null default '22:00',
  quiet_hours_end          text not null default '08:00',
  -- Drives which of frontend/js/i18n.js's two dictionaries the PUSH BODY
  -- TEXT itself is generated in (backend/services/notification_copy.py) —
  -- deliberately a stored column, not derived per-request, because a
  -- background sweep has no live request/Accept-Language header to read;
  -- the frontend pushes its current UI language here on every save (see
  -- notifications.js) and again via onLanguageChange so a language switch
  -- takes effect on the next scheduled push, not just the in-app UI.
  language                 text not null default 'en' check (language in ('en', 'ro')),
  last_daily_reminder_sent_at timestamptz,
  last_food_nudge_sent     date,
  last_water_nudge_sent    date,
  last_weekly_recap_sent   date,
  -- Phase 2: the "already sent today" marker for the Discover
  -- "cook what fits tonight" push (kind "discover_pick" —
  -- services/notification_copy.py / notification_service.should_send_discover_pick),
  -- exactly mirroring last_food_nudge_sent / last_water_nudge_sent above.
  -- The nudge itself is gated on smart_nudges_enabled (it's a computed,
  -- contextual nudge, not a user-chosen check-in time), so it deliberately
  -- has no enable column of its own. Null = never sent.
  last_discover_pick_sent  date,
  updated_at               timestamptz not null default now()
);

-- Existing projects: last_daily_reminder_sent was a `date` (one fixed-time
-- reminder/day was the only mode that existed) — 'interval' mode needs a
-- real timestamp to measure "how long since the last one" against, so this
-- migrates to timestamptz. Best-effort backfill (midnight UTC on the old
-- date) rather than left null: a null reads as "never sent," which for an
-- interval-mode user who just migrated would send one reminder immediately
-- instead of waiting out a full interval — a harmless one-time nudge, but
-- the backfill avoids it being the common case for every existing user at
-- once.
alter table public.notification_preferences add column if not exists last_daily_reminder_sent_at timestamptz;
alter table public.notification_preferences add column if not exists last_daily_reminder_sent date;
update public.notification_preferences
  set last_daily_reminder_sent_at = last_daily_reminder_sent::timestamptz
  where last_daily_reminder_sent_at is null and last_daily_reminder_sent is not null;
alter table public.notification_preferences drop column if exists last_daily_reminder_sent;
alter table public.notification_preferences add column if not exists reminder_mode text not null default 'fixed';
alter table public.notification_preferences
  drop constraint if exists notification_preferences_reminder_mode_check,
  add constraint notification_preferences_reminder_mode_check check (reminder_mode in ('fixed', 'interval'));
alter table public.notification_preferences add column if not exists reminder_interval_hours integer not null default 4;
alter table public.notification_preferences
  drop constraint if exists notification_preferences_reminder_interval_hours_check,
  add constraint notification_preferences_reminder_interval_hours_check check (reminder_interval_hours between 1 and 12);
alter table public.notification_preferences add column if not exists language text not null default 'en';
alter table public.notification_preferences
  drop constraint if exists notification_preferences_language_check,
  add constraint notification_preferences_language_check check (language in ('en', 'ro'));
-- Phase 2 (Discover "cook what fits tonight" push) — same nullable `date`
-- "already sent today" marker shape as last_food_nudge_sent above.
-- notification_scheduler.py additionally treats the mere PRESENCE of this
-- column (select("*") omits it pre-migration) as the feature's on-switch,
-- so a backend deploy that lands before this line is run simply doesn't
-- send the new kind yet instead of re-sending it every sweep.
alter table public.notification_preferences add column if not exists last_discover_pick_sent date;

-- Same "granted explicitly, doesn't apply retroactively" reasoning as
-- push_subscriptions' identical grant just above.
grant select, insert, update, delete on public.notification_preferences to service_role, authenticated;

-- Existing projects: the trigger below only fires for auth.users rows
-- inserted AFTER this migration runs, so every already-existing user needs a
-- one-time backfill here too (all-defaults, push_enabled false — nobody is
-- silently opted into push by re-running this script).
insert into public.notification_preferences (user_id)
select id from auth.users
on conflict (user_id) do nothing;

-- ----------------------------------------------------------------------------
-- pet_state — Ollie's Tamagotchi-style health, one row per user. Hunger/
-- hydration are deliberately NOT columns here: they're computed at read time
-- on the frontend from data that already exists (today's logged calories vs.
-- profiles.daily_calories, today's water_logs total vs. profiles.
-- daily_water_ml) — same "computed at read time, no second table" principle
-- as trends_service.compute_trends(), so there's no second source of truth
-- that can drift from the real nutrition data. `hearts` is the one genuinely
-- persistent piece: it only changes once a day, via
-- backend/services/pet_scheduler.py's sweep judging the PREVIOUS local day's
-- adherence (see that file + pet_service.evaluate_day/apply_result) — never
-- written directly by the frontend, so it can't be gamed by a client poking
-- the value without the logs to back it up.
-- ----------------------------------------------------------------------------
create table if not exists public.pet_state (
  user_id             uuid primary key references auth.users(id) on delete cascade,
  -- Keep in sync by hand with backend/services/pet_service.py's MAX_HEARTS —
  -- same manual-sync discipline as RETENTION_DAYS elsewhere in this file.
  hearts              smallint not null default 4 check (hearts between 0 and 4),
  -- Last LOCAL calendar date (the user's own profiles.timezone) whose
  -- adherence has already been judged and applied to `hearts`. Null means
  -- "never evaluated yet" (a brand-new row) — pet_scheduler.py bootstraps
  -- this to yesterday on first sight of a user rather than retroactively
  -- judging unknown history. Prevents double-deduction/regeneration if the
  -- sweep runs more than once around a day boundary or catches up after
  -- downtime.
  last_evaluated_date date,
  updated_at          timestamptz not null default now()
);

-- Tables created after initial Supabase project setup need this granted
-- explicitly — see weight_logs' identical comment above.
grant select, insert, update, delete on public.pet_state to service_role, authenticated;

-- ----------------------------------------------------------------------------
-- discover_challenges — Phase 3 of the Discover overhaul ("The Payoff"). One
-- rotating weekly challenge (backend/data/discover_data.py's
-- DISCOVER_CHALLENGES, chosen by ISO-week number so every user sees the same
-- one each week), scored purely from daily_logs.discover_recipe_id rows in
-- that week — the same "closing the loop" signal Phase 2 already records, no
-- new write path. One row per user per week (composite PK). Completing it
-- HEALS exactly one Ollie heart (services/pet_service.heal_one, clamped at
-- MAX_HEARTS) and banks a badge — and that is the ONLY thing it can do: a
-- challenge never removes a heart and is not part of the adherence streak,
-- which stays the sole daily-discipline judge (see pet_scheduler.py /
-- pet_service.evaluate_day). Modelled on pet_state: written only by
-- pet_scheduler.py's 30-minute sweep (never a direct client write), lazily
-- created on first sight of a user in a given week.
--
-- NOT retention-purged (like weight_logs / pet_state, and unlike daily_logs):
-- every completed row is also a permanently-earned badge on the user's
-- shelf, and one row per user per week is negligible storage even at scale.
-- ----------------------------------------------------------------------------
create table if not exists public.discover_challenges (
  user_id       uuid not null references auth.users(id) on delete cascade,
  -- ISO-8601 year-week key in the user's OWN local week (their
  -- profiles.timezone), e.g. "2026-W35" — derived by the sweep the same way
  -- it already derives local_today for hearts (services/daytime_service.py).
  iso_week      text not null,
  -- Stable key into DISCOVER_CHALLENGES for the challenge active that week.
  -- Persisted, not recomputed on read, so editing the rotation catalog
  -- later can't retroactively swap the goal a user is already part-way
  -- through.
  challenge_key text not null,
  -- Qualifying Discover recipes cooked so far this week (distinct count for
  -- every current challenge type). A cache of the read-time rollup the
  -- sweep and GET /discover/challenge both recompute from daily_logs — kept
  -- here so a plain single-row read is enough to paint the bar.
  progress      smallint not null default 0 check (progress >= 0),
  -- How many are needed — copied from the challenge definition at row
  -- creation so the bar's denominator is stable for the week.
  target        smallint not null check (target > 0),
  -- Set once, the first sweep that observes progress >= target. Null while
  -- still in progress. Never cleared afterwards — deleting a log later does
  -- not un-bank a completed challenge.
  completed_at  timestamptz,
  -- Whether the one-heart heal has already been applied for this
  -- completion. Separate from completed_at only for sweep idempotency (the
  -- sweep runs every 30 min): heal on the first sweep that sees
  -- completed_at set with this still false, then flip it. Also set true
  -- with NO heal when hearts were already at MAX_HEARTS — the badge is the
  -- reward in that case.
  heart_awarded boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (user_id, iso_week)
);

-- Serves the badge shelf ("every week this user has ever completed") on
-- GET /discover/challenge without scanning the whole table.
create index if not exists idx_discover_challenges_completed
  on public.discover_challenges (user_id, completed_at)
  where completed_at is not null;

-- Tables created after initial Supabase project setup need this granted
-- explicitly — see weight_logs' identical comment above.
grant select, insert, update, delete on public.discover_challenges to service_role, authenticated;

-- ============================================================================
-- Row Level Security — every table is locked to its owning user
-- ============================================================================
alter table public.profiles   enable row level security;
alter table public.daily_logs enable row level security;
alter table public.saved_meals enable row level security;
alter table public.water_logs enable row level security;
alter table public.weight_logs enable row level security;
alter table public.body_measurements enable row level security;
alter table public.workout_logs enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.workout_sets enable row level security;
alter table public.workout_routines enable row level security;
alter table public.weekly_plan_days enable row level security;
alter table public.cardio_sessions enable row level security;
alter table public.ai_feature_usage enable row level security;
alter table public.ai_feature_usage_monthly enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.pet_state enable row level security;
alter table public.discover_challenges enable row level security;
alter table public.daily_calorie_summary enable row level security;

-- create policy has no "if not exists" option in Postgres (unlike the tables/
-- indexes above), so each one is dropped first — this is what makes the whole
-- script safe to paste and re-run anytime, not just on a fresh project.
drop policy if exists "profiles_owner" on public.profiles;
create policy "profiles_owner" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "daily_logs_owner" on public.daily_logs;
create policy "daily_logs_owner" on public.daily_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "saved_meals_owner" on public.saved_meals;
create policy "saved_meals_owner" on public.saved_meals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "water_logs_owner" on public.water_logs;
create policy "water_logs_owner" on public.water_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "weight_logs_owner" on public.weight_logs;
create policy "weight_logs_owner" on public.weight_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "body_measurements_owner" on public.body_measurements;
create policy "body_measurements_owner" on public.body_measurements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "workout_logs_owner" on public.workout_logs;
create policy "workout_logs_owner" on public.workout_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "workout_sessions_owner" on public.workout_sessions;
create policy "workout_sessions_owner" on public.workout_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "workout_sets_owner" on public.workout_sets;
create policy "workout_sets_owner" on public.workout_sets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "workout_routines_owner" on public.workout_routines;
create policy "workout_routines_owner" on public.workout_routines
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "weekly_plan_days_owner" on public.weekly_plan_days;
create policy "weekly_plan_days_owner" on public.weekly_plan_days
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "cardio_sessions_owner" on public.cardio_sessions;
create policy "cardio_sessions_owner" on public.cardio_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Read-only for direct frontend access, unlike the "_owner" policies above:
-- these counters are a server-enforced quota, so a user should be able to
-- see their own usage (if this table were ever queried client-side) but
-- never write to it directly — every write goes through
-- increment_ai_feature_usage(), which runs as SECURITY DEFINER regardless
-- of this policy.
drop policy if exists "ai_feature_usage_owner_read" on public.ai_feature_usage;
create policy "ai_feature_usage_owner_read" on public.ai_feature_usage
  for select using (auth.uid() = user_id);

drop policy if exists "ai_feature_usage_monthly_owner_read" on public.ai_feature_usage_monthly;
create policy "ai_feature_usage_monthly_owner_read" on public.ai_feature_usage_monthly
  for select using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_owner" on public.push_subscriptions;
create policy "push_subscriptions_owner" on public.push_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "notification_preferences_owner" on public.notification_preferences;
create policy "notification_preferences_owner" on public.notification_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "pet_state_owner" on public.pet_state;
create policy "pet_state_owner" on public.pet_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "discover_challenges_owner" on public.discover_challenges;
create policy "discover_challenges_owner" on public.discover_challenges
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Maintained only by the SECURITY DEFINER trigger above (which bypasses RLS
-- by definition), and read server-side through the service-role client — so
-- this policy is pure defense-in-depth for a hypothetical direct
-- frontend→Supabase read, exactly like every "_owner" policy here.
drop policy if exists "daily_calorie_summary_owner" on public.daily_calorie_summary;
create policy "daily_calorie_summary_owner" on public.daily_calorie_summary
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Note: the FastAPI backend uses the Supabase service-role key, which bypasses
-- RLS by design — the backend itself enforces ownership (see backend/auth.py).
-- RLS above is defense-in-depth in case the frontend ever queries Supabase directly.

-- ============================================================================
-- Auto-create a profile row whenever a new auth user signs up
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  -- Every user gets a preferences row up front (all-defaults, push_enabled
  -- false) so GET /notifications/preferences and the scheduler's own query
  -- never need a "row doesn't exist yet" branch — same reasoning as
  -- profiles itself being auto-created here rather than lazily on first use.
  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

-- Trigger firing doesn't require EXECUTE privilege on the function for the
-- inserting role (the trigger manager invokes it directly, not via an
-- explicit SQL call), so revoking PUBLIC's default execute grant here is
-- free hardening, not a functional change: it just stops this
-- SECURITY DEFINER function from ALSO being callable directly (e.g. via
-- `supabase.rpc("handle_new_user")`) by any authenticated or even
-- unauthenticated client — see try_consume_ai_feature_usage's comment above
-- for why PostgreSQL's default-grant-to-PUBLIC-on-create behavior matters
-- for every SECURITY DEFINER function in this file, not just the quota ones.
revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================================
-- Data retention — keep only the last 7 days of logs (rolling window: a row
-- is purged 7 days after it was written, not on a calendar-week boundary —
-- must match backend/config.py's retention_days). weight_logs is
-- intentionally NOT included here — see its table comment above.
-- ============================================================================
-- Also revoked from PUBLIC (see handle_new_user's comment just above) — this
-- one otherwise WOULD be directly callable by anyone, authenticated or not,
-- since it takes no parameters and doesn't error outside a trigger context
-- the way handle_new_user does. Each individual delete stays correctly
-- bounded to already-expired rows even if triggered early, so this was never
-- a data-integrity risk, but leaving a bulk-delete RPC world-callable is
-- still an unnecessary DB-load/DoS surface for zero benefit — it's only ever
-- meant to run from pg_cron or cleanup_service.py's APScheduler job, both of
-- which use the service-role/superuser connection, not a client role. (The
-- revoke below comes AFTER create, not before — see
-- increment_ai_feature_usage's comment on why order matters for a
-- from-scratch run of this script.)
create or replace function public.cleanup_old_logs()
returns void as $$
begin
  delete from public.daily_logs where logged_at < now() - interval '7 days';
  delete from public.water_logs where logged_at < now() - interval '7 days';
  -- ai_feature_usage rows are only ever read for "today" (see
  -- ai_usage_service.py) — a couple of days of slack (not just "today") so
  -- a run of this job that lands right at a UTC-day boundary never races
  -- a still-in-use row.
  delete from public.ai_feature_usage where usage_date < (now() at time zone 'utc')::date - interval '2 days';
  -- ai_feature_usage_monthly rows are only ever read for "this calendar
  -- month" — keeping the current AND previous month (not just current)
  -- means this can never race a row still being read right at a
  -- month-boundary job run, same reasoning as the 2-day slack above.
  delete from public.ai_feature_usage_monthly
    where usage_month < date_trunc('month', now() at time zone 'utc')::date - interval '1 month';
  -- Push subscriptions the push service has silently stopped accepting
  -- without ever returning a 404/410 (some just blackhole a dead endpoint).
  -- last_seen_at is refreshed on every successful send AND every app-open
  -- resubscribe, so a 90-day-cold row is a device that's really gone —
  -- pruning it stops a stale endpoint ever getting a duplicate send
  -- alongside the same device's current row. Mirrors the identical prune in
  -- backend/services/cleanup_service.py::delete_old_logs (keep the two in
  -- sync by hand — nothing ties them together).
  delete from public.push_subscriptions where last_seen_at < now() - interval '90 days';
  -- daily_calorie_summary is a LONGITUDINAL aggregate (Damage Control
  -- sparkline + Phase 2 recap baseline), so it's kept far longer than the
  -- 7-day raw-log window above — 90 days covers an 8-week baseline with
  -- margin. Must match backend/config.py's summary_retention_days and the
  -- identical prune in cleanup_service.py::delete_old_logs (kept in sync by
  -- hand — nothing ties the two together).
  delete from public.daily_calorie_summary where date < (now() at time zone 'utc')::date - interval '90 days';
end;
$$ language plpgsql security definer;

revoke all on function public.cleanup_old_logs() from public;
grant execute on function public.cleanup_old_logs() to service_role;

-- Requires the pg_cron extension: Supabase Dashboard → Database → Extensions → enable "pg_cron"
-- Then run this once (it schedules the cleanup to run daily at 03:00 UTC):
--
-- select cron.schedule(
--   'cleanup-old-logs-daily',
--   '0 3 * * *',
--   $$select public.cleanup_old_logs();$$
-- );
--
-- If you'd rather not enable pg_cron, the FastAPI backend also runs this same
-- cleanup itself on a daily APScheduler job (see backend/services/cleanup_service.py) —
-- you only need one of the two, not both.

-- ----------------------------------------------------------------------------
-- ai_token_usage — daily Gemini token totals per feature/stage/model (no user
-- data), written in batches by services/ai_cost_service.py.
-- ----------------------------------------------------------------------------
create table if not exists public.ai_token_usage (
  usage_date       date    not null,
  feature          text    not null,  -- scan, scan_describe, log_correction, coach_chat, …
  stage            text    not null,  -- extraction, macro_recall, micro_backfill, chat, …
  model            text    not null,
  calls            integer not null default 0 check (calls >= 0),
  prompt_tokens    bigint  not null default 0 check (prompt_tokens >= 0),
  cached_tokens    bigint  not null default 0 check (cached_tokens >= 0),  -- subset of prompt_tokens
  thinking_tokens  bigint  not null default 0 check (thinking_tokens >= 0),  -- billed as output
  answer_tokens    bigint  not null default 0 check (answer_tokens >= 0),
  truncated        integer not null default 0 check (truncated >= 0),  -- MAX_TOKENS: billed, unusable
  updated_at       timestamptz not null default now(),
  primary key (usage_date, feature, stage, model)
);

comment on table public.ai_token_usage is
  'Daily Gemini token totals per feature/stage/model, written by the backend '
  '(services/ai_cost_service.py). No user data. See view ai_token_usage_cost.';

alter table public.ai_token_usage enable row level security;
-- No policies on purpose: only the service role (which bypasses RLS) reads or
-- writes this table.
revoke all on public.ai_token_usage from anon, authenticated;
grant select, insert, update on public.ai_token_usage to service_role;

-- Batch ids already applied, so a resent batch is ignored. The backend resends
-- a batch whenever it could not confirm the previous attempt — including when
-- the database committed it and only the response was lost — so without this
-- an ambiguous failure would count the same calls twice. Kept 30 days.
create table if not exists public.ai_token_usage_batches (
  batch_id   uuid primary key,
  applied_at timestamptz not null default now()
);
alter table public.ai_token_usage_batches enable row level security;
revoke all on public.ai_token_usage_batches from anon, authenticated;
grant select, insert, delete on public.ai_token_usage_batches to service_role;

-- Adds a batch of deltas atomically, at most once per batch id.
-- The old one-argument version (never released) is dropped if present.
drop function if exists public.add_ai_token_usage(jsonb);
create or replace function public.add_ai_token_usage(p_batch_id uuid, p_rows jsonb)
returns boolean as $$
begin
  insert into public.ai_token_usage_batches (batch_id) values (p_batch_id)
    on conflict (batch_id) do nothing;
  if not found then
    return false;  -- already applied: this is a resend
  end if;

  delete from public.ai_token_usage_batches where applied_at < now() - interval '30 days';

  insert into public.ai_token_usage as t (
    usage_date, feature, stage, model,
    calls, prompt_tokens, cached_tokens, thinking_tokens, answer_tokens, truncated
  )
  select
    (r->>'usage_date')::date,
    r->>'feature',
    r->>'stage',
    r->>'model',
    coalesce((r->>'calls')::integer, 0),
    coalesce((r->>'prompt_tokens')::bigint, 0),
    coalesce((r->>'cached_tokens')::bigint, 0),
    coalesce((r->>'thinking_tokens')::bigint, 0),
    coalesce((r->>'answer_tokens')::bigint, 0),
    coalesce((r->>'truncated')::integer, 0)
  from jsonb_array_elements(p_rows) as r
  on conflict (usage_date, feature, stage, model) do update set
    calls           = t.calls           + excluded.calls,
    prompt_tokens   = t.prompt_tokens   + excluded.prompt_tokens,
    cached_tokens   = t.cached_tokens   + excluded.cached_tokens,
    thinking_tokens = t.thinking_tokens + excluded.thinking_tokens,
    answer_tokens   = t.answer_tokens   + excluded.answer_tokens,
    truncated       = t.truncated       + excluded.truncated,
    updated_at      = now();
  return true;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.add_ai_token_usage(uuid, jsonb) from public;
revoke all on function public.add_ai_token_usage(uuid, jsonb) from anon, authenticated;
grant execute on function public.add_ai_token_usage(uuid, jsonb) to service_role;

-- Estimated dollars, so "what did yesterday cost" is one select.
-- PRICES ARE ASSUMPTIONS — gemini-3.8-flash per 1M tokens, from third-party
-- summaries of Google's pricing on 2026-11-15: $0.75 input / $3.75 output /
-- $0.075 cached input through 2026-12-31, then $1.50 / $7.50 / $0.15.
-- Check ai.google.dev/pricing and your Google billing page, and edit here if
-- they differ. Thinking tokens bill as output.
-- security_invoker: the view runs with the CALLER's rights, not its owner's,
-- so it can never be a way around the table's RLS (Supabase's linter flags
-- owner-rights views for exactly that reason). Only service_role reads it.
create or replace view public.ai_token_usage_cost
with (security_invoker = true) as
select
  u.*,
  round((
      (u.prompt_tokens - u.cached_tokens) * p.input_per_m
    + u.cached_tokens * p.cached_per_m
    + (u.thinking_tokens + u.answer_tokens) * p.output_per_m
  ) / 1e6, 4) as est_cost_usd,
  case when u.calls > 0 then round((
      (u.prompt_tokens - u.cached_tokens) * p.input_per_m
    + u.cached_tokens * p.cached_per_m
    + (u.thinking_tokens + u.answer_tokens) * p.output_per_m
  ) / 1e6 / u.calls, 5) end as est_cost_per_call_usd
from public.ai_token_usage u
cross join lateral (
  select
    case when u.usage_date <= date '2026-12-31' then 0.75  else 1.50  end as input_per_m,
    case when u.usage_date <= date '2026-12-31' then 0.075 else 0.15  end as cached_per_m,
    case when u.usage_date <= date '2026-12-31' then 3.75  else 7.50  end as output_per_m
) p;

revoke all on public.ai_token_usage_cost from anon, authenticated;
grant select on public.ai_token_usage_cost to service_role;
