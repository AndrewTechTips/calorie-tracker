import asyncio
import logging
import random
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool

from auth import get_current_user, rate_limit_key
from config import get_settings
from database import get_supabase
from errors import ApiError
from models import (
    CoachChatRequest,
    CoachChatResponse,
    DamageControlResponse,
    MealSuggestionRequest,
    MealSuggestionsResponse,
    TrimTomorrowResponse,
    WeeklyRecapResponse,
)
from rate_limit import limiter
from routers.day import get_day_context
from services import ai_usage_service, coach_cache_service, coach_context, damage_control_service, recap_service
from services.daytime_service import local_now
from services.effective_targets import effective_calorie_target, trimmed_target, usual_target
from services.gemini_service import (
    InvalidFoodInputError,
    chat_with_coach,
    generate_meal_suggestions,
    generate_weekly_recap,
)
from services.trends_service import compute_trends

logger = logging.getLogger("coach")

router = APIRouter(prefix="/coach", tags=["coach"])

# Said when a message is about something else entirely, or tries to turn him
# into something he is not (chat_with_coach raises InvalidFoodInputError). It is
# his own voice in the chat, not an error, so it is in their language and does
# not say the same sentence twice in a row to somebody who is playing with him.
_NOT_FOR_ME = {
    "en": (
        "That one's beyond an owl. Food, training, how your day went: there I'm useful.",
        "No idea, honestly. But ask me what to have for dinner and I'm all ears.",
        "I'd only make something up. Let's stick to food and training, I actually know those.",
    ),
    "ro": (
        "Asta mă depășește, sunt doar o bufniță. La mâncare, la antrenament sau cum ți-a fost ziua, acolo mă pricep.",
        "Habar n-am, sincer. Dar dacă mă întrebi ce să mănânci diseară, sunt numai urechi.",
        "Aș inventa ceva, și nu vreau. Hai mai bine la mâncare și la sală, că pe alea le știu.",
    ),
}

# How far back his weight line looks: long enough that a few kilos of water do
# not pass for a trend.
_WEIGHT_DAYS = 35


async def _about_them(user_id: str) -> str:
    """What Ollie knows before he answers (services/coach_context.py). Read anew
    for every message: with a few a day it costs nothing, and somebody who has
    just logged their lunch must not hear that they have not eaten."""
    settings = get_settings()
    retention_days = settings.retention_days
    supabase = get_supabase()
    utc_now = datetime.now(timezone.utc)
    cutoff = (utc_now - timedelta(days=retention_days)).isoformat()
    weight_cutoff = (utc_now - timedelta(days=_WEIGHT_DAYS)).isoformat()
    first_day = (utc_now - timedelta(days=6)).date().isoformat()

    day, profile, logs, water, weight, sessions, summary = await asyncio.gather(
        get_day_context(supabase, user_id),
        run_in_threadpool(
            lambda: supabase.table("profiles")
            .select(
                "goal_type,daily_calories,daily_protein,daily_carbs,daily_fats,daily_water_ml,temp_calorie_override,temp_override_date"
            )
            .eq("id", user_id)
            .maybe_single()
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("daily_logs")
            .select("food_name,calories,protein,carbs,fats,sugar,workout_tag,logged_at,log_date")
            .eq("user_id", user_id)
            .gte("logged_at", cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("water_logs")
            .select("amount_ml,logged_at,log_date")
            .eq("user_id", user_id)
            .gte("logged_at", cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("weight_logs")
            .select("weight_kg,logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", weight_cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("workout_sessions")
            .select("session_date,name,ended_at")
            .eq("user_id", user_id)
            .gte("session_date", first_day)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("daily_calorie_summary")
            .select("date,calories,target")
            .eq("user_id", user_id)
            .execute()
        ),
    )
    # maybe_single() returns None outright (not .data=None) on no match.
    profile_row = (profile.data if profile else None) or {}
    trends = compute_trends(
        logs.data or [],
        water.data or [],
        [],
        retention_days=retention_days,
        target_calories=usual_target(profile_row),
        trimmed_today=trimmed_target(profile_row, day["date"]),
        today=day["date"],
        timezone_name=day["timezone"],
        summary_rows=summary.data or [],
    )
    return coach_context.describe(
        now=local_now(day["timezone"]),
        profile=profile_row,
        # Today's, trimmed or not: the same number the ring shows.
        target_calories=effective_calorie_target(profile_row, day["date"]),
        logs=logs.data or [],
        water=water.data or [],
        weights=weight.data or [],
        sessions=sessions.data or [],
        past_days=[(d.calories, d.adherent) for d in trends.days if d.calories > 0 and str(d.date) != day["date"].isoformat()],
        streak=trends.streak,
    )


async def _remaining_macros(supabase, user_id: str, today) -> dict:
    """Today's own daily_logs totals vs. this user's own profile targets —
    shared by the Damage Control and Smart Meal Suggester endpoints below,
    both of which start from "what's left today". Deliberately narrower than
    _build_user_stats above (that one aggregates the whole retention window
    for trends/streak; this is just today's four macros vs. target), and
    entirely server-computed — remaining_* are floored at 0 (room left, never
    a negative "you owe this"), calories_over is the flip side for calories
    specifically (0 whenever today's total is at or under target)."""
    profile, logs = await asyncio.gather(
        run_in_threadpool(
            lambda: supabase.table("profiles")
            .select("daily_calories,daily_protein,daily_carbs,daily_fats,temp_calorie_override,temp_override_date")
            .eq("id", user_id)
            .maybe_single()
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("daily_logs")
            .select("calories,protein,carbs,fats")
            .eq("user_id", user_id)
            .eq("log_date", today.isoformat())
            .execute()
        ),
    )
    # maybe_single() returns None outright (not .data=None) on no match.
    targets = (profile.data if profile else None) or {}
    rows = logs.data or []
    total_calories = sum(r.get("calories", 0) for r in rows)
    total_protein = sum(r.get("protein", 0) for r in rows)
    total_carbs = sum(r.get("carbs", 0) for r in rows)
    total_fats = sum(r.get("fats", 0) for r in rows)

    # "Trim tomorrow" can lower today's calorie target (services/
    # effective_targets.py) — "what's left today" and "how far over" both
    # measure against that, so a trimmed day's Meal Suggester and any repeat
    # Damage Control open stay consistent with the dashboard ring.
    target_calories = effective_calorie_target(targets, today)
    target_protein = targets.get("daily_protein") or 150
    target_carbs = targets.get("daily_carbs") or 250
    target_fats = targets.get("daily_fats") or 70

    return {
        "target_calories": round(target_calories),
        "today_total_calories": round(total_calories),
        "calories_over": round(max(total_calories - target_calories, 0)),
        "remaining_calories": round(max(target_calories - total_calories, 0)),
        "remaining_protein": round(max(target_protein - total_protein, 0), 1),
        "remaining_carbs": round(max(target_carbs - total_carbs, 0), 1),
        "remaining_fats": round(max(target_fats - total_fats, 0), 1),
    }


async def _recap_inputs(user_id: str):
    """The reads behind GET /weekly-recap — the recap week (daily_logs /
    water_logs / weight_logs over the retention window, same rows GET /trends
    uses so the numbers match Progress) PLUS a longitudinal calorie history
    from daily_calorie_summary for the "vs your recent norm"
    baseline and the streak."""
    settings = get_settings()
    supabase = get_supabase()
    retention_days = settings.retention_days
    win_cutoff = (datetime.now(timezone.utc) - timedelta(days=retention_days)).isoformat()

    day, profile, logs, water, weight, summary = await asyncio.gather(
        get_day_context(supabase, user_id),
        run_in_threadpool(
            lambda: supabase.table("profiles")
            .select("daily_calories,daily_protein,daily_water_ml,temp_calorie_override,temp_override_date")
            .eq("id", user_id)
            .maybe_single()
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("daily_logs")
            .select("calories,protein,carbs,fats,fiber,sugar,food_name,workout_tag,log_date")
            .eq("user_id", user_id)
            .gte("logged_at", win_cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("water_logs")
            .select("amount_ml,log_date")
            .eq("user_id", user_id)
            .gte("logged_at", win_cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("weight_logs")
            .select("weight_kg,logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", win_cutoff)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("daily_calorie_summary")
            .select("date,calories,target")
            .eq("user_id", user_id)
            .execute()
        ),
    )
    prof = (profile.data if profile else None) or {}
    return {
        "day": day,
        # The usual target; a trimmed one is good for its own day only, as on
        # Progress (effective_targets.judged_target).
        "target_calories": usual_target(prof),
        "trimmed_today": trimmed_target(prof, day["date"]),
        "target_protein": prof.get("daily_protein") or 150,
        "target_water_ml": prof.get("daily_water_ml") or 3000,
        "logs": logs.data or [],
        "water": water.data or [],
        "weight": weight.data or [],
        "summary": summary.data or [],
        "retention_days": retention_days,
    }


@router.get("/weekly-recap", response_model=WeeklyRecapResponse)
# Burst flood-control only. The recap body (metrics + insights) is now
# deterministic and always served; the AI caption is best-effort and gated by
# ai_usage_service's own per-user weekly_recap quota, not by this limiter.
@limiter.limit("10/minute;3/10 seconds", key_func=rate_limit_key)
# `response: Response` is required — see logs.py::correct_log's comment for
# why every key_func=rate_limit_key route needs it.
async def get_weekly_recap(request: Request, response: Response, language: str = "en", user=Depends(get_current_user)):
    """The user's past-7-day recap: a deterministic metrics + ranked-insights
    body (services/recap_service.py, computed fresh every call off the same
    rows GET /trends uses so the numbers match Progress) plus ONE AI-written
    caption tying the top insights together. The caption is cached per
    (user, language, top-insight-kinds) for a rolling week and is best-effort
    — if the weekly_recap quota is spent or the model errors, the recap is
    still returned in full with caption=""."""
    lang = "ro" if language == "ro" else "en"

    inputs = await _recap_inputs(user.id)
    recap = recap_service.compute_recap(
        inputs["logs"],
        inputs["water"],
        inputs["weight"],
        inputs["summary"],
        target_calories=inputs["target_calories"],
        trimmed_today=inputs["trimmed_today"],
        target_protein=inputs["target_protein"],
        target_water_ml=inputs["target_water_ml"],
        today=inputs["day"]["date"],
        timezone_name=inputs["day"]["timezone"],
        retention_days=inputs["retention_days"],
    )

    top_kinds = [i["kind"] for i in recap["insights"]]
    caption = coach_cache_service.get_recap_caption(user.id, lang, top_kinds)
    if caption is None and await ai_usage_service.try_consume(user.id, "weekly_recap"):
        try:
            caption = await generate_weekly_recap(
                [recap_service.insight_gloss(i) for i in recap["insights"]],
                {
                    "days_logged": recap["metrics"]["days_logged"],
                    "days_on_target": recap["metrics"]["days_adherent"],
                    "streak": recap["metrics"]["streak"],
                    "avg_calories": recap["metrics"]["avg_calories"],
                    "target_calories": recap["metrics"]["target_calories"],
                },
                language=lang,
            )
            coach_cache_service.put_recap_caption(user.id, lang, caption, top_kinds)
        except Exception:
            logger.exception("Weekly recap caption generation failed — serving recap without it")
            caption = ""

    return WeeklyRecapResponse(
        week_start=recap["week_start"],
        week_end=recap["week_end"],
        caption=caption or "",
        insights=recap["insights"],
        metrics=recap["metrics"],
    )


@router.post("/chat", response_model=CoachChatResponse)
# Tighter burst than the recap (a real back-and-forth chat, not a once-a-week
# tap), but the real ceiling on repeat spend is ai_usage_service's per-user
# daily cap below — this is just flood control on top of it.
@limiter.limit("6/minute;2/10 seconds", key_func=rate_limit_key)
async def coach_chat(
    request: Request, response: Response, payload: CoachChatRequest, user=Depends(get_current_user)
):
    """One turn of the capped free-text Coach chat — the interactive
    counterpart to the zero-cost preset insights in frontend/src/coach/coachInsight.ts.
    Gated by this user's own daily chat allowance
    (services/ai_usage_service.py, feature "coach_chat" — see config.py's
    coach_chat_daily_limit, which now bounds how hard one user can lean on
    the free tier rather than what they can spend). Runs on the FREE text
    tier (gemini_service._generate_free_text — Groq first for latency,
    Mistral behind it for headroom), so this feature has no recurring API
    cost at all and cannot eat the scan budget. No proactive "at capacity"
    gate, unlike the photo-scan route: the free tier's own 429 is what the
    candidate walk reacts to, and there is no per-user quota to pre-check. Chat history is never
    stored server-side — the client resends it each turn (see models.py's
    CoachChatRequest), and gemini_service trims it to the most recent turns
    before it reaches the model."""
    lang = "ro" if payload.language == "ro" else "en"

    # 429 with a real {"detail": ...} body — frontend/src/api/api.ts's 429 handler
    # prefers that detail text over slowapi's own generic rate-limit message
    # (slowapi's 429s use a bare {"error": ...} body with no "detail" key,
    # which is what that branch's fallback message is actually for), so this
    # friendly text reaches the user unmodified.
    if not await ai_usage_service.has_capacity(user.id, "coach_chat"):
        raise ApiError(429, "ai_limit_coach_chat", await ai_usage_service.quota_message(user.id, "coach_chat"))

    about = await _about_them(user.id)

    # Atomic check-and-spend right before the real attempt (mirrors
    # quota_service.record_call's own positioning inside gemini_service's
    # provider-chain walkers) — this, not the earlier has_capacity()
    # pre-check above, is the airtight gate against a burst of concurrent
    # requests from the same user (see ai_usage_service's module docstring).
    if not await ai_usage_service.try_consume(user.id, "coach_chat"):
        raise ApiError(429, "ai_limit_coach_chat", await ai_usage_service.quota_message(user.id, "coach_chat"))
    try:
        reply = await chat_with_coach(payload.message, payload.history, about, language=lang)
    except InvalidFoodInputError:
        reply = random.choice(_NOT_FOR_ME[lang])
    except Exception:
        logger.exception("Unexpected error generating coach chat reply")
        raise ApiError(500, "ai_failed", "Could not get a response from the coach right now. Please try again.")

    return CoachChatResponse(
        reply=reply, messages_remaining_today=await ai_usage_service.remaining_today(user.id, "coach_chat")
    )


@router.get("/damage-control", response_model=DamageControlResponse)
async def damage_control(user=Depends(get_current_user)):
    """"Damage Control" — 100% deterministic, no AI, no request body. The
    frontend (frontend/src/coach/damageModel.ts) decides WHEN to show the card;
    everything it renders is computed here from this user's own rows:

      - the overage + remaining macros for today (_remaining_macros, measured
        against today's EFFECTIVE target so a "Trim tomorrow" day stays
        self-consistent);
      - the deflation math ("~N kcal/day if you even it out over a week");
      - the `damage_control_sparkline_days`-day "zoom-out" series from
        daily_calorie_summary (today's spike as one notch on a steady line);
      - the "Move it" brisk-walk estimate and the "Trim tomorrow" target.

    See services/damage_control_service.py for the (pure, unit-tested) math.
    No rate-limit override — the app-wide default covers a bodyless read with
    nothing expensive behind it."""
    settings = get_settings()
    supabase = get_supabase()
    day = await get_day_context(supabase, user.id)
    today = day["date"]
    window_days = settings.damage_control_sparkline_days
    first_date = (today - timedelta(days=window_days - 1)).isoformat()

    stats, summary_res, weight_res = await asyncio.gather(
        _remaining_macros(supabase, user.id, today),
        run_in_threadpool(
            lambda: supabase.table("daily_calorie_summary")
            .select("date,calories,target")
            .eq("user_id", user.id)
            .gte("date", first_date)
            .execute()
        ),
        run_in_threadpool(
            lambda: supabase.table("weight_logs")
            .select("weight_kg")
            .eq("user_id", user.id)
            .order("logged_at", desc=True)
            .limit(1)
            .execute()
        ),
    )

    target_calories = stats["target_calories"]
    calories_over = stats["calories_over"]
    weight_kg = float(weight_res.data[0]["weight_kg"]) if weight_res.data else None

    deflation = damage_control_service.compute_deflation(calories_over)
    sparkline = damage_control_service.build_sparkline(
        summary_res.data or [],
        today=today,
        window_days=window_days,
        default_target=target_calories,
    )
    return DamageControlResponse(
        calories_over=calories_over,
        target_calories=target_calories,
        remaining_protein=stats["remaining_protein"],
        remaining_carbs=stats["remaining_carbs"],
        remaining_fats=stats["remaining_fats"],
        deflation=deflation,
        sparkline=sparkline,
        trailing_avg=damage_control_service.trailing_average(sparkline, include_today=True),
        trailing_avg_excl_today=damage_control_service.trailing_average(sparkline, include_today=False),
        walk_minutes=damage_control_service.walk_minutes_for(calories_over, weight_kg),
        trimmed_tomorrow_target=damage_control_service.trimmed_target_for_tomorrow(
            target_calories, deflation["per_day_kcal"]
        ),
    )


@router.post("/damage-control/trim-tomorrow", response_model=TrimTomorrowResponse)
# Per-user flood control on a real write — same shape as the other coach
# writes. `response: Response` required for key_func=rate_limit_key (see
# routers/logs.py::correct_log).
@limiter.limit("10/minute;3/10 seconds", key_func=rate_limit_key)
async def damage_control_trim_tomorrow(request: Request, response: Response, user=Depends(get_current_user)):
    """"Trim tomorrow" — writes a one-day, self-expiring calorie override
    (profiles.temp_calorie_override / temp_override_date) for tomorrow: the
    user's PERSISTENT daily_calories minus the deflation per-day figure,
    floored at damage_control_service.TRIM_FLOOR_KCAL. Deliberately based on
    the persistent target, never today's already-effective one, so repeated
    trims across a rough stretch can't compound the target downward. No
    {confirm} gate — it lapses on its own after one local day (services/
    effective_targets.py); re-tapping just rewrites the same pair."""
    supabase = get_supabase()
    day = await get_day_context(supabase, user.id)
    today = day["date"]
    tomorrow = today + timedelta(days=1)

    profile_res, stats = await asyncio.gather(
        run_in_threadpool(
            lambda: supabase.table("profiles").select("daily_calories").eq("id", user.id).maybe_single().execute()
        ),
        _remaining_macros(supabase, user.id, today),
    )
    raw_target = ((profile_res.data if profile_res else None) or {}).get("daily_calories") or 2200
    deflation = damage_control_service.compute_deflation(stats["calories_over"])
    trimmed = damage_control_service.trimmed_target_for_tomorrow(raw_target, deflation["per_day_kcal"])

    await run_in_threadpool(
        lambda: supabase.table("profiles")
        .update({"temp_calorie_override": trimmed, "temp_override_date": tomorrow.isoformat()})
        .eq("id", user.id)
        .execute()
    )
    return TrimTomorrowResponse(temp_calorie_override=trimmed, temp_override_date=tomorrow)


@router.post("/suggest-meals", response_model=MealSuggestionsResponse)
# Same reasoning as damage-control above — a real per-open action (adjusting
# filters and re-requesting), not cached. No proactive "at capacity" 503
# here (unlike scan_food): on a paid tier there is no realistic "everything
# is exhausted" state left for a pre-check to guard against. Suggestions run
# on the FREE text tier (_generate_free_text), so there is no cost to bound
# here at all — in practice Groq rejects this route's 2,600-token payload
# outright (its free tier caps output at 1,000 tokens/minute) and Mistral
# serves it in 5-25s. ai_usage_service's per-user daily cap below is the real
# backstop; this rate limit is just flood control.
@limiter.limit("10/minute;3/10 seconds", key_func=rate_limit_key)
async def suggest_meals(
    request: Request, response: Response, payload: MealSuggestionRequest, user=Depends(get_current_user)
):
    """Smart Meal Suggester — filters are pre-validated against a fixed enum
    by MealSuggestionRequest itself, and remaining_macros is entirely
    server-computed, so (unlike almost every other AI-backed route in this
    app) there's no untrusted free text anywhere in this request."""
    lang = "ro" if payload.language == "ro" else "en"

    if not await ai_usage_service.try_consume(user.id, "suggest_meals"):
        raise ApiError(429, "ai_limit_suggest_meals", await ai_usage_service.quota_message(user.id, "suggest_meals"))

    supabase = get_supabase()
    day = await get_day_context(supabase, user.id)
    stats = await _remaining_macros(supabase, user.id, day["date"])
    remaining_macros = {
        "remaining_calories": stats["remaining_calories"],
        "remaining_protein": stats["remaining_protein"],
        "remaining_carbs": stats["remaining_carbs"],
        "remaining_fats": stats["remaining_fats"],
    }

    try:
        raw_suggestions = await generate_meal_suggestions(remaining_macros, payload.filters, language=lang)
        # Constructed inside the try, not after it: a malformed field from a
        # rare bad model response should still surface as this endpoint's own
        # friendly 500, not an unhandled Pydantic ValidationError bubbling up
        # as a raw, undecorated server error.
        return MealSuggestionsResponse(suggestions=raw_suggestions)
    except Exception:
        logger.exception("Unexpected error generating meal suggestions")
        raise ApiError(
            500, "ai_failed", "Could not get meal suggestions right now. Please try again."
        )
