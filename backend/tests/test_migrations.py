"""sql/migrations/ and what the code knows about it. That the files actually
build the database is sql/rehearse.py's job (it needs a Postgres)."""

import json
import logging
import re
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest
from postgrest.exceptions import APIError

from config import Settings
from scripts.check_schema import differences
from services import schema_version

SQL = Path(__file__).resolve().parents[2] / "sql"
FILES = sorted((SQL / "migrations").glob("*.sql"))
EXPECTED = json.loads((SQL / "expected_schema.json").read_text())


def test_they_are_numbered_without_gaps_and_the_code_knows_the_last():
    assert [int(f.name[:4]) for f in FILES] == list(range(1, len(FILES) + 1))
    assert schema_version.LATEST_MIGRATION == len(FILES)


@pytest.mark.parametrize("file", FILES, ids=lambda f: f.name)
def test_each_records_itself_under_its_own_name(file):
    number, name = re.fullmatch(r"(\d{4})_(\w+)\.sql", file.name).groups()
    assert f"insert into public.schema_migrations (version, name) values ({int(number)}, '{name}')" in file.read_text()
    assert EXPECTED["migrations"][str(int(number))] == name


def test_only_the_server_may_call_a_function():
    assert {name: f["callers"] for name, f in EXPECTED["functions"].items() if set(f["callers"] or []) - {"service_role"}} == {}


def warning(monkeypatch, caplog, answer):
    client = MagicMock()
    execute = client.table.return_value.select.return_value.execute
    if isinstance(answer, Exception):
        execute.side_effect = answer
    else:
        execute.return_value.data = [{"version": v} for v in answer]
    monkeypatch.setattr(schema_version, "get_supabase", lambda: client)
    monkeypatch.setattr(schema_version, "LATEST_MIGRATION", 3)
    return [(r.levelno, r.getMessage()) for r in caplog.records]


@pytest.mark.parametrize(
    ("answer", "level", "says"),
    [
        ([1, 2, 3], None, None),
        ([1, 2, 3, 4], None, None),  # the database may be ahead: that is the right order
        ([1, 3], logging.ERROR, "[2]"),
        (APIError({"code": "PGRST205", "message": "no such table"}), logging.ERROR, "[1, 2, 3]"),
        (httpx.ConnectTimeout("slow"), logging.WARNING, "Could not read"),
    ],
)
async def test_the_log_says_what_is_missing(monkeypatch, caplog, answer, level, says):
    warning(monkeypatch, caplog, answer)
    await schema_version.warn_if_behind()
    records = [(r.levelno, r.getMessage()) for r in caplog.records if r.name == schema_version.__name__]
    assert records == [] if level is None else (records[0][0] == level and says in records[0][1])


def test_the_comparison_sees_every_kind_of_difference():
    want = {"policies": {"a": "x", "b": "y"}, "columns": {"t.id": "uuid default extensions.uuid_generate_v4()"}}
    have = {"policies": {"b": "z", "c": "w"}, "columns": {"t.id": "uuid default uuid_generate_v4()"}}
    assert [line.split("\n")[0] for line in differences(want, have)] == [
        "policies: a is missing", "policies: b", "policies: c is not in sql/ — w",
    ]
    assert differences(EXPECTED, EXPECTED) == []


def test_the_database_and_the_server_agree_on_how_long_a_meal_is_kept():
    days = Settings.model_fields["retention_days"].default
    trigger = next(f for f in reversed(FILES) if "create or replace function public.sync_daily_calorie_summary()" in f.read_text())
    assert f"now() - interval '{days} days' + interval '5 minutes'" in trigger.read_text()
