#!/usr/bin/env python3
"""Builds the database from nothing in a throwaway Postgres and checks it.

    python3 sql/rehearse.py           schema.sql + every migration, twice
    python3 sql/rehearse.py --write   ... and save the result as expected_schema.json

Needs Docker and nothing else. Never connects to the real database: the
container has no network at all.
"""
import json
import subprocess
import sys
import time
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXPECTED = HERE / "expected_schema.json"
IMAGE = "pgvector/pgvector:pg17"
NAME = f"ironlog-rehearsal-{uuid.uuid4().hex[:8]}"

# What Supabase provides before our first line runs. The default privileges are
# the generous ones of an older project, so that what we close is closed there.
SUPABASE = """
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions;
create extension "uuid-ossp" schema extensions;
alter database postgres set search_path = "$user", public, extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
"""

ANA, DAN = "00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000d"
AS_ANA = f"set role authenticated; set request.jwt.claim.sub = '{ANA}';"

# (what must hold, SQL, the answer; None = it must be refused)
BEHAVIOUR = [
    ("signing up creates the profile and the preferences",
     f"insert into auth.users (id, email) values ('{ANA}', 'a@example.com'), ('{DAN}', 'd@example.com');"
     "select (select count(*) from profiles) || ' ' || (select count(*) from notification_preferences)", "2 2"),
    ("a logged food reaches the day's total",
     f"{AS_ANA} insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date)"
     f" values ('{ANA}', 'x', 100, 250, 'manual', current_date); select calories from daily_calorie_summary", "250"),
    ("deleting it takes it back out",
     f"{AS_ANA} delete from daily_logs; select coalesce(sum(calories), 0) from daily_calorie_summary", "0"),
    ("the server's writes reach it too",
     f"set role service_role; insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date)"
     f" values ('{DAN}', 'x', 100, 90, 'manual', current_date);"
     f" select calories from daily_calorie_summary where user_id = '{DAN}'", "90"),
    ("nobody writes in another account",
     f"{AS_ANA} insert into water_logs (user_id, amount_ml) values ('{DAN}', 100)", None),
    ("nobody reads another account",
     f"insert into water_logs (user_id, amount_ml) values ('{DAN}', 100); {AS_ANA} select count(*) from water_logs", "0"),
    ("nor its saved foods through the search",
     f"{AS_ANA} select count(*) from match_nutrition_corpus(null, 'x', 5, '{DAN}')", None),
    ("the server's search still answers",
     "set role service_role; select count(*) from match_nutrition_corpus(null, 'x', 5, null)", "0"),
    ("the nightly cleanup keeps the day's total, whole",
     "set role service_role; insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date, logged_at)"
     f" select '{DAN}', 'x', 100, kcal, 'manual', current_date - 8, now() - age from (values (300, interval '8 days'),"
     " (400, interval '7 days 1 minute'), (500, interval '6 days 23 hours')) v(kcal, age);"
     " delete from daily_logs where logged_at < now() - interval '7 days';"
     f" select (select count(*) from daily_logs where user_id = '{DAN}' and log_date < current_date) || ' ' || calories"
     f" from daily_calorie_summary where user_id = '{DAN}' and date = current_date - 8", "1 1200"),
    ("and the database's own cleanup does too",
     "set role service_role; insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date, logged_at)"
     f" values ('{DAN}', 'x', 100, 700, 'manual', current_date - 9, now() - interval '9 days'); select cleanup_old_logs();"
     f" select calories from daily_calorie_summary where user_id = '{DAN}' and date = current_date - 9", "700"),
    ("a day eaten to its trimmed target is held to that one",
     f"set role service_role; update profiles set daily_calories = 2200, temp_calorie_override = 1900,"
     f" temp_override_date = current_date - 1 where id = '{DAN}';"
     " insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date)"
     f" select '{DAN}', 'x', 100, kcal, 'manual', day from (values (1880, current_date - 1), (1880, current_date - 2)) v(kcal, day);"
     f" select string_agg(target::text, ' ' order by date) from daily_calorie_summary where user_id = '{DAN}' and date in (current_date - 1, current_date - 2)", "2200 1900"),
    ("and one eaten to the usual target to the usual",
     f"set role service_role; insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date)"
     f" values ('{DAN}', 'x', 100, 300, 'manual', current_date - 1);"
     f" select target from daily_calorie_summary where user_id = '{DAN}' and date = current_date - 1", "2200"),
    ("while an entry deleted by hand still leaves its day",
     f"set role service_role; delete from daily_logs where user_id = '{DAN}' and log_date = current_date;"
     f" select count(*) from daily_calorie_summary where user_id = '{DAN}' and date = current_date", "0"),
    ("the server still cleans up", "set role service_role; select cleanup_old_logs() is null", "f|t"),
    ("nobody reads what people wrote to us, not even their own",
     f"insert into feedback (user_id, kind, message) values ('{ANA}', 'idea', 'x'); {AS_ANA} select count(*) from feedback", None),
    ("the record is the server's alone", "set role anon; select count(*) from schema_migrations", None),
    ("deleting the account deletes its data",
     f"delete from auth.users where id = '{DAN}'; select (select count(*) from profiles where id = '{DAN}') +"
     f" (select count(*) from water_logs where user_id = '{DAN}')", "0"),
]


def psql(sql: str, check: bool = True) -> str | None:
    done = subprocess.run(
        ["docker", "exec", "-i", NAME, "psql", "-h", "127.0.0.1", "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"],
        input=sql, capture_output=True, text=True,
    )
    if done.returncode == 0:
        return done.stdout.strip()
    if check:
        sys.exit("✗ " + "\n  ".join(line for line in done.stderr.splitlines() if "NOTICE" not in line)[:1500])
    return None


def report() -> dict:
    return json.loads(psql("select schema_report()"))


def main() -> int:
    files = [HERE / "schema.sql", *sorted((HERE / "migrations").glob("*.sql"))]
    subprocess.run(
        ["docker", "run", "-d", "--rm", "--name", NAME, "--network", "none", "--memory", "512m",
         "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE], check=True, stdout=subprocess.DEVNULL)
    try:
        for _ in range(60):
            if psql("select 1", check=False):
                break
            time.sleep(0.5)
        psql(SUPABASE)
        for file in files:
            psql(file.read_text())
            print(f"✓ {file.name}")
        built = report()
        for file in files:
            psql(file.read_text())
        problems = []
        if report() != built:
            problems.append("running every file a second time changed the database")
        open_functions = [f for f, v in built["functions"].items() if set(v["callers"] or []) - {"service_role"}]
        if open_functions:
            problems.append(f"callable from outside: {open_functions}")
        no_rls = [t for t, v in built["relations"].items() if v["kind"] == "r" and not v["rls"]]
        if no_rls:
            problems.append(f"tables without row level security: {no_rls}")
        for what, sql, wanted in BEHAVIOUR:
            got = psql(sql, check=False)
            fine = got is None if wanted is None else got in wanted.split("|")
            if not fine:
                problems.append(f"{what}: got {got!r}, wanted {'a refusal' if wanted is None else wanted}")
        if "--write" in sys.argv:
            EXPECTED.write_text(json.dumps(built, indent=1, sort_keys=True, ensure_ascii=False) + "\n")
        elif json.loads(EXPECTED.read_text()) != built:
            problems.append("expected_schema.json is out of date: run python3 sql/rehearse.py --write")
    finally:
        subprocess.run(["docker", "stop", "-t", "0", NAME], stdout=subprocess.DEVNULL)
    for problem in problems:
        print("✗", problem)
    if not problems:
        print(f"✓ {len(files)} files, twice; {len(BEHAVIOUR)} rules hold")
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
