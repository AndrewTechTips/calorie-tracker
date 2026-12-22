import logging
from datetime import date, datetime, timedelta, timezone

from fastapi.concurrency import run_in_threadpool
from postgrest.exceptions import APIError

from database import get_supabase

logger = logging.getLogger("ai_usage_service")

# Per-user, per-day (and, for a handful of features, ALSO per-calendar-month)
# quota enforcement for every AI-calling feature in this app — DB-backed
# (sql/schema.sql's ai_feature_usage / ai_feature_usage_monthly tables +
# their increment_* RPCs), unlike quota_service.py's in-memory
# per-(provider, model) counters or the old coach-chat-only in-memory
# counter this replaces. Those track shared PROVIDER capacity (same number
# for every user, fine to lose on a restart); this tracks a PER-USER
# entitlement that must survive a container restart/redeploy without silently
# resetting everyone's daily allowance — the whole point of a per-user quota
# is that a client can't reset it by doing anything on their end, including
# an outage on ours.
#
# Every route that spends a real AI-provider call follows the same shape:
#   1. has_capacity(user_id, feature) — an OPTIONAL early, approximate
#      pre-check, used only where there's real work worth skipping before
#      the real gate below (e.g. scan_food skips reading/decoding the
#      uploaded image entirely; coach_chat skips its stats cache lookup).
#      This is a plain SELECT with no locking, so it is NOT itself
#      race-safe — a capped user could still slip past it under concurrent
#      requests — which is fine precisely because it is never the last word;
#      see (2).
#   2. try_consume(user_id, feature) — the actual enforcement gate, called
#      exactly once, immediately before the real provider attempt (never
#      speculatively earlier). Atomically checks AND spends one unit of
#      quota in a single DB round trip (see sql/schema.sql's
#      try_consume_ai_feature_usage()), so two concurrent requests for the
#      same user can never both be told "allowed" for what is really only
#      one remaining call — the race a separate has_capacity()-then-increment
#      two-step would leave open. Returns False, having spent nothing, the
#      moment either the daily or (if gated) monthly axis is at its limit.
#      Counts even an attempt that comes back invalid_input — the provider
#      still billed that call.
#
# A cached answer (food_cache_service.py's rename cache, coach_cache_service.py's
# weekly recap cache) is NOT a "real attempt" — callers must only call
# try_consume() on the actual cache-miss path, never for a cache hit, or a
# free, zero-cost cached response would wrongly eat into the user's quota.
#
# --- Daily vs. monthly gating -----------------------------------------------
# Most features are gated by a daily count alone (_FEATURE_DAILY_LIMITS) —
# that matches how they're actually used: food logging, corrections, chat,
# and meal suggestions all have a genuinely daily usage pattern. Weekly
# Recap is the one exception: it's already cached server-side for 7 days
# per (user, language) (coach_cache_service.py), so its real cadence is
# "about once a week", not "up to N times a day" — a handful of features
# that share that shape get an ADDITIONAL monthly ceiling
# (_FEATURE_MONTHLY_LIMITS), checked and recorded alongside the
# daily one rather than instead of it (the daily cap still guards against a
# same-day repeat-regen; the monthly cap is the real ceiling). A feature not
# listed in _FEATURE_MONTHLY_LIMITS simply has no monthly gate at
# all — every function below treats that as "always has monthly capacity".

# Canonical registry of every per-user, per-day-gated AI feature, and the
# single source of truth for its daily ceiling — GET /ai-usage, the Settings
# "AI Limits" UI, and every route's own has_capacity()/try_consume() call all
# key off of this. Feature keys are internal, stable identifiers, never shown
# to the user; frontend/js/i18n.js owns the human-readable label.
#
# THESE ARE DELIBERATELY HARDCODED CONSTANTS, NOT pydantic Settings FIELDS.
# They used to be env-overridable (ai_scan_daily_limit etc. in config.py), and
# that was removed on purpose. To be precise about what it did and did not
# protect against, because the two are often conflated:
#
#   It was never a CLIENT-reachable bypass. No request payload, header or
#   token has ever been able to influence these numbers — the limit is read
#   server-side and passed to try_consume_ai_feature_usage() as an argument,
#   and that RPC is granted to service_role only (see sql/schema.sql's own
#   `revoke ... from public` comment for the one time that genuinely WAS
#   exploitable).
#
#   What it protected against is OPERATOR drift, which is the realistic way a
#   spend ceiling actually fails. config.py sets extra="ignore" (necessary —
#   see its own comment), so a mistyped env var name does not fail the boot,
#   it silently falls back to the default. The inverse is worse: a stale
#   AI_SCAN_DAILY_LIMIT=25 left in the VPS .env from an earlier tuning pass
#   would silently RAISE the ceiling on a paid key, with nothing in the repo
#   showing it and no error anywhere. A constant in version control cannot
#   drift out of sync with the code review that set it.
#
# Retuning is therefore a code change and a deploy, which is the correct
# friction for a number that maps directly to a credit-card bill.
#
# THE SPLIT IS BY WHO PAYS, not by feature shape:
#   PAID  — scan / scan_describe / log_correction reach gemini-3.8-flash and
#           cost real money per call. These are the numbers that bound the
#           bill, so they are the tight ones.
#   FREE  — coach_chat / suggest_meals / weekly_recap route through
#           gemini_service._generate_free_text (Groq, then Mistral) and have
#           no recurring API cost at all. Their ceiling exists to stop one
#           user exhausting the shared FREE-tier rate limits for everyone
#           else (Groq's free tier caps output at 1,000 tokens/minute
#           account-wide), not to protect spend — so they can be looser.
_FEATURE_DAILY_LIMITS: dict[str, int] = {
    # --- PAID: these bound the actual bill ---------------------------------
    # The priciest call in the app: one vision call plus, behind it, up to
    # max_ingredients grounding/recall calls (see gemini_service's
    # _resolve_and_price_ingredients and _MAX_AI_RECALLS_PER_REQUEST). Raised
    # 6 -> 8 on 2026-10-01 at users' and a coach's request: 8/day covers a
    # full day of photographed meals and snacks plus a retake or two. Still a
    # per-user ceiling only — gemini_model_rpd (config.py) remains the
    # account-wide spend cap above it.
    "scan": 8,
    # The no-photo "describe what I ate" path. Same two-stage pipeline as a
    # scan minus the image, so the same fan-out applies. Raised 5 -> 8 on
    # 2026-10-01 together with "scan", so the two logging paths match.
    "scan_describe": 8,
    # Food-name correction re-estimate. Often served with no provider call at
    # all by services/food_cache_service.py or a nutrition-DB hit, so 5 real
    # AI-spending corrections a day is more than it looks.
    "log_correction": 5,

    # --- FREE: these bound shared free-tier capacity, not spend ------------
    "coach_chat": 10,
    "suggest_meals": 8,
    # Not a daily-shaped feature at all — already cached 7 days per
    # (user, language) by coach_cache_service, so a real generation only
    # happens on a genuine cache miss. The daily number is a same-day-repeat
    # guard; _FEATURE_MONTHLY_LIMITS below holds the real ceiling.
    "weekly_recap": 2,
}

# Optional second gate, on top of the daily one above — see the module
# docstring's "Daily vs. monthly gating" section. Only features whose real
# usage cadence is sub-daily belong here; adding one to a genuinely
# daily-use feature would just be redundant math on top of its daily cap.
# ~1-2 recaps a week over a ~4.3-week month.
_FEATURE_MONTHLY_LIMITS: dict[str, int] = {
    "weekly_recap": 8,
}

# How many failed attempts per feature, per user, per UTC day get their quota
# unit back (refund() below). Past this, a failure is charged like an answer.
#
# WHY A CEILING AT ALL. A refund is right for an honest user — a Google
# timeout or a truncated answer is our fault, not theirs. But every one of
# those failures is still a BILLED provider call, and refunding it means it
# costs the user nothing. Unbounded, anyone able to provoke failures on
# purpose (a description engineered to blow the stage deadline, say) could
# make paid calls indefinitely while their counter never moved: no answer for
# them, but real spend for us, and enough of it would exhaust the account-wide
# gemini_model_rpd ceiling and stop scanning for every other user until
# midnight UTC. With this cap, the most real attempts one user can cause per
# feature per day is the daily limit plus this number, full stop.
#
# WHY 5. Generous for a real outage — an honest user retrying through a bad
# Google half-hour almost never fails five times on one feature in one day —
# while capping the worst case at 8 + 5 = 13 attempts per paid feature. Counted
# per feature (it lives on the same ai_feature_usage row), so failures on
# photo scans never eat into describe's allowance.
#
# Enforced inside the refund_ai_feature_usage RPC (sql/schema.sql) with a
# conditional UPDATE, so concurrent failures cannot both slip under it.
_DAILY_REFUND_LIMIT = 5

# Friendly, English-only detail text for a 429 raised by a capped feature —
# same convention as the message coach_chat's old in-memory limiter used
# ("resets at midnight UTC", never technical jargon). Backend error strings
# stay English-only by this app's existing convention (see CLAUDE.md's i18n
# section) — this is genuinely an error path, unlike Coach chat's own
# off-topic reply text which follows the request's language.
_QUOTA_MESSAGES_DAILY: dict[str, str] = {
    "scan": "You've reached today's AI Meal Scan limit — it resets at midnight UTC. You can still log this meal manually.",
    "scan_describe": "You've reached today's AI description limit — it resets at midnight UTC. Try logging manually or from a saved meal.",
    "log_correction": "You've reached today's food-correction limit — it resets at midnight UTC. You can still edit the weight or macros directly.",
    "coach_chat": "You've reached today's Coach chat limit — it resets at midnight UTC. The quick-answer questions above are still free anytime.",
    "weekly_recap": "You've already generated a recap today — try again tomorrow, or check the one you already have.",
    "suggest_meals": "You've reached today's Meal Suggester limit — it resets at midnight UTC.",
}

# Only needed for monthly-gated features (_FEATURE_MONTHLY_LIMITS) —
# shown instead of the daily message above specifically when the DAILY count
# still has room but the MONTHLY one doesn't, so the user is told the real
# reason rather than a misleading "resets at midnight" (it won't; the
# monthly cap resets on the 1st).
_QUOTA_MESSAGES_MONTHLY: dict[str, str] = {
    "weekly_recap": "You've used all your recaps for this month — it resets on the 1st. Your most recent recap is still available anytime this week.",
}


async def quota_message(user_id: str, feature: str) -> str:
    """Picks the right rejection message for `feature` — the daily one, or
    (only for monthly-gated features whose daily count still has room but
    whose monthly one doesn't) the monthly one. Async because telling the
    two apart requires knowing which cap was actually hit, not just that
    has_capacity() returned False."""
    if await remaining_today(user_id, feature) <= 0:
        return _QUOTA_MESSAGES_DAILY[feature]
    return _QUOTA_MESSAGES_MONTHLY.get(feature, _QUOTA_MESSAGES_DAILY[feature])


# On its first day an account gets half of what costs money: opening accounts
# is free, and each one brought a full day of paid calls with it.
_FIRST_DAY_LIMITS: dict[str, int] = {"scan": 4, "scan_describe": 4, "log_correction": 2}
_FIRST_DAY = timedelta(hours=24)
# When each account was opened. It never changes, so it is asked for once.
_opened_at: dict[str, datetime] = {}


async def _is_first_day(user_id: str) -> bool:
    opened = _opened_at.get(user_id)
    if opened is None:
        try:
            # Not profiles.created_at: that row is the user's own to edit.
            answer = await run_in_threadpool(lambda: get_supabase().auth.admin.get_user_by_id(user_id))
            opened = _opened_at[user_id] = answer.user.created_at
        except Exception as exc:
            # Never a reason to turn someone away; the next call asks again.
            logger.warning("Could not tell how old an account is: %s", type(exc).__name__)
            return False
    return datetime.now(timezone.utc) - opened < _FIRST_DAY


async def _limit(user_id: str, feature: str) -> int:
    """KeyError on an unknown feature is deliberate — a typo'd feature key
    must fail loudly at the call site rather than resolve to some default
    that silently meters the wrong bucket (or nothing at all)."""
    limit = _FEATURE_DAILY_LIMITS[feature]
    if feature in _FIRST_DAY_LIMITS and await _is_first_day(user_id):
        return _FIRST_DAY_LIMITS[feature]
    return limit


def _monthly_limit(feature: str) -> int | None:
    """None (not 0) for a feature with no monthly gate — callers must read
    that as "unlimited on this axis"."""
    return _FEATURE_MONTHLY_LIMITS.get(feature)


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _this_month() -> date:
    return _today().replace(day=1)


async def usage_today(user_id: str, feature: str) -> int:
    """This user's current UTC-day call count for `feature` — 0 if no row
    exists yet (never spent anything today)."""
    supabase = get_supabase()
    result = await run_in_threadpool(
        lambda: supabase.table("ai_feature_usage")
        .select("call_count")
        .eq("user_id", user_id)
        .eq("feature", feature)
        .eq("usage_date", _today().isoformat())
        .maybe_single()
        .execute()
    )
    # maybe_single() returns None outright (not .data=None) on no match —
    # the common case for a user/feature/day with no recorded call yet.
    return ((result.data if result else None) or {}).get("call_count", 0)


async def usage_this_month(user_id: str, feature: str) -> int:
    """Same as usage_today, bucketed to the current calendar month instead
    (ai_feature_usage_monthly) — only meaningful for a feature listed in
    _FEATURE_MONTHLY_LIMITS, but safe to call for any feature (just
    reads an always-empty bucket for one that isn't monthly-gated)."""
    supabase = get_supabase()
    result = await run_in_threadpool(
        lambda: supabase.table("ai_feature_usage_monthly")
        .select("call_count")
        .eq("user_id", user_id)
        .eq("feature", feature)
        .eq("usage_month", _this_month().isoformat())
        .maybe_single()
        .execute()
    )
    return ((result.data if result else None) or {}).get("call_count", 0)


async def remaining_today(user_id: str, feature: str) -> int:
    """Never negative, even if the configured limit was lowered after some
    usage already happened today."""
    used = await usage_today(user_id, feature)
    return max(0, await _limit(user_id, feature) - used)


async def remaining_this_month(user_id: str, feature: str) -> int | None:
    """None (not 0) when `feature` has no monthly gate at all — callers must
    treat None as "unlimited for this axis", not as "zero remaining"."""
    monthly_limit = _monthly_limit(feature)
    if monthly_limit is None:
        return None
    used = await usage_this_month(user_id, feature)
    return max(0, monthly_limit - used)


async def has_capacity(user_id: str, feature: str) -> bool:
    if await remaining_today(user_id, feature) <= 0:
        return False
    monthly_remaining = await remaining_this_month(user_id, feature)
    return monthly_remaining is None or monthly_remaining > 0


async def try_consume(user_id: str, feature: str) -> bool:
    """The real quota gate — call exactly once per real AI-provider attempt
    for `feature`, immediately before making it (see this module's docstring
    for the "only real attempts, never speculatively, never on a cache hit"
    rule). Atomically checks AND spends one unit of this user's daily quota
    (and monthly quota too, when `feature` is monthly-gated) in one DB round
    trip via try_consume_ai_feature_usage() (sql/schema.sql) — both axes are
    enforced together as a single all-or-nothing unit, so a monthly-blocked
    call never still costs a daily slot, and vice versa. Returns False,
    having spent nothing, if either axis was already at its limit; on a
    False return the caller should raise using quota_message() for the
    user-facing detail text."""
    supabase = get_supabase()
    daily_limit = await _limit(user_id, feature)
    result = await run_in_threadpool(
        lambda: supabase.rpc(
            "try_consume_ai_feature_usage",
            {
                "p_user_id": user_id,
                "p_feature": feature,
                "p_daily_limit": daily_limit,
                "p_monthly_limit": _monthly_limit(feature),
            },
        ).execute()
    )
    row = (result.data or [None])[0]
    return bool(row and row["allowed"])


async def refund(user_id: str, feature: str, *, capped: bool = True) -> bool:
    """Gives back one unit of quota for an attempt that never produced an
    answer — the exact inverse of try_consume() above, and the counterpart
    that was missing entirely until now.

    WHY THIS EXISTS. try_consume() spends before the provider call, which is
    the only ordering that closes the check-then-act race (see its own
    docstring). The cost is that every way a call can fail AFTER the spend —
    a provider timeout, a 5xx, an exhausted fallover chain, a connection
    dropped mid-upload on a weak mobile link — permanently consumed one of
    the user's 8 daily scans for nothing. At that cap, on a shared free
    provider tier, a single bad provider minute could burn most of a user's
    day. That is an infrastructure fault charged to the user as a permanent
    entitlement loss, and it was the single most damaging bug found in the
    pipeline audit.

    WHAT IS DELIBERATELY NOT REFUNDED. An attempt the provider actually
    answered still costs a unit, even when the answer was a rejection:
    InvalidFoodInputError means a model successfully looked at the input and
    judged it non-food or off-task. The provider billed that round trip, and
    (unlike a timeout) the user got a real verdict back. Callers therefore
    refund from their generic exception path and explicitly NOT from their
    InvalidFoodInputError path — see routers/scan.py.

    SAFE TO CALL SPURIOUSLY. The underlying RPC clamps at zero and only
    touches an already-existing row, so a duplicate or mistaken refund is a
    no-op rather than free quota. That matters because every call site here
    is an exception handler, which is exactly where double-handling is most
    likely.

    NEVER RAISES. A refund is a correction, not part of the request's own
    contract — if Supabase is the thing that just failed, a refund attempt is
    quite likely to fail too, and letting that exception escape would replace
    the caller's real, already-diagnosed error with a confusing second one
    (and, in the routers, would escape past the handler that attaches CORS
    headers — see routers/scan.py's own comment on that failure mode). A
    failed refund is logged and swallowed: the user keeps the charge, which
    is the pre-existing behavior, never a new failure.

    CAPPED PER DAY (_DAILY_REFUND_LIMIT). Returns True only when a unit was
    actually given back; False when this user already had their refunds for
    `feature` today, when there was nothing to give back, or when the refund
    itself failed. Every False means the same thing to the caller: this
    attempt stays charged, so the user must not be told otherwise.

    capped=False is for a failure that made NO provider call at all (the
    account-wide ProviderCapacityError stop): it cost nothing, so it is
    refunded unconditionally and does not use up the user's allowance."""
    supabase = get_supabase()
    params = {
        "p_user_id": user_id,
        "p_feature": feature,
        # Returned together or not at all, mirroring how
        # try_consume() spends the two axes as one unit.
        "p_refund_monthly": _monthly_limit(feature) is not None,
        # NULL = uncapped and uncounted (see the SQL function).
        "p_max_refunds": _DAILY_REFUND_LIMIT if capped else None,
    }
    try:
        try:
            result = await run_in_threadpool(lambda: supabase.rpc("refund_ai_feature_usage", params).execute())
        except APIError as exc:
            # PGRST202: PostgREST has no function with these argument names,
            # i.e. the 2026-10-01 refund-cap migration has not been applied
            # to this project yet. Fall back to the old three-argument call
            # (uncapped, returns nothing) so deploying this code ahead of the
            # SQL changes nothing for users; the cap starts working the moment
            # the migration lands.
            if exc.code != "PGRST202":
                raise
            logger.warning("refund_ai_feature_usage has no p_max_refunds yet — refunding uncapped (apply the migration)")
            legacy = {k: v for k, v in params.items() if k != "p_max_refunds"}
            await run_in_threadpool(lambda: supabase.rpc("refund_ai_feature_usage", legacy).execute())
            return True
        refunded = (result.data if result is not None else None) is True
        if not refunded:
            logger.warning("Refund for %s declined for user %s (daily refund cap reached or nothing to refund)", feature, user_id)
        return refunded
    except Exception:  # noqa: BLE001 - see "NEVER RAISES" above
        logger.exception("Failed to refund %s quota for user %s", feature, user_id)
        return False


async def get_usage_summary(user_id: str) -> list[dict]:
    """One entry per known feature, even ones this user hasn't touched today
    (used=0) — GET /ai-usage's payload, and what Settings' AI Limits section
    renders directly. One query for every feature's daily usage, plus one
    more for monthly usage only if any feature actually has a monthly gate
    (skipped entirely otherwise, since ai_feature_usage_monthly would just
    be empty for every row). Monthly fields are None for a feature with no
    monthly gate — the frontend renders no second bar for those."""
    supabase = get_supabase()
    daily_result = await run_in_threadpool(
        lambda: supabase.table("ai_feature_usage")
        .select("feature,call_count")
        .eq("user_id", user_id)
        .eq("usage_date", _today().isoformat())
        .execute()
    )
    used_by_feature = {row["feature"]: row["call_count"] for row in (daily_result.data or [])}

    monthly_used_by_feature: dict[str, int] = {}
    if _FEATURE_MONTHLY_LIMITS:
        monthly_result = await run_in_threadpool(
            lambda: supabase.table("ai_feature_usage_monthly")
            .select("feature,call_count")
            .eq("user_id", user_id)
            .eq("usage_month", _this_month().isoformat())
            .execute()
        )
        monthly_used_by_feature = {row["feature"]: row["call_count"] for row in (monthly_result.data or [])}

    summary = []
    for feature in _FEATURE_DAILY_LIMITS:
        used = used_by_feature.get(feature, 0)
        limit = await _limit(user_id, feature)
        monthly_limit = _monthly_limit(feature)
        entry = {
            "feature": feature,
            "used": used,
            "limit": limit,
            "remaining": max(0, limit - used),
            "monthly_used": None,
            "monthly_limit": None,
            "monthly_remaining": None,
        }
        if monthly_limit is not None:
            monthly_used = monthly_used_by_feature.get(feature, 0)
            entry["monthly_used"] = monthly_used
            entry["monthly_limit"] = monthly_limit
            entry["monthly_remaining"] = max(0, monthly_limit - monthly_used)
        summary.append(entry)
    return summary
