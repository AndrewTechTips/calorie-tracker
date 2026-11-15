"""AI token usage telemetry (UPGRADE_PLAN.md A1).

Two halves, both tested: the accumulator itself (what is counted, how a flush
behaves when Supabase is down or the migration is missing) and the wiring —
that a real call through gemini_service._call_model is actually recorded and
charged to the feature that caused it. A test of the accumulator alone passes
even when nothing calls it, which is the mistake worth catching.
"""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from postgrest.exceptions import APIError

from services import ai_cost_service, gemini_service, quota_service


@pytest.fixture(autouse=True)
def _clean():
    ai_cost_service._reset_for_tests()
    yield
    ai_cost_service._reset_for_tests()


def _usage(prompt=1000, cached=None, thinking=600, answer=400):
    return SimpleNamespace(
        prompt_token_count=prompt,
        cached_content_token_count=cached,
        thoughts_token_count=thinking,
        candidates_token_count=answer,
    )


NOV = datetime(2026, 11, 15, 12, tzinfo=timezone.utc)


# --- accumulator --------------------------------------------------------------

def test_calls_with_the_same_key_are_summed():
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(cached=200), truncated=True, now=NOV)
    [row] = ai_cost_service.snapshot()
    assert row == {
        "usage_date": "2026-11-15", "feature": "scan", "stage": "extraction", "model": "m",
        "calls": 2, "prompt_tokens": 2000, "cached_tokens": 200,
        "thinking_tokens": 1200, "answer_tokens": 800, "truncated": 1,
    }


def test_keys_split_by_day_feature_stage_and_model():
    nxt = datetime(2026, 11, 16, 0, 1, tzinfo=timezone.utc)
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=nxt)
        ai_cost_service.record(model="m", stage="micro_backfill", usage=_usage(), now=NOV)
        ai_cost_service.record(model="other", stage="extraction", usage=_usage(), now=NOV)
    ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)  # no scope
    keys = {(r["usage_date"], r["feature"], r["stage"], r["model"]) for r in ai_cost_service.snapshot()}
    assert keys == {
        ("2026-11-15", "scan", "extraction", "m"),
        ("2026-11-16", "scan", "extraction", "m"),
        ("2026-11-15", "scan", "micro_backfill", "m"),
        ("2026-11-15", "scan", "extraction", "other"),
        ("2026-11-15", "other", "extraction", "m"),
    }


def test_the_outer_feature_wins_when_scopes_nest():
    with ai_cost_service.feature_scope("scan"):
        with ai_cost_service.feature_scope("log_correction"):
            ai_cost_service.record(model="m", stage="macro_recall", usage=_usage(), now=NOV)
    assert ai_cost_service.snapshot()[0]["feature"] == "scan"


def test_missing_or_garbage_usage_fields_count_as_zero_and_never_raise():
    ai_cost_service.record(model="m", stage="x", usage=None, now=NOV)
    ai_cost_service.record(
        model="m", stage="x", now=NOV,
        usage=SimpleNamespace(prompt_token_count="12", thoughts_token_count=-5, candidates_token_count=True),
    )
    [row] = ai_cost_service.snapshot()
    assert row["calls"] == 2
    assert row["prompt_tokens"] == row["thinking_tokens"] == row["answer_tokens"] == 0


async def test_the_feature_survives_into_gathered_tasks():
    """The per-ingredient fan-out runs in asyncio.gather tasks; their calls
    must still be charged to the request that spawned them."""

    async def one():
        ai_cost_service.record(model="m", stage="macro_recall", usage=_usage(), now=NOV)

    with ai_cost_service.feature_scope("scan_describe"):
        await asyncio.gather(one(), one(), one())
    [row] = ai_cost_service.snapshot()
    assert (row["feature"], row["calls"]) == ("scan_describe", 3)


# --- flush --------------------------------------------------------------------

class _FakeRpc:
    def __init__(self, error=None):
        self.error = error
        self.sent = []

    def rpc(self, name, params):
        self.sent.append((name, params))
        rpc = self

        class _Call:
            def execute(self_inner):
                if rpc.error is not None:
                    raise rpc.error
                return SimpleNamespace(data=None)

        return _Call()


async def test_flush_sends_everything_in_one_request_and_clears(monkeypatch):
    fake = _FakeRpc()
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: fake)
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
        ai_cost_service.record(model="m", stage="micro_backfill", usage=_usage(), now=NOV)
    assert await ai_cost_service.flush() == 2
    assert len(fake.sent) == 1
    name, params = fake.sent[0]
    assert name == "add_ai_token_usage" and len(params["p_rows"]) == 2
    assert params["p_batch_id"]
    assert ai_cost_service.snapshot() == []


async def test_an_empty_flush_makes_no_request(monkeypatch):
    fake = _FakeRpc()
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: fake)
    assert await ai_cost_service.flush() == 0
    assert fake.sent == []


@pytest.mark.parametrize(
    "error",
    [
        httpx.ConnectError("down"),
        APIError({"code": "PGRST202", "message": "Could not find the function"}),
        APIError({"code": "42501", "message": "permission denied"}),
    ],
    ids=["transient", "migration-not-applied", "real-bug"],
)
async def test_a_failed_flush_loses_nothing_and_does_not_raise(monkeypatch, error):
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: _FakeRpc(error))
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
    before = ai_cost_service.snapshot()
    assert await ai_cost_service.flush() == 0
    # Recorded again in the meantime, then a successful flush sends both.
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
    assert ai_cost_service.snapshot()[0]["calls"] == before[0]["calls"] + 1

    ok = _FakeRpc()
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: ok)
    assert await ai_cost_service.flush() == sum(len(p["p_rows"]) for _, p in ok.sent)
    sent_calls = sum(r["calls"] for _, p in ok.sent for r in p["p_rows"])
    assert sent_calls == 2
    assert ai_cost_service.snapshot() == []


async def test_a_batch_is_resent_under_the_same_id_after_an_ambiguous_failure(monkeypatch):
    """The request may fail AFTER the database committed it (a read timeout).
    Resending under the same id is what lets the SQL function ignore the
    repeat instead of counting the calls twice."""
    flaky = _FakeRpc(httpx.ReadTimeout("response lost"))
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: flaky)
    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
    await ai_cost_service.flush()
    first = flaky.sent[0][1]

    with ai_cost_service.feature_scope("scan"):
        ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
    ok = _FakeRpc()
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: ok)
    await ai_cost_service.flush()

    resent, new = ok.sent[0][1], ok.sent[1][1]
    assert resent["p_batch_id"] == first["p_batch_id"]
    assert resent["p_rows"] == first["p_rows"], "a resent batch must be byte-identical"
    assert new["p_batch_id"] != first["p_batch_id"]


async def test_a_missing_function_folds_batches_instead_of_growing_one_per_tick(monkeypatch):
    missing = _FakeRpc(APIError({"code": "PGRST202", "message": "Could not find the function"}))
    monkeypatch.setattr(ai_cost_service, "get_supabase", lambda: missing)
    for _ in range(5):
        with ai_cost_service.feature_scope("scan"):
            ai_cost_service.record(model="m", stage="extraction", usage=_usage(), now=NOV)
        await ai_cost_service.flush()
    assert len(ai_cost_service._unconfirmed) == 1
    assert ai_cost_service.snapshot()[0]["calls"] == 5


# --- wiring into the real call path --------------------------------------------

class _Candidate:
    def __init__(self, finish_reason=None):
        self.finish_reason = finish_reason


def _fake_client(usage, finish_reason=None):
    class _Models:
        async def generate_content(self, *, model, contents, config):
            return SimpleNamespace(text="{}", candidates=[_Candidate(finish_reason)], usage_metadata=usage)

    return SimpleNamespace(aio=SimpleNamespace(models=_Models()))


def _quiet_quota(monkeypatch):
    for name in ("record_call", "record_success", "record_failure"):
        monkeypatch.setattr(quota_service, name, lambda *a, **k: None)


async def test_call_model_records_every_billed_response(monkeypatch):
    _quiet_quota(monkeypatch)
    with ai_cost_service.feature_scope("scan"):
        await gemini_service._call_model(
            _fake_client(_usage(prompt=4000, thinking=900, answer=1500)),
            "gemini-test",
            ["photo"],
            system_prompt="sys",
            response_schema=gemini_service.EXTRACTION_RESPONSE_SCHEMA,
            thinking_level="medium",
            max_output_tokens=4000,
        )
    [row] = ai_cost_service.snapshot()
    assert (row["feature"], row["stage"], row["model"]) == ("scan", "extraction", "gemini-test")
    assert (row["prompt_tokens"], row["thinking_tokens"], row["answer_tokens"]) == (4000, 900, 1500)
    assert row["truncated"] == 0


async def test_a_truncated_response_is_recorded_as_billed_and_flagged(monkeypatch):
    _quiet_quota(monkeypatch)
    await gemini_service._call_model(
        _fake_client(_usage(), finish_reason="MAX_TOKENS"),
        "gemini-test",
        ["x"],
        system_prompt="sys",
        response_schema=gemini_service.MICRO_BACKFILL_SCHEMA,
        thinking_level="low",
        max_output_tokens=100,
    )
    [row] = ai_cost_service.snapshot()
    assert (row["stage"], row["calls"], row["truncated"]) == ("micro_backfill", 1, 1)


def test_the_paid_entry_points_are_attributed():
    """The decorator is what turns 'other' into a feature name. If one of
    these loses it, its spend silently lands in the unattributed bucket."""
    for name in (
        "analyze_food_image",
        "estimate_from_description",
        "estimate_macros_for_food_name",
        "generate_weekly_recap",
        "chat_with_coach",
        "generate_meal_suggestions",
    ):
        fn = getattr(gemini_service, name)
        assert hasattr(fn, "__wrapped__"), f"{name} is not attributed to a feature"
