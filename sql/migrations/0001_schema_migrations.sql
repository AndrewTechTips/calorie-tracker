-- 0001 — the record of what this database has had applied, and a way to look.
begin;

create table if not exists public.schema_migrations (
  version    integer primary key check (version > 0),
  name       text not null,
  applied_at timestamptz not null default now()
);
alter table public.schema_migrations enable row level security;  -- and no policy: nobody but the server
revoke all on public.schema_migrations from anon, authenticated;
grant select on public.schema_migrations to service_role;

-- Everything in `public` that the REST API does not show: rules, indexes,
-- policies, triggers and what each function is and who may call it. Reads the
-- catalog only, never a row of anyone's data. backend/scripts/check_schema.py
-- compares it with sql/expected_schema.json.
create or replace function public.schema_report() returns jsonb
language sql stable set search_path = '' as $$
  with ours as (
    select c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions
      from pg_catalog.pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
       and not exists (select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.deptype = 'e')
  )
  select jsonb_build_object(
    'migrations', (select jsonb_object_agg(m.version::text, m.name) from public.schema_migrations m),
    'relations', (select jsonb_object_agg(o.relname, jsonb_build_object(
        'kind', o.relkind, 'rls', o.relrowsecurity, 'options', o.reloptions)) from ours o),
    'columns', (select jsonb_object_agg(o.relname || '.' || a.attname,
        concat_ws(' ', pg_catalog.format_type(a.atttypid, a.atttypmod),
          case when a.attnotnull then 'not null' end,
          case when a.attidentity <> '' then 'identity' end,
          case when a.attgenerated <> '' then 'generated' end,
          'default ' || pg_catalog.pg_get_expr(d.adbin, d.adrelid)))
      from ours o join pg_catalog.pg_attribute a on a.attrelid = o.oid and a.attnum > 0 and not a.attisdropped
      left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum),
    -- 'n' (not null) became a constraint of its own in Postgres 18; it is under columns.
    'constraints', (select jsonb_object_agg(o.relname || '.' || k.conname, pg_catalog.pg_get_constraintdef(k.oid))
      from ours o join pg_catalog.pg_constraint k on k.conrelid = o.oid and k.contype <> 'n'),
    'indexes', (select jsonb_object_agg(i.indexrelid::regclass::text, pg_catalog.pg_get_indexdef(i.indexrelid))
      from ours o join pg_catalog.pg_index i on i.indrelid = o.oid),
    'policies', (select jsonb_object_agg(o.relname || '.' || p.polname, concat_ws(' | ', p.polcmd::text,
        (select string_agg(case when r = 0 then 'public' else pg_catalog.pg_get_userbyid(r) end, ',') from unnest(p.polroles) r),
        pg_catalog.pg_get_expr(p.polqual, p.polrelid), pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)))
      from ours o join pg_catalog.pg_policy p on p.polrelid = o.oid),
    'triggers', (select jsonb_object_agg(t.tgname, pg_catalog.pg_get_triggerdef(t.oid))
      from pg_catalog.pg_trigger t join pg_catalog.pg_proc f on f.oid = t.tgfoid
     where not t.tgisinternal and f.pronamespace = 'public'::regnamespace),
    'functions', (select jsonb_object_agg(f.oid::regprocedure::text, jsonb_build_object(
        'body', md5(regexp_replace(regexp_replace(f.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')),
        'definer', f.prosecdef, 'config', f.proconfig,
        'callers', (select jsonb_agg(r.rolname order by r.rolname) from pg_catalog.pg_roles r
          where r.rolname in ('anon', 'authenticated', 'service_role')
            and pg_catalog.has_function_privilege(r.oid, f.oid, 'execute'))))
      from pg_catalog.pg_proc f
     where f.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_catalog.pg_depend d where d.objid = f.oid and d.deptype = 'e'))
  )
$$;
revoke all on function public.schema_report() from public, anon, authenticated;
grant execute on function public.schema_report() to service_role;

insert into public.schema_migrations (version, name) values (1, 'schema_migrations') on conflict do nothing;
-- Production had 0002 before there was a record to put it in.
insert into public.schema_migrations (version, name)
  select 2, 'nutrition_corpus' where to_regclass('public.nutrition_corpus') is not null
  on conflict do nothing;

commit;
notify pgrst, 'reload schema';
