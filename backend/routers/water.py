from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from postgrest.exceptions import APIError

from auth import get_current_user
from config import get_settings
from database import get_supabase
from errors import ApiError
from models import WaterLogCreate, WaterLogResponse, WaterQuickAdd, WaterQuickResponse, WaterSummaryResponse
from rate_limit import limiter
from routers.day import get_day_context
from services import water_link

router = APIRouter(prefix="/water", tags=["water"])

# A hard daily ceiling — nothing in the UI previously stopped a mis-tap or a
# runaway custom-amount entry from pushing the total to an absurd number.
# 10 L is generously above any realistic daily intake. Enforced here (not
# just in the frontend) since the frontend's own cap is UX-only and must
# never be the sole source of truth for a stored value.
MAX_DAILY_WATER_ML = 10_000


@router.get("/history", response_model=list[WaterLogResponse])
async def list_water_history(
    days: int | None = Query(default=None, ge=1),
    user=Depends(get_current_user),
):
    """Flat list of water entries across the retained window (or a smaller
    slice of it) — used by trends aggregation and data export, as opposed to
    /water/today's single-day summary shape used by the dashboard."""
    retention_days = get_settings().retention_days
    effective_days = min(days, retention_days) if days else retention_days
    cutoff = (datetime.now(timezone.utc) - timedelta(days=effective_days)).isoformat()
    supabase = get_supabase()
    result = await run_in_threadpool(
        lambda: supabase.table("water_logs")
        .select("*")
        .eq("user_id", user.id)
        .gte("logged_at", cutoff)
        .order("logged_at", desc=True)
        .execute()
    )
    return result.data


@router.get("/today", response_model=WaterSummaryResponse)
async def get_today_water(user=Depends(get_current_user)):
    """'Today' means the user's local calendar date (routers/day.py) — water
    resets the moment real local midnight passes, the same log_date the food
    log dashboard filters by."""
    supabase = get_supabase()

    profile = await run_in_threadpool(
        lambda: supabase.table("profiles").select("daily_water_ml").eq("id", user.id).maybe_single().execute()
    )
    # maybe_single() returns None outright (not .data=None) on no match.
    target_ml = ((profile.data if profile else None) or {}).get("daily_water_ml", 3000)

    day = await get_day_context(supabase, user.id)

    entries = await run_in_threadpool(
        lambda: supabase.table("water_logs")
        .select("*")
        .eq("user_id", user.id)
        .eq("log_date", day["date"].isoformat())
        .order("logged_at", desc=True)
        .execute()
    )

    total_ml = sum(e["amount_ml"] for e in entries.data)
    return {"total_ml": total_ml, "target_ml": target_ml, "entries": entries.data}


@router.post("", response_model=WaterLogResponse, status_code=201)
async def add_water(payload: WaterLogCreate, user=Depends(get_current_user)):
    """Same backdating + day-lock rules as POST /logs — see that endpoint's
    docstring."""
    supabase = get_supabase()
    day = await get_day_context(supabase, user.id)
    retention_days = get_settings().retention_days
    target_date = payload.log_date or day["date"]
    if target_date > day["date"]:
        raise ApiError(422, "date_in_future", "Can't log a future date")
    if target_date < day["date"] - timedelta(days=retention_days - 1):
        raise ApiError(422, "date_too_old", f"Can't log a date older than {retention_days} days ago", values={"days": retention_days})
    if target_date == day["date"] and day["ended"]:
        raise ApiError(409, "day_ended", "Today has been ended — logging resumes at midnight")

    existing = await _day_entries(supabase, user.id, target_date)
    _refuse_a_flood(sum(e["amount_ml"] for e in existing) + payload.amount_ml)
    row = {"user_id": user.id, "amount_ml": payload.amount_ml, "log_date": target_date.isoformat()}
    result = await run_in_threadpool(lambda: supabase.table("water_logs").insert(row).execute())
    return result.data[0]


async def _day_entries(supabase, user_id: str, day: date) -> list[dict]:
    result = await run_in_threadpool(
        lambda: supabase.table("water_logs").select("id,amount_ml").eq("user_id", user_id).eq("log_date", day.isoformat()).execute()
    )
    return result.data


def _refuse_a_flood(total_ml: int) -> None:
    if total_ml > MAX_DAILY_WATER_ML:
        raise ApiError(
            409,
            "water_limit",
            f"Daily water limit of {MAX_DAILY_WATER_ML // 1000} L reached — this would put you over it.",
            values={"max": MAX_DAILY_WATER_ML / 1000},
        )


@router.post("/quick", response_model=WaterQuickResponse)
@limiter.limit("10/minute;3/10 seconds")
async def add_water_from_reminder(request: Request, response: Response, payload: WaterQuickAdd):
    """The "+250 ml" on the water reminder. The one route that writes without a
    session: what it was sent is the permission, for one glass
    (services/water_link.py). It counts for the day it is tapped in. Sent twice,
    it answers the same and adds nothing."""
    glass = water_link.read(payload.token)
    if glass is None:
        raise ApiError(403, "invalid_request", "This link is not valid, or no longer is")
    supabase = get_supabase()
    user_id = glass.user_id
    day = await get_day_context(supabase, user_id)
    entries = await _day_entries(supabase, user_id, day["date"])
    total = sum(e["amount_ml"] for e in entries)
    if all(e["id"] != glass.entry_id for e in entries):
        if day["ended"]:
            raise ApiError(409, "day_ended", "Today has been ended — logging resumes at midnight")
        _refuse_a_flood(total + glass.amount_ml)
        row = {"id": glass.entry_id, "user_id": user_id, "amount_ml": glass.amount_ml, "log_date": day["date"].isoformat()}
        try:
            await run_in_threadpool(lambda: supabase.table("water_logs").insert(row).execute())
            total += glass.amount_ml
        except APIError as err:
            if err.code == "23503":  # the account is gone
                raise ApiError(403, "invalid_request", "This link is no longer valid") from err
            if err.code != "23505":  # there already: two taps at once, or it was yesterday's
                raise
            total = sum(e["amount_ml"] for e in await _day_entries(supabase, user_id, day["date"]))
    profile = await run_in_threadpool(
        lambda: supabase.table("profiles").select("daily_water_ml").eq("id", user_id).maybe_single().execute()
    )
    target = ((profile.data if profile else None) or {}).get("daily_water_ml", 3000)
    return {"total_ml": total, "target_ml": target}


@router.delete("/{entry_id}", status_code=204)
async def delete_water_entry(entry_id: str, user=Depends(get_current_user)):
    supabase = get_supabase()
    await run_in_threadpool(
        lambda: supabase.table("water_logs").delete().eq("id", entry_id).eq("user_id", user.id).execute()
    )
    return None
