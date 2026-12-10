"""Diagnostic F5/F6 regression pins: quota refunds on a non-answer, and the
end-to-end deadlines that stop a provider fallover chain from running long
past the point the client gave up.

Both bugs were invisible from the unit-test layer before this file existed,
because neither is about a wrong VALUE — F5 was a missing operation (nothing
in the codebase could give a spent credit back) and F6 was a missing ceiling
(every individual HTTP call was bounded; the walk across candidates was not).
The tests here therefore assert on control flow and elapsed time rather than
on macros.
"""

import asyncio
import re
import time
from pathlib import Path

import pytest

from services import ai_usage_service, gemini_service


# ---------------------------------------------------------------------------
# F6 — per-ingredient pricing deadline
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_ingredient_pricing_deadline_degrades_to_unpriced_not_dropped(monkeypatch):
    """An ingredient whose pricing runs out of budget must survive as an
    UNPRICED row, not disappear.

    Dropping it would make the meal total silently too low with nothing on
    screen to explain the gap — the exact class of quiet wrongness this
    pipeline exists to avoid. Keeping the name and weight lets the user
    price it from the review form like any other estimate.
    """
    monkeypatch.setattr(gemini_service, "_INGREDIENT_RESOLVE_TIMEOUT_SECONDS", 0.2)

    async def never_returns(item, custom_foods=None, user_id=None):
        await asyncio.sleep(30)

    monkeypatch.setattr(gemini_service, "_resolve_ingredient", never_returns)

    data = await gemini_service._resolve_and_price_ingredients(
        {
            "food_name": "Omleta",
            "ingredients": [
                {"food_name": "Eggs", "search_name": "egg", "weight_g": 100, "is_composite": False},
                {"food_name": "Cheese", "search_name": "cheese", "weight_g": 30, "is_composite": False},
            ],
        }
    )

    assert len(data["ingredients"]) == 2, "a timed-out ingredient must be kept, not filtered out"
    for item in data["ingredients"]:
        # macro_source None is the honest "no source at all" signal, and is
        # distinct from "ai_estimate" (a real, if weak, provenance).
        assert item["macro_source"] is None
        assert item["calories"] == 0
    # Identification survives even though pricing didn't.
    assert [i["food_name"] for i in data["ingredients"]] == ["Eggs", "Cheese"]
    assert data["weight_g"] == 130.0
    assert data["calories"] == 0


@pytest.mark.asyncio
async def test_ingredient_deadline_is_paid_once_not_once_per_ingredient(monkeypatch):
    """Ingredients resolve concurrently (asyncio.gather), so the budget is a
    ceiling for the whole meal, not a per-component cost. A 6-ingredient
    plate must not cost 6x a 1-ingredient one — that multiplication was the
    original latency bug's shape."""
    monkeypatch.setattr(gemini_service, "_INGREDIENT_RESOLVE_TIMEOUT_SECONDS", 0.3)

    async def never_returns(item, custom_foods=None, user_id=None):
        await asyncio.sleep(30)

    monkeypatch.setattr(gemini_service, "_resolve_ingredient", never_returns)

    started = time.monotonic()
    await gemini_service._resolve_and_price_ingredients(
        {
            "food_name": "Big plate",
            "ingredients": [
                {"food_name": f"Item {i}", "search_name": "food", "weight_g": 50, "is_composite": False}
                for i in range(6)
            ],
        }
    )
    elapsed = time.monotonic() - started
    assert elapsed < 1.0, f"6 ingredients took {elapsed:.2f}s — they are resolving serially, not concurrently"


@pytest.mark.asyncio
async def test_malformed_ingredient_is_still_dropped_not_kept_unpriced(monkeypatch):
    """The timeout branch must not swallow the pre-existing malformed-item
    behavior: a non-dict / non-numeric item has nothing worth showing the
    user, so it is still dropped entirely."""

    async def boom(item, custom_foods=None, user_id=None):
        raise ValueError("not a real ingredient")

    monkeypatch.setattr(gemini_service, "_resolve_ingredient", boom)

    data = await gemini_service._resolve_and_price_ingredients(
        {
            "food_name": "Rice",
            "weight_g": 200,
            "ingredients": [{"food_name": "Rice", "search_name": "rice", "weight_g": 200}],
        }
    )
    # Falls all the way through to the deterministic zero placeholder, which
    # is _resolve_and_price_ingredients' own pre-existing "everything failed"
    # path — not an unpriced-by-deadline row.
    assert len(data["ingredients"]) == 1
    assert data["ingredients"][0]["calories"] == 0


# ---------------------------------------------------------------------------
# F6 — Stage 1 extraction deadline
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_stage1_text_extraction_has_a_hard_deadline(monkeypatch):
    """The Task B chain walks 4 Mistral models, then 4 Groq models, then
    native Gemini — 9 candidates at 15s each. Unbounded, that is ~135s
    against a client that aborts at 30-45s. The deadline must fire and must
    surface as asyncio.TimeoutError, which is what the routers refund on."""
    monkeypatch.setattr(gemini_service, "_STAGE1_EXTRACTION_TIMEOUT_SECONDS", 0.2)

    async def never_returns(*args, **kwargs):
        await asyncio.sleep(30)

    monkeypatch.setattr(gemini_service, "_generate_text", never_returns)

    started = time.monotonic()
    with pytest.raises(asyncio.TimeoutError):
        await gemini_service.estimate_from_description("100g rice and 2 eggs")
    assert time.monotonic() - started < 1.0


def test_the_vision_fallback_is_opportunistic_not_reserved():
    """The 2026-11-08 replacement for
    test_the_vision_fallback_actually_fits_inside_the_stage_deadline.

    That test encoded a STATIC reservation: primary + fallback had to fit
    inside the stage guard, so the primary was capped low enough to always
    leave the fallback its slot. Correct for the bug it was written against
    (a fallback cancelled mid-request), wrong once the one-shot answer grew —
    the cap became the reason a slow primary was killed at 32s while a real
    8-item meal measured 22-28s.

    The fallback is now opportunistic: it reads the clock before starting.
    Two things have to hold for that to be real rather than nominal, and both
    are asserted here because each one alone is satisfiable by a broken
    configuration.
    """
    primary = gemini_service._VISION_PRIMARY_BUDGET_SECONDS
    fallback = gemini_service._VISION_FALLBACK_BUDGET_SECONDS
    stage = gemini_service._STAGE1_EXTRACTION_TIMEOUT_SECONDS
    total = gemini_service._STAGE1_TOTAL_BUDGET_SECONDS

    # 1. A full-length primary must never be clipped by the guard above it.
    #    This is what the old cap was trading away.
    assert stage >= primary, (
        f"the {stage}s extraction guard would cancel a primary allowed {primary}s"
    )
    assert total >= stage, (
        f"the {total}s stage budget cannot contain one {stage}s extraction"
    )

    # 2. After a primary that spends its whole budget, the fallback must be
    #    SKIPPED rather than started and killed. That is the entire point of
    #    the change: measured, an 8-item meal takes Gemini 22-28s, so a 12B
    #    model cannot serve that case in the seconds left, and attempting it
    #    only burns the clock before the same 503.
    left_after_a_full_primary = total - primary
    assert left_after_a_full_primary < fallback, (
        f"{left_after_a_full_primary}s remain after a full-length primary, which is "
        f">= the {fallback}s the fallback needs — it would be started on exactly the "
        "case it cannot serve, which is the regression this change removed"
    )

    # 3. It still has to be worth attempting when the primary fails FAST (a
    #    genuine Google outage), which is the case it now exists for.
    assert fallback >= 8.0, "the fallback budget is too small for a vision call"
    assert total - fallback >= 8.0, (
        "a fast primary failure must still leave the fallback a real attempt"
    )


def _client_scan_abort_seconds() -> float:
    """Read api.ts's SCAN_TIMEOUT_MS rather than restating it here, so the
    two sides of this budget cannot drift apart silently — this test used to
    hardcode 45s, and it was the backend side that moved (2026-09-30)."""
    api_js = Path(__file__).resolve().parents[2] / "frontend" / "src" / "api" / "api.ts"
    match = re.search(r"const SCAN_TIMEOUT_MS = ([\d_]+);", api_js.read_text())
    assert match, "api.ts no longer defines SCAN_TIMEOUT_MS — update this test"
    return int(match.group(1)) / 1000


def test_deadline_budget_fits_under_the_client_abort():
    """Stage 1 (including its retry rung) + one concurrent round of
    ingredient pricing must leave real headroom under the frontend's abort
    (api.js::SCAN_TIMEOUT_MS, used by scanFood/scanDescription). If someone
    raises either constant, this is the check that says the budget no longer
    adds up — the user would otherwise see "taking too long" while the server
    was still working, which is the exact failure the deadlines were
    introduced to remove."""
    worst_case = (
        gemini_service._STAGE1_TOTAL_BUDGET_SECONDS
        + gemini_service._INGREDIENT_RESOLVE_TIMEOUT_SECONDS
    )
    abort = _client_scan_abort_seconds()
    assert worst_case + 7.0 <= abort, (
        f"backend worst case is {worst_case}s — too close to the {abort}s client abort "
        "(needs >= 7s left for upload and network jitter)"
    )


def test_stage1_gemini_deadline_covers_a_real_one_shot_answer():
    """Since 2026-09-17 Stage 1 also prices the meal, and the answer grew
    5-10x. A real 8-item description from a user report measured 11.0-21.7s
    (n=10) through the real prompt; the old 15s client deadline — sent to
    Google as a SERVER deadline — 504'd it, and the user was told AI scanning
    was "at capacity for today". The per-call deadline must clear that
    measured peak with headroom, and each Stage 1 budget must contain it or
    asyncio cancels the call before Google can answer."""
    # Re-measured 2026-11-08 after a production 504, 4 runs x 3 complexities
    # through the real prompt: 1 item 8.3/8.7/8.9s, 3 items 11.3/14.6/18.2s,
    # 8 items 22.1/25.0/28.1s (min/median/max). The 21.7s that used to sit
    # here was taken before the one-shot answer grew, and at a true 28.1s the
    # 1.4x rule below already demanded >= 39.3s while the deadline was 32s —
    # so the 504 was this assertion going stale, not bad luck. Re-measure
    # with scripts/ rather than nudging this number to make a build pass.
    measured_peak = 28.1
    call = gemini_service._STAGE1_GEMINI_CALL_TIMEOUT_SECONDS
    assert call >= measured_peak * 1.4, f"{call}s leaves no headroom over a measured {measured_peak}s"
    assert gemini_service._VISION_PRIMARY_BUDGET_SECONDS > call
    # The describe path has no separate primary budget: the stage guard is it.
    # It no longer has to statically reserve the text fallback's slot (that
    # fallback reads the clock itself now — see _generate_text's
    # fallback_deadline), only to avoid clipping a full-length primary.
    assert gemini_service._STAGE1_EXTRACTION_TIMEOUT_SECONDS >= call


def test_stage_total_budget_contains_one_full_extraction():
    """_STAGE1_TOTAL_BUDGET_SECONDS is the wall clock the retry loop spends
    against; it has to be able to contain at least one complete extraction
    (primary + fallover) or the FIRST attempt can be killed by the outer
    budget, which is the opposite of what a retry allowance is for.

    Added 2026-09-11 alongside the 14s -> 17s primary change: three constants
    moved together and nothing in the suite checked they still agreed."""
    assert (
        gemini_service._STAGE1_TOTAL_BUDGET_SECONDS
        >= gemini_service._STAGE1_EXTRACTION_TIMEOUT_SECONDS
    ), "the stage budget cannot contain a single full extraction attempt"


def test_gateway_timeouts_keep_the_chain_walking():
    """504 DEADLINE_EXCEEDED aborted the whole Gemini chain in production
    because it wasn't listed as retryable — the second vision model was
    never attempted. A gateway timeout means "this attempt didn't finish",
    never "every remaining candidate fails the same way"."""
    for transient in (408, 429, 500, 502, 503, 504):
        assert transient in gemini_service.RETRYABLE_STATUS_CODES, f"{transient} must fall over"
    # Request-level failures still abort fast — retrying them on every
    # candidate burns quota on a guaranteed-repeat failure.
    for permanent in (400, 401, 403, 422):
        assert permanent not in gemini_service.RETRYABLE_STATUS_CODES


# ---------------------------------------------------------------------------
# F5 — quota refund
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_refund_calls_the_inverse_rpc_with_the_monthly_axis_flagged(monkeypatch):
    """The two axes are spent together by try_consume, so they must be
    returned together. "scan" is daily-only; "weekly_recap" is the one
    monthly-gated feature."""
    calls = []

    class _FakeSupabase:
        def rpc(self, name, params):
            calls.append((name, params))

            class _Exec:
                def execute(self_inner):
                    return None

            return _Exec()

    monkeypatch.setattr(ai_usage_service, "get_supabase", lambda: _FakeSupabase())

    await ai_usage_service.refund("user-1", "scan")
    await ai_usage_service.refund("user-1", "weekly_recap")

    assert [c[0] for c in calls] == ["refund_ai_feature_usage", "refund_ai_feature_usage"]
    assert calls[0][1]["p_feature"] == "scan"
    assert calls[0][1]["p_refund_monthly"] is False
    assert calls[1][1]["p_refund_monthly"] is True


@pytest.mark.asyncio
async def test_refund_never_raises(monkeypatch):
    """A refund runs from an exception handler, often when Supabase is
    exactly the thing that just failed. It must never replace the caller's
    real, already-diagnosed error with a second one — nor escape past the
    handler that attaches CORS headers, which would turn a readable 500 into
    an opaque browser network failure."""

    class _BrokenSupabase:
        def rpc(self, name, params):
            raise RuntimeError("supabase is down")

    monkeypatch.setattr(ai_usage_service, "get_supabase", lambda: _BrokenSupabase())

    await ai_usage_service.refund("user-1", "scan")  # must not raise
