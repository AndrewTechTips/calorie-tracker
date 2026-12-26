from fastapi import APIRouter, Depends, Request, Response

from auth import get_current_user, rate_limit_key
from database import get_supabase
from models import PetStateResponse, WardrobeUpdate
from rate_limit import limiter
from services import pet_service
from services.db_tolerance import write_tolerant
from services.wardrobe import owned_things, worn_things

router = APIRouter(prefix="/pet", tags=["pet"])


def _answer(state: dict) -> dict:
    hearts = state["hearts"]
    # Before migration 0007 there is nowhere to keep his clothes: said as null,
    # not as an empty wardrobe, and the app goes on with its own copy.
    owned = owned_things(state["owned"]) if state.get("owned") is not None else None
    return {
        "hearts": hearts,
        "mood": pet_service.mood_for_hearts(hearts),
        "max_hearts": pet_service.MAX_HEARTS,
        "owned": owned,
        "worn": worn_things(state.get("worn"), owned) if owned is not None else None,
    }


@router.get("/state", response_model=PetStateResponse)
async def get_pet_state(user=Depends(get_current_user)):
    """Ollie's persistent health, and his clothes. `hearts` is read-only from the
    frontend's perspective — it's only ever written by services/pet_scheduler.py's
    daily sweep, judged against this user's own real daily_logs/water_logs, never
    by a direct client write. Hunger/hydration meters aren't served here at
    all: the frontend computes those live from data it already has loaded
    (today's calories vs. target, today's water total vs. target) — see
    CLAUDE.md's Ollie section for why."""
    return _answer(await pet_service.get_or_create_pet_state(get_supabase(), user.id))


@router.put("/wardrobe", response_model=PetStateResponse)
@limiter.limit("30/minute;8/10 seconds", key_func=rate_limit_key)
async def update_wardrobe(request: Request, response: Response, payload: WardrobeUpdate, user=Depends(get_current_user)):
    """What he has and what he has on. What was once earned stays his: `owned`
    is added to, never taken from, so a device that knows less (or nothing yet)
    cannot empty the wardrobe."""
    supabase = get_supabase()
    state = await pet_service.get_or_create_pet_state(supabase, user.id)
    owned = owned_things([*(state.get("owned") or []), *payload.owned])
    changes = {"owned": owned, "worn": worn_things(payload.worn.model_dump(), owned)}
    if state.get("owned") is not None:
        await write_tolerant(lambda data: supabase.table("pet_state").update(data).eq("user_id", user.id).execute(), changes)
        state = {**state, **changes}
    return _answer(state)
