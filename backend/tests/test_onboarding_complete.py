"""POST /targets/onboarding-complete (UPGRADE_PLAN.md 2.6): marks the first-run
onboarding done for the ACCOUNT, so a second device never shows it again."""
import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

import main
import routers.targets as targets_router
from auth import get_current_user
from tests.fake_postgrest import FakePostgrest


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


def _db():
    return FakePostgrest({
        "profiles": [
            {"id": "user-1", "onboarding_completed_at": None},
            {"id": "someone-else", "onboarding_completed_at": None},
        ]
    })


def test_marks_only_this_account_and_keeps_the_first_time(client, monkeypatch):
    db = _db()
    monkeypatch.setattr(targets_router, "get_supabase", lambda: db)

    first = client.post("/targets/onboarding-complete").json()
    assert first["stored"] is True
    stamped = db.tables["profiles"][0]["onboarding_completed_at"]
    assert stamped is not None
    assert db.tables["profiles"][1]["onboarding_completed_at"] is None

    # Finishing again (a second device, a retry) must not move it.
    second = client.post("/targets/onboarding-complete").json()
    assert second["stored"] is True
    assert db.tables["profiles"][0]["onboarding_completed_at"] == stamped


@pytest.mark.parametrize("code", ["PGRST204", "42703"])
def test_before_the_migration_it_says_so_instead_of_failing(client, monkeypatch, code):
    db = _db()

    def _table(_name):
        raise APIError({"code": code, "message": 'column "onboarding_completed_at" does not exist'})

    db.table = _table
    monkeypatch.setattr(targets_router, "get_supabase", lambda: db)

    response = client.post("/targets/onboarding-complete")
    assert response.status_code == 200
    assert response.json() == {"stored": False, "onboarding_completed_at": None}


def test_it_cannot_be_set_through_put_targets():
    from models import TargetsUpdate

    assert "onboarding_completed_at" not in TargetsUpdate.model_fields
