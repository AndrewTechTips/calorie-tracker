"""GET /bootstrap — everything the dashboard needs to first paint, in one
request (UPGRADE_PLAN.md Phase 2.5, finding P5).

Boot used to be seven requests: /targets, /logs, /water/today, /meals, /day,
/pet/state and /routines/weekly-plan. Each paid its own round trip and its
own token check against Supabase Auth (get_current_user verifies the JWT on
every request), so on a phone network the dashboard waited for the slowest
of seven. This is one round trip and one token check.

It COMPOSES the existing handlers rather than re-implementing them. Each
slice is exactly what its own route returns — same queries, same self-heals
(the missing-profile insert, the lazy pet_state row), same per-user filters —
so the two can never drift apart, and the individual routes stay in place for
everything that refreshes one slice after boot.

Slices fail independently, like the frontend's Promise.allSettled did: a
slice that raises, or returns something its own response model rejects, is
null in the response and named in `failed`, and the rest are still served.
That is why every slice is validated here, one at a time, before the
response model sees it: validating the whole response at once would turn one
bad row into a 500 for all seven.
"""

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import TypeAdapter, ValidationError

from auth import get_current_user
from models import BootstrapResponse, BOOTSTRAP_SLICE_MODELS
from routers.day import get_day_state
from routers.logs import list_logs
from routers.meals import list_saved_meals
from routers.pet import get_pet_state
from routers.routines import get_weekly_plan
from routers.targets import get_targets
from routers.water import get_today_water

logger = logging.getLogger("bootstrap")

router = APIRouter(tags=["bootstrap"])

_ADAPTERS = {name: TypeAdapter(model) for name, model in BOOTSTRAP_SLICE_MODELS.items()}


def _loaders(user) -> dict[str, Any]:
    return {
        "targets": get_targets(user=user),
        "logs": list_logs(days=None, user=user),
        "water": get_today_water(user=user),
        "saved_meals": list_saved_meals(user=user),
        "day": get_day_state(user=user),
        "pet": get_pet_state(user=user),
        # 503 on a project that has not run the routines migration; the
        # frontend treats a missing plan as "no plan", same as before.
        "weekly_plan": get_weekly_plan(user=user),
    }


@router.get("/bootstrap", response_model=BootstrapResponse)
async def bootstrap(user=Depends(get_current_user)):
    loaders = _loaders(user)
    results = await asyncio.gather(*loaders.values(), return_exceptions=True)

    body: dict[str, Any] = {"failed": []}
    for name, result in zip(loaders, results):
        if isinstance(result, BaseException):
            if not isinstance(result, Exception):
                raise result  # cancellation and the like are not a slice failure
            logger.warning("bootstrap slice %s failed for %s: %r", name, user.id, result)
            body[name] = None
            body["failed"].append(name)
            continue
        try:
            body[name] = _ADAPTERS[name].validate_python(result)
        except ValidationError as exc:
            logger.error("bootstrap slice %s invalid for %s: %s", name, user.id, exc)
            body[name] = None
            body["failed"].append(name)
    return body
