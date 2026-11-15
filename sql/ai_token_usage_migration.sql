-- Iron Log — AI token usage telemetry (UPGRADE_PLAN.md A1, 2026-11-15)
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to re-run. Safe to apply before or after the backend deploy: until it
-- exists, services/ai_cost_service.py keeps its counts in memory and logs one
-- warning; they are sent on the first flush after this is applied.
--
-- Nothing in here is per-user: one row per UTC day x feature x stage x model,
-- holding summed token counts as Gemini reports them in usage_metadata.
-- Readable only by the backend (service role); never exposed to the client.

begin;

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

commit;

-- Useful reads (SQL editor):
--   select usage_date, sum(calls) calls, sum(est_cost_usd) usd
--     from ai_token_usage_cost group by 1 order by 1 desc;
--   select feature, stage, sum(calls), round(avg(est_cost_per_call_usd), 5)
--     from ai_token_usage_cost where usage_date > current_date - 7 group by 1, 2;
