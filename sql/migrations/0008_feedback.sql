-- 0008 — what people write to us from Settings.
--
-- Read in the dashboard: Table Editor > feedback, newest first. `user_id` is
-- whose account it came from; deleting the account deletes what it wrote. Only
-- the server writes here and nobody reads it through the app.
begin;

create table if not exists public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('problem', 'idea', 'other')),
  message    text not null check (char_length(message) between 1 and 2000),
  -- Where they were and with what, so a problem can be found.
  screen     text not null default '',
  build      text not null default '',
  browser    text not null default '',
  language   text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_feedback_user on public.feedback (user_id, created_at desc);

alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;
grant select, insert, update, delete on public.feedback to service_role;

insert into public.schema_migrations (version, name) values (8, 'feedback') on conflict do nothing;

commit;
