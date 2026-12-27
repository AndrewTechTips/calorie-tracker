"""What someone writes to us is kept under their own account, as they wrote it."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
from auth import get_current_user
from rate_limit import limiter
from routers import feedback
from tests.fake_supabase import FakeSupabase

USER = SimpleNamespace(id="11111111-1111-1111-1111-111111111111", email="someone@example.com")
SAID = {"kind": "problem", "message": "  Butonul de apă\nnu merge  ", "screen": "dashboard", "build": "mount-abc.js", "browser": "Chrome 140", "language": "ro"}


@pytest.fixture
def db(monkeypatch):
    fake = FakeSupabase()
    monkeypatch.setattr(feedback, "get_supabase", lambda: fake)
    main.app.dependency_overrides[get_current_user] = lambda: USER
    limiter.reset()
    yield fake
    main.app.dependency_overrides.clear()
    limiter.reset()


client = TestClient(main.app)


def test_it_is_kept_under_the_account_that_sent_it(db):
    assert client.post("/feedback", json={**SAID, "user_id": "someone else"}).status_code == 204
    [row] = db.written("feedback", "insert")
    assert row == {**SAID, "message": "Butonul de apă\nnu merge", "user_id": USER.id}


def test_only_someone_signed_in_and_not_endlessly(db):
    assert [client.post("/feedback", json=SAID).status_code for _ in range(4)] == [204, 204, 204, 429]
    main.app.dependency_overrides.clear()
    assert client.post("/feedback", json=SAID).status_code == 401


@pytest.mark.parametrize("wrong", [{"message": ""}, {"message": " \n "}, {"message": "x" * 2001}, {"kind": "spam"}, {"language": "xx"}])
def test_it_is_bounded(db, wrong):
    assert client.post("/feedback", json={**SAID, **wrong}).status_code == 422
    assert db.written("feedback") == []
