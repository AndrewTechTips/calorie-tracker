-- 0007 — what Ollie has to wear, and what he has on.
--
-- `owned` are the things his person has earned with badges, `worn` which one is
-- in each place: {"head": "crown", "body": null, "hand": "balloon"}. The names
-- are in backend/services/wardrobe.py; what is not one of them is ignored when
-- read, so there is no check here to change with every new thing.
begin;

alter table public.pet_state
  add column if not exists owned text[] not null default '{}',
  add column if not exists worn jsonb not null default '{}'::jsonb;

insert into public.schema_migrations (version, name) values (7, 'wardrobe') on conflict do nothing;

commit;
