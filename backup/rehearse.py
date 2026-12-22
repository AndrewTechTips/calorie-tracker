#!/usr/bin/env python3
"""Loses a database and gets it back, with throwaway containers.

    python3 backup/rehearse.py

Builds the database from sql/ with a little of everything in it, copies it with
backup.sh, builds an empty one and restores the copy with the README's own
commands. Needs Docker; never connects to anything real.
"""
import subprocess
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sql"))
import rehearse as database  # noqa: E402

TAG = f"ironlog-backup-test-{uuid.uuid4().hex[:8]}"
IMAGE = next(line.split()[1] for line in (ROOT / "docker-compose.yml").read_text().splitlines() if "image: postgres:" in line)
ANA, DAN = database.ANA, database.DAN

# Supabase's own table has a computed column and the sign-in methods beside it.
SUPABASE = database.SUPABASE + """
alter table auth.users add column encrypted_password text, add column email_confirmed_at timestamptz,
  add column confirmed_at timestamptz generated always as (email_confirmed_at) stored;
create table auth.identities (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade, provider text not null);
"""
FILL = f"""
insert into auth.users (id, email, encrypted_password, email_confirmed_at) values
  ('{ANA}', 'ana@example.com', '$2a$10$hash', now()), ('{DAN}', 'dan@example.com', null, now());
insert into auth.identities (user_id, provider) values ('{ANA}', 'email'), ('{DAN}', 'google');
update profiles set display_name = 'Ana țăîâș 🦉', daily_calories = 2345 where id = '{ANA}';
insert into saved_meals (user_id, name, weight_g, calories) values ('{ANA}', 'Sarmale', 300, 520);
insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date, saved_meal_id, ingredients)
  select '{ANA}', 'Sarmale', 300, 520, 'manual', current_date, id, '[{{"name": "x"}}]' from saved_meals;
insert into water_logs (user_id, amount_ml) values ('{DAN}', 250);
insert into custom_foods (user_id, display_name, normalized_name, calories_per_100g, protein_per_100g,
  carbs_per_100g, fats_per_100g) values ('{DAN}', 'Telemea', 'telemea', 260, 17, 2, 20);
insert into nutrition_corpus (source, source_id, food_name, search_text, calories_per_100g, protein_per_100g,
  carbs_per_100g, fats_per_100g) values ('usda', '1', 'x', 'x', 1, 1, 1, 1);
"""
CONTENT = """select string_agg(t || ' ' || md5(coalesce(x, '')), E'\\n' order by t) from (
  select table_schema || '.' || table_name t, (xpath('//x/text()', query_to_xml(format(
    'select string_agg(r::text, chr(10) order by r::text) x from %I.%I r', table_schema, table_name), false, true, '')))[1]::text x
  from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('public', 'auth')
    and table_name not in ('nutrition_corpus', 'schema_migrations')) s"""


def docker(*args: str, sql: str | None = None, check: bool = True) -> str:
    done = subprocess.run(["docker", *args], input=sql, capture_output=True, text=True)
    if check and done.returncode:
        raise SystemExit(f"✗ docker {' '.join(args)[:160]}\n{done.stderr[-1500:]}")
    return done.stdout.strip() if done.returncode == 0 else ""


def start(name: str) -> None:
    docker("run", "-d", "--rm", "--name", name, "--network", TAG, "--memory", "512m",
           "-e", "POSTGRES_HOST_AUTH_METHOD=trust", database.IMAGE)
    psql(name, "select 1", wait=True)
    psql(name, SUPABASE)
    for file in [ROOT / "sql/schema.sql", *sorted((ROOT / "sql/migrations").glob("*.sql"))]:
        psql(name, file.read_text())


def psql(name: str, sql: str, wait: bool = False) -> str:
    command = ("exec", "-i", name, "psql", "-h", "127.0.0.1", "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1")
    for _ in range(60 if wait else 0):
        if docker(*command, sql=sql, check=False):
            break
        time.sleep(0.5)
    return docker(*command, sql=sql)


def main() -> int:
    old, new, tool = f"{TAG}-old", f"{TAG}-new", f"{TAG}-tool"
    problems: list[str] = []

    def expect(what: str, fine: bool) -> None:
        print("✓" if fine else "✗", what)
        if not fine:
            problems.append(what)

    docker("network", "create", "--internal", TAG)
    try:
        start(old)
        psql(old, FILL)
        before = psql(old, CONTENT)
        docker("run", "-d", "--rm", "--name", tool, "--network", TAG, "--entrypoint", "sleep",
               "-e", f"BACKUP_DATABASE_URL=postgresql://postgres@{old}/postgres", "--tmpfs", "/backups",
               "-v", f"{ROOT}/backup/backup.sh:/backup.sh:ro", IMAGE, "600")
        run = ("exec", tool, "sh", "-c")
        ok = lambda command: docker(*run, f"{command} && echo yes", check=False).endswith("yes")  # noqa: E731

        expect("with no copy yet, it is not healthy", not ok("sh /backup.sh check"))
        docker(*run, "touch -d '2020-01-01' /backups/ironlog-20200101-020000.dump")
        expect("an old copy is not healthy either", not ok("sh /backup.sh check"))
        expect("a copy that fails says so", not ok(f"BACKUP_DATABASE_URL=postgresql://postgres@{old}/nothing sh /backup.sh once"))
        expect("and leaves the old ones alone", ok("ls /backups/ironlog-20200101-020000.dump"))
        expect("a copy is made", ok("sh /backup.sh once"))
        expect("it is healthy now", ok("sh /backup.sh check"))
        files = docker(*run, "ls -l /backups/").splitlines()[1:]
        expect("the old one is gone, and only the owner can read the new one",
               len(files) == 1 and files[0].startswith("-rw-------"))
        docker("exec", "-d", tool, "sh", "-c", "rm /backups/*; sh /backup.sh > /tmp/log 2>&1")
        time.sleep(4)
        expect("left to itself it makes one at once, and only one", docker(*run, "ls /backups | wc -l").strip() == "1")

        docker("stop", "-t", "0", old)
        start(new)
        restore = (ROOT / "backup/README.md").read_text().split("<!-- restore -->")[1].split("```bash\n")[1].split("```")[0]
        docker("exec", "-e", f"NEW_DATABASE_URL=postgresql://postgres@{new}/postgres", tool, "sh", "-ec",
               f"cd /backups; FILE=$(ls); {restore}")
        after = psql(new, CONTENT)
        changed = [a.split()[0] for a, b in zip(before.splitlines(), after.splitlines(), strict=True) if a != b]
        expect(f"every table came back the same {changed or ''}", not changed and len(before.splitlines()) > 20)
        expect("a new log still reaches the day's total", psql(
            new, f"insert into daily_logs (user_id, food_name, weight_g, calories, source, log_date) values "
            f"('{ANA}', 'x', 1, 80, 'manual', current_date); select calories from daily_calorie_summary where user_id = '{ANA}'") == "600")
    finally:
        for name in (old, new, tool):
            docker("stop", "-t", "0", name, check=False)
        docker("network", "rm", TAG, check=False)
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
