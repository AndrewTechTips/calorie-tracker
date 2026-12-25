"""The "+250 ml" on the water reminder: one glass, once, for one person."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

import main
from rate_limit import limiter
from routers import water
from services import water_link
from tests.fake_postgrest import FakePostgrest

USER = "11111111-1111-1111-1111-111111111111"
NOW = datetime.now(timezone.utc)
TODAY = NOW.date().isoformat()


@pytest.fixture(autouse=True)
def key(monkeypatch):
    settings = SimpleNamespace(vapid_private_key="a key")
    monkeypatch.setattr(water_link, "get_settings", lambda: settings)
    return settings


@pytest.fixture
def db(monkeypatch):
    db = FakePostgrest({"profiles": [{"id": USER, "timezone": "UTC", "daily_water_ml": 2500, "day_ended_date": None}], "water_logs": []})
    monkeypatch.setattr(water, "get_supabase", lambda: db)
    limiter.reset()
    yield db
    limiter.reset()


def _tap(token):
    return TestClient(main.app).post("/water/quick", json={"token": token})


def test_a_link_says_who_and_how_much():
    glass = water_link.read(water_link.make(USER))
    assert (glass.user_id, glass.amount_ml) == (USER, 250)
    assert water_link.read(water_link.make(USER)).entry_id != glass.entry_id


def test_only_a_link_made_here_is_read(key):
    token = water_link.make(USER)
    body, signature = token.split(".")
    other = water_link.make("22222222-2222-2222-2222-222222222222").split(".")[0]
    for wrong in ["", ".", "x", body, f"{body}.", f"{other}.{signature}", f"{body}.{signature[:-1]}", f"{body}.ă", f"{token}x"]:
        assert water_link.read(wrong) is None, wrong
    key.vapid_private_key = "another key"
    assert water_link.read(token) is None


def test_no_key_no_links(key):
    """An empty key would sign with something anyone can work out."""
    key.vapid_private_key = ""
    assert water_link.read(water_link.make(USER)) is None


def test_a_link_lasts_twelve_hours():
    token = water_link.make(USER, now=NOW)
    assert water_link.read(token, NOW + timedelta(hours=11, minutes=59))
    assert water_link.read(token, NOW + timedelta(hours=12, minutes=1)) is None


def test_a_tap_adds_a_glass_to_today(db):
    db.tables["water_logs"].append({"id": "x", "user_id": USER, "amount_ml": 500, "log_date": TODAY})
    db.tables["water_logs"].append({"id": "y", "user_id": "someone else", "amount_ml": 900, "log_date": TODAY})
    answer = _tap(water_link.make(USER))
    assert (answer.status_code, answer.json()) == (200, {"total_ml": 750, "target_ml": 2500})
    assert db.tables["water_logs"][-1].items() >= {"user_id": USER, "amount_ml": 250, "log_date": TODAY}.items()


def test_a_second_tap_adds_nothing(db):
    token = water_link.make(USER)
    assert _tap(token).json() == _tap(token).json() == {"total_ml": 250, "target_ml": 2500}
    assert len(db.tables["water_logs"]) == 1


@pytest.mark.parametrize("code, status", [("23505", 200), ("23503", 403)])
def test_the_database_has_the_last_word(db, monkeypatch, code, status):
    """Two taps at the same moment; an account deleted since."""
    real = db.table

    def table(name):
        query = real(name)

        def insert(_row):
            raise APIError({"code": code, "message": "", "hint": "", "details": ""})

        query.insert = insert
        return query

    monkeypatch.setattr(db, "table", table)
    assert _tap(water_link.make(USER)).status_code == status


def test_a_made_up_link_is_refused_before_anything_is_read(db):
    assert _tap("made.up").status_code == 403
    assert not db.reads


def test_the_same_limits_as_in_the_app(db):
    db.tables["water_logs"].append({"id": "x", "user_id": USER, "amount_ml": 9900, "log_date": TODAY})
    assert _tap(water_link.make(USER)).json()["code"] == "water_limit"
    db.tables["water_logs"].clear()
    db.tables["profiles"][0]["day_ended_date"] = TODAY
    assert _tap(water_link.make(USER)).json()["code"] == "day_ended"
    assert db.tables["water_logs"] == []


def test_it_cannot_be_hammered(db):
    assert [_tap("made.up").status_code for _ in range(5)][-1] == 429
