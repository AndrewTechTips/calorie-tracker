"""GET /bootstrap (UPGRADE_PLAN.md 2.5): the seven boot reads in one request.

Two halves. Against a filtering in-memory database, every slice must be
byte-for-byte what its own route returns, and must only ever contain this
user's rows. With the handlers stubbed, one slice failing — by raising, or by
returning something its model rejects — must cost only that slice.
"""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
import routers.bootstrap as bootstrap_router
from routers import day, logs, meals, pet, routines, targets, water
from auth import get_current_user
from tests.fake_postgrest import FakePostgrest

SLICES = ["targets", "logs", "water", "saved_meals", "day", "pet", "weekly_plan"]
ROUTE_FOR = {
    "targets": "/targets",
    "logs": "/logs",
    "water": "/water/today",
    "saved_meals": "/meals",
    "day": "/day",
    "pet": "/pet/state",
    "weekly_plan": "/routines/weekly-plan",
}


class _User:
    id = "user-1"
    email = "user1@example.test"
    created_at = "2026-01-01T00:00:00+00:00"


@pytest.fixture
def client():
    main.app.dependency_overrides[get_current_user] = lambda: _User()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(get_current_user, None)


def _now(minutes_ago=0):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()


def _today():
    return datetime.now(timezone.utc).date().isoformat()


def _profile(user_id):
    return {
        "id": user_id,
        "email": f"{user_id}@example.test",
        "daily_calories": 2200,
        "daily_protein": 150,
        "daily_carbs": 220,
        "daily_fats": 70,
        "daily_water_ml": 2500,
        "timezone": "UTC",
    }


def _log(i, user_id):
    return {
        "id": f"{user_id}-log-{i}",
        "user_id": user_id,
        "food_name": f"food {i}",
        "source": "manual",
        "weight_g": 100,
        "calories": 200 + i,
        "protein": 10,
        "carbs": 20,
        "fats": 5,
        "log_date": _today(),
        "logged_at": _now(minutes_ago=i),
    }


def _db():
    tables = {"profiles": [], "daily_logs": [], "water_logs": [], "saved_meals": [], "pet_state": [],
              "daily_calorie_summary": [], "weekly_plan_days": [], "workout_routines": []}
    for user_id in ("user-1", "someone-else"):
        tables["profiles"].append(_profile(user_id))
        tables["daily_logs"] += [_log(i, user_id) for i in range(3)]
        tables["water_logs"].append(
            {"id": f"{user_id}-w", "user_id": user_id, "amount_ml": 250, "log_date": _today(), "logged_at": _now()}
        )
        tables["saved_meals"].append({
            "id": f"{user_id}-meal", "user_id": user_id, "name": "Oats", "calories": 300, "protein": 10,
            "carbs": 50, "fats": 6, "weight_g": 80, "created_at": _now(),
        })
        tables["pet_state"].append({"user_id": user_id, "hearts": 3, "last_evaluated_date": None})
        tables["daily_calorie_summary"].append({"user_id": user_id, "date": _today(), "calories": 1900, "target": 2000})
        tables["workout_routines"].append({
            "id": f"{user_id}-r", "user_id": user_id, "name": "Push", "exercises": [],
            "created_at": _now(), "updated_at": _now(),
        })
        tables["weekly_plan_days"].append({"user_id": user_id, "weekday": 0, "routine_id": f"{user_id}-r"})
    return FakePostgrest(tables)


@pytest.fixture
def db(monkeypatch):
    database = _db()
    for module in (day, logs, meals, pet, routines, targets, water):
        monkeypatch.setattr(module, "get_supabase", lambda: database)
    return database


def test_each_slice_is_exactly_what_its_own_route_returns(client, db):
    response = client.get("/bootstrap")
    assert response.status_code == 200
    body = response.json()
    assert body["failed"] == []
    for name in SLICES:
        own = client.get(ROUTE_FOR[name])
        assert own.status_code == 200, name
        assert body[name] == own.json(), name


def test_only_this_users_rows_are_served(client, db):
    body = client.get("/bootstrap").json()
    assert body["targets"]["id"] == "user-1"
    assert [log["id"] for log in body["logs"]] == ["user-1-log-0", "user-1-log-1", "user-1-log-2"]
    assert [entry["id"] for entry in body["water"]["entries"]] == ["user-1-w"]
    assert [meal["id"] for meal in body["saved_meals"]] == ["user-1-meal"]
    assert [day["routine_id"] for day in body["weekly_plan"]] == ["user-1-r"]
    assert body["targets"]["days_logged"] == 1
    assert body["targets"]["recent_days"] == [{"date": _today(), "calories": 1900, "target": 2000}]


def _stub_handlers(monkeypatch, overrides):
    good = {
        "get_targets": {**_profile("user-1"), "days_logged": 0},
        "list_logs": [],
        "get_today_water": {"total_ml": 0, "target_ml": 2500, "entries": []},
        "list_saved_meals": [],
        "get_day_state": {"date": _today(), "ended": False},
        "get_pet_state": {"hearts": 4, "mood": "happy", "max_hearts": 4},
        "get_weekly_plan": [],
    }
    good.update(overrides)
    for name, value in good.items():
        async def handler(*_args, _value=value, **_kwargs):
            if isinstance(_value, BaseException):
                raise _value
            return _value

        monkeypatch.setattr(bootstrap_router, name, handler)


def test_a_failing_slice_costs_only_that_slice(client, monkeypatch):
    _stub_handlers(monkeypatch, {
        "get_today_water": RuntimeError("supabase blinked"),
        # A project that has not run the routines migration.
        "get_weekly_plan": HTTPException(status_code=503, detail="not migrated"),
    })
    response = client.get("/bootstrap")
    assert response.status_code == 200
    body = response.json()
    assert sorted(body["failed"]) == ["water", "weekly_plan"]
    assert body["water"] is None and body["weekly_plan"] is None
    assert body["targets"]["id"] == "user-1"
    assert body["pet"]["hearts"] == 4


def test_a_slice_its_model_rejects_is_a_failed_slice_not_a_500(client, monkeypatch):
    _stub_handlers(monkeypatch, {"get_pet_state": {"hearts": "lots"}})
    response = client.get("/bootstrap")
    assert response.status_code == 200
    body = response.json()
    assert body["failed"] == ["pet"]
    assert body["pet"] is None
    assert body["day"]["ended"] is False


def test_every_slice_failing_is_still_an_answer(client, monkeypatch):
    _stub_handlers(monkeypatch, {name: RuntimeError("down") for name in (
        "get_targets", "list_logs", "get_today_water", "list_saved_meals", "get_day_state", "get_pet_state", "get_weekly_plan",
    )})
    body = client.get("/bootstrap").json()
    assert sorted(body["failed"]) == sorted(SLICES)
    assert all(body[name] is None for name in SLICES)


def test_requires_a_signed_in_user():
    response = TestClient(main.app).get("/bootstrap")
    assert response.status_code in (401, 403)
