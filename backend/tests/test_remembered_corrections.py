"""What a log keeps as the person's own food: only figures they typed, each
under its own ingredient. An edit sends every figure back, so grams alone once
stored the model's estimate as theirs, and it outranked every better answer
after it."""
from datetime import date
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
import routers.logs as logs_router
from auth import get_current_user
from rate_limit import limiter
from services import custom_food_service, gemini_service
from tests.fake_postgrest import FakePostgrest


class _User:
    id = "user-1"
    email = "user1@example.test"
    created_at = "2026-01-01T00:00:00+00:00"


def _item(name, weight, kcal, protein, carbs, fats):
    return {"food_name": name, "weight_g": weight, "calories": kcal, "protein": protein, "carbs": carbs, "fats": fats}


CHIA = _item("Semințe de chia", 20, 110, 4, 9, 6)
YOGURT = _item("Iaurt", 200, 120, 8, 10, 5)


def _entry(*items, **more):
    total = {k: sum(i[k] for i in items) for k in ("weight_g", "calories", "protein", "carbs", "fats")}
    return {"food_name": "Iaurt cu chia", **total, "ingredients": list(items), **more}


@pytest.fixture
def db(monkeypatch):
    fake = FakePostgrest({
        "daily_logs": [{"id": "a", "user_id": "user-1", "source": "ai", "log_date": "2026-12-28",
                        "logged_at": "2026-12-28T10:00:00+00:00", **_entry(CHIA, YOGURT)}],
        "custom_foods": [],
    })
    monkeypatch.setattr(logs_router, "get_supabase", lambda: fake)
    monkeypatch.setattr(custom_food_service, "get_supabase", lambda: fake)
    monkeypatch.setattr(custom_food_service, "_attach_embedding", lambda row, key: None)
    return fake


@pytest.fixture
def client():
    main.app.dependency_overrides[get_current_user] = lambda: _User()
    limiter.reset()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(get_current_user, None)


def _kept(db):
    return {f["display_name"]: f["calories_per_100g"] for f in db.tables["custom_foods"]}


@pytest.mark.parametrize("corrected", [{}, {"corrected": None}, {"corrected": []}])
def test_new_grams_or_a_new_timing_teach_nothing(client, db, corrected):
    twice = _item("Semințe de chia", 40, 220, 8, 18, 12)
    answer = client.patch("/logs/a", json=_entry(twice, YOGURT, workout_tag="post_workout", **corrected))
    assert answer.status_code == 200
    assert answer.json()["custom_food_saved"] is False
    assert _kept(db) == {}
    assert db.tables["daily_logs"][0]["weight_g"] == 240


def test_a_typed_figure_is_kept_under_its_ingredient_not_the_plate(client, db):
    answer = client.patch("/logs/a", json=_entry(_item("Semințe de chia", 20, 97, 3.4, 8.4, 6.1), YOGURT, corrected=[0]))
    assert answer.json()["custom_food_saved"] is True
    assert _kept(db) == {"Semințe de chia": 485}


def test_figures_put_right_before_logging_are_kept_too(client, db, monkeypatch):
    sent = {}

    async def insert(_run, row):
        sent.update(row)
        return SimpleNamespace(data=[{**row, "id": "b", "logged_at": "2026-12-28T10:00:00+00:00"}])

    async def today(*_args):
        return None

    monkeypatch.setattr(logs_router, "write_tolerant", insert)
    monkeypatch.setattr(logs_router, "get_day_context", today)
    monkeypatch.setattr(logs_router, "day_to_log", lambda _day, _asked: date(2026, 12, 28))
    answer = client.post("/logs", json=_entry(CHIA, YOGURT, source="ai", corrected=[1]))
    assert answer.json()["custom_food_saved"] is True
    assert _kept(db) == {"Iaurt": 60}
    # For this request only: it is not a column.
    assert "corrected" not in sent


def test_calories_typed_alone_are_not_a_whole_label(client, db):
    answer = client.patch("/logs/a", json=_entry(_item("Mâncare", 100, 300, 0, 0, 0), corrected=[0]))
    assert answer.json()["custom_food_saved"] is False
    assert _kept(db) == {}


def test_a_position_with_no_ingredient_is_ignored(client, db):
    assert client.patch("/logs/a", json=_entry(CHIA, corrected=[7])).status_code == 200
    assert client.patch("/logs/a", json={"calories": 100, "corrected": [0]}).status_code == 200
    assert _kept(db) == {}


def test_a_fist_of_rice_weighs_the_same_in_words_and_in_a_photo():
    for prompt in (gemini_service.VISION_EXTRACTION_PROMPT, gemini_service.TEXT_EXTRACTION_PROMPT):
        assert "cooked rice/pasta ~150-180g" in " ".join(prompt.split()).split("fist of", 1)[1][:60]
