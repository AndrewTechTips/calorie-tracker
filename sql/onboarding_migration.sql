-- Iron Log — first-run onboarding (UPGRADE_PLAN.md Phase 2.6, 2026-12)
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to re-run. Safe to apply before or after the backend deploy:
--   * the backend reads the column if it is there and treats it as unset if
--     not (TargetsResponse.onboarding_completed_at defaults to null);
--   * POST /targets/onboarding-complete reports stored=false until it exists,
--     and the frontend then remembers completion on the device instead.
-- Same SQL as sql/schema.sql's profiles.onboarding_completed_at.

begin;

-- When this account finished (or skipped) the first-run onboarding. Null means
-- it has not, and the next sign-in on ANY device shows it. Kept on the
-- server, not in localStorage, because "an existing account on a new device
-- goes straight to the dashboard" is a rule about the account.
alter table public.profiles add column if not exists onboarding_completed_at timestamptz;

-- Every account that exists when this runs is an existing user: they have
-- been using the app, and must never be walked through it as if they were new.
update public.profiles
   set onboarding_completed_at = coalesce(created_at, now())
 where onboarding_completed_at is null;

commit;
