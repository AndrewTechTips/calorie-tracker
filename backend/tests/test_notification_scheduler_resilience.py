"""The notification sweep must survive Supabase being slow or unreachable.

Live failure this guards (2026-09-13): a Supabase 504 answered
`{"message": "Gateway Timeout"}`, which carries none of PostgREST's own error
fields, so postgrest-py's `APIErrorFromJSON` parse blew up with
`ValidationError: 3 validation errors` instead of raising the APIError the
caller expects. It happened on the sweep's FIRST query — the
notification_preferences select, the one thing outside any try/except — so a
single transient blip ended that tick's reminders for every user at once.

Nothing here asserts on wording; the contract is behavioural: the sweep never
raises, one user's failure never reaches the next user, and one notification
kind's failure never withholds that user's other kinds. The classifier those
rest on is tested in test_db_tolerance.py.
"""

from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from postgrest.exceptions import APIError

from services import notification_scheduler as sched
from tests.fake_supabase import GATEWAY_TIMEOUT_BODY, FakeSupabase, validation_error_like_postgrest

# 15:30 on a Wednesday, local: inside both nudge windows (14:00/15:00 ->
# 22:00) and not the recap's Sunday, so one fixed `now` exercises several
# independent kinds at once. Quiet hours are switched off per-user below
# (start == end), so this is stable whatever time the suite runs at.
FIXED_NOW = datetime(2026, 7, 22, 15, 30, tzinfo=timezone.utc)


def _prefs(user_id="user-1", **overrides):
    prefs = {
        "user_id": user_id,
        "language": "en",
        "quiet_hours_start": "00:00",  # start == end -> quiet hours off
        "quiet_hours_end": "00:00",
        "reminder_mode": "interval",  # fires whenever last_sent_at is null
        "reminder_interval_hours": 4,
        "last_daily_reminder_sent_at": None,
        "smart_nudges_enabled": True,
        "weekly_recap_enabled": True,
        "last_food_nudge_sent": None,
        "last_water_nudge_sent": None,
        "last_discover_pick_sent": None,
    }
    prefs.update(overrides)
    return prefs


def _client(prefs_rows, failures=None, profile_overrides=None):
    # Since the 2026-10-01 sweep rewrite, profiles and devices are each read
    # once per tick for every user (`in_` filters, which FakeSupabase ignores
    # — it returns every row, and the sweep keys them by user id itself).
    profile_overrides = profile_overrides or {}
    user_ids = [prefs["user_id"] for prefs in prefs_rows]
    return FakeSupabase(
        rows={
            "notification_preferences": prefs_rows,
            "push_subscriptions": [{"user_id": user_id} for user_id in user_ids],
            "profiles": [
                {"id": user_id, "timezone": "UTC", "daily_calories": 2000, "daily_water_ml": 3000,
                 **profile_overrides.get(user_id, {})}
                for user_id in user_ids
            ],
            "daily_logs": [],
            "water_logs": [{"amount_ml": 100, "log_date": FIXED_NOW.date().isoformat()}],
        },
        failures=failures,
    )


@pytest.fixture
def sweep(monkeypatch):
    """Runs the real sweep against a FakeSupabase, with push sends captured
    instead of performed. Returns (run, sent) — `run(client)` executes one
    sweep, `sent` collects (user_id, kind) for every notification sent."""
    sent = []
    sched._reset_sweep_memory()

    def _local_now(tz_name):
        if tz_name == "Broken/Zone":
            raise ValueError("unknown timezone")
        return FIXED_NOW

    monkeypatch.setattr(sched, "get_settings", lambda: SimpleNamespace(vapid_configured=True))
    monkeypatch.setattr(sched, "local_now", _local_now)
    monkeypatch.setattr(sched, "send_to_user", lambda user_id, payload, ttl=0: sent.append((user_id, payload["tag"])) or 1)

    def run(client):
        monkeypatch.setattr(sched, "get_supabase", lambda: client)
        sched.check_and_send_notifications()

    return run, sent


# --- the query that used to take the whole sweep down ----------------------


@pytest.mark.parametrize(
    "error",
    [
        validation_error_like_postgrest(),
        APIError(GATEWAY_TIMEOUT_BODY),  # same 504, converted by a newer postgrest
        APIError({"message": "JSON could not be generated", "code": 504, "hint": "", "details": ""}),
        httpx.ReadTimeout("timed out"),
    ],
    ids=["raw-validation-error", "api-error", "postgrest-fallback-message", "transport-timeout"],
)
def test_a_transient_failure_loading_preferences_skips_the_sweep_quietly(sweep, caplog, error):
    run, sent = sweep
    client = _client([_prefs()], failures={"notification_preferences": [error]})

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)  # must not raise — APScheduler is the only thing watching

    assert sent == []
    assert [record.levelname for record in caplog.records] == ["WARNING"]
    assert "\n" not in caplog.records[0].getMessage()  # one clean line, not a repr dump


def test_a_real_bug_loading_preferences_still_gets_its_traceback(sweep, caplog):
    run, _sent = sweep
    missing_column = APIError({"code": "42703", "message": "column does not exist", "hint": "", "details": ""})
    client = _client([_prefs()], failures={"notification_preferences": [missing_column]})

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)

    assert [record.levelname for record in caplog.records] == ["ERROR"]
    assert caplog.records[0].exc_info is not None


# --- isolation between users ----------------------------------------------


def test_one_users_failure_does_not_stop_the_next_user(sweep, caplog):
    run, sent = sweep
    # Profiles are now read once for everyone, so the per-user failure left
    # to isolate is one user's own data blowing up mid-check — here a stored
    # timezone the clock helper rejects. The second user must still be served.
    client = _client(
        [_prefs("user-1"), _prefs("user-2")],
        profile_overrides={"user-1": {"timezone": "Broken/Zone"}},
    )

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)

    assert ("user-2", "daily_reminder") in sent
    assert {user_id for user_id, _kind in sent} == {"user-2"}
    assert [record.levelname for record in caplog.records] == ["ERROR"]


@pytest.mark.parametrize("table", ["push_subscriptions", "profiles"])
def test_a_transient_failure_on_the_batched_reads_skips_the_tick_quietly(sweep, caplog, table):
    run, sent = sweep
    client = _client([_prefs("user-1"), _prefs("user-2")], failures={table: [validation_error_like_postgrest()]})

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)  # must not raise

    assert sent == []
    assert [record.levelname for record in caplog.records] == ["WARNING"]


# --- isolation between notification kinds ---------------------------------


def test_one_kinds_timeout_does_not_withhold_the_users_other_kinds(sweep, caplog):
    run, sent = sweep
    # The meal reminder needs daily_logs; the water one does not.
    client = _client([_prefs(daily_reminder_enabled=False)], failures={"daily_logs": [validation_error_like_postgrest()]})

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)

    assert sent == [("user-1", "water_nudge")]
    assert [record.levelname for record in caplog.records] == ["WARNING"]


def test_a_reminder_that_could_not_be_noted_is_not_sent_every_two_minutes(sweep, caplog):
    run, sent = sweep
    # _mark_sent writes back to notification_preferences. Let the select
    # through, then fail the first user's UPDATE.
    prefs = [_prefs("user-1"), _prefs("user-2")]
    client = _client(prefs, failures={"notification_preferences": [None, validation_error_like_postgrest()]})

    with caplog.at_level("WARNING", logger="notification_scheduler"):
        run(client)
        assert sent == [("user-1", "daily_reminder"), ("user-2", "daily_reminder")]
        run(client)  # the rows still say "never sent"
    assert len(sent) == 2
