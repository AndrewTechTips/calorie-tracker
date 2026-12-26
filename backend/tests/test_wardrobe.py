"""Ollie's wardrobe: PUT /pet/wardrobe, and what GET /pet/state says of it."""

import pytest
from fastapi.testclient import TestClient

import main
from auth import get_current_user
from routers import pet
from services.wardrobe import KNOWN, owned_things, worn_things
from tests.fake_postgrest import FakePostgrest


class _User:
    id = "user-1"
    email = "u@example.com"


@pytest.fixture
def client():
    main.app.dependency_overrides[get_current_user] = lambda: _User()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(get_current_user, None)


@pytest.fixture(autouse=True)
def _no_limit(monkeypatch):
    monkeypatch.setattr(pet.limiter, "enabled", False)


def _db(monkeypatch, **mine):
    row = {"hearts": 3, "last_evaluated_date": None}
    db = FakePostgrest({"pet_state": [
        {"user_id": "user-1", **row, **mine},
        {"user_id": "someone-else", **row, "owned": ["crown"], "worn": {"head": "crown"}},
    ]})
    monkeypatch.setattr(pet, "get_supabase", lambda: db)
    return db


def _put(client, owned, **worn):
    return client.put("/pet/wardrobe", json={"owned": owned, "worn": worn})


def test_what_is_put_on_is_there_next_time_and_only_for_this_person(client, monkeypatch):
    db = _db(monkeypatch, owned=[], worn={})
    answer = _put(client, ["cape", "flower"], head="flower", body="cape")
    assert answer.status_code == 200
    body = client.get("/pet/state").json()
    assert body == answer.json()
    assert body["owned"] == ["flower", "cape"]
    assert body["worn"] == {"head": "flower", "face": None, "body": "cape", "hand": None}
    assert body["hearts"] == 3
    other = next(row for row in db.tables["pet_state"] if row["user_id"] == "someone-else")
    assert other["owned"] == ["crown"] and other["worn"] == {"head": "crown"}


def test_a_device_that_knows_less_takes_nothing_away(client, monkeypatch):
    _db(monkeypatch, owned=["crown", "medal"], worn={"head": "crown"})
    assert _put(client, []).json()["owned"] == ["crown", "medal"]


def test_only_what_is_known_owned_and_in_its_place_is_worn(client, monkeypatch):
    _db(monkeypatch, owned=[], worn={})
    body = _put(client, ["cape", "jetpack"], head="cape", body="scarf", hand="jetpack").json()
    assert body["owned"] == ["cape"]
    assert body["worn"] == {"head": None, "face": None, "body": None, "hand": None}


def test_before_the_migration_it_says_so_and_nothing_breaks(client, monkeypatch):
    db = _db(monkeypatch)
    for answer in (client.get("/pet/state"), _put(client, ["cape"], body="cape")):
        assert answer.status_code == 200
        assert answer.json()["owned"] is None and answer.json()["worn"] is None
    assert not db.writes


@pytest.mark.parametrize("payload", [
    {}, {"owned": "cape", "worn": {}}, {"owned": ["x" * 21], "worn": {}}, {"owned": ["cape"] * 41, "worn": {}},
    {"owned": [], "worn": {"head": "x" * 21}},
])
def test_it_refuses_what_no_app_would_send(client, monkeypatch, payload):
    _db(monkeypatch, owned=[], worn={})
    assert client.put("/pet/wardrobe", json=payload).status_code == 422


def test_it_needs_someone_signed_in():
    assert TestClient(main.app).put("/pet/wardrobe", json={"owned": [], "worn": {}}).status_code == 401


def test_whatever_is_stored_comes_out_clean():
    assert owned_things(None) == [] and owned_things("cape") == []
    assert owned_things(["balloon", "flower", "flower"]) == ["flower", "balloon"]
    assert worn_things("cape", list(KNOWN)) == {"head": None, "face": None, "body": None, "hand": None}
    assert worn_things({"head": ["flower"]}, list(KNOWN))["head"] is None
