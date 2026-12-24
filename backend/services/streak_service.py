"""The day streak: one rule for the server (GET /trends, the recap, the coach)
and the app (frontend/src/dashboard/streak.ts). tests/test_frontend_parity.py
holds the two together.

- A day counts when something was logged and its calories are within 10% of the
  target it had THEN (daily_calorie_summary keeps it): a new target does not
  rewrite the days before it.
- Today counts once it is on target. Until it is over it never breaks
  anything: at noon everybody is under their target.
- One missed day is bridged, not counted, if the last one bridged is at least
  a week away. It is worked out from the days, so there is nothing to store
  and every device agrees.

The history is as long as daily_calorie_summary's (summary_retention_days).
"""
from datetime import date, timedelta
from typing import Iterable, NamedTuple

ADHERENCE_TOLERANCE = 0.10
BRIDGE_EVERY_DAYS = 7

# date -> (calories, target)
Days = dict[date, tuple[float, float]]


class Streak(NamedTuple):
    days: int
    bridged: list[date]


def on_target(calories: float, target: float) -> bool:
    return calories > 0 and target > 0 and abs(calories - target) <= target * ADHERENCE_TOLERANCE


def days_from_summary(rows: Iterable[dict]) -> Days:
    """daily_calorie_summary's rows, keyed by day."""
    return {date.fromisoformat(str(row["date"])[:10]): (row["calories"] or 0, row["target"] or 0) for row in rows}


def current_streak(days: Days, today: date) -> Streak:
    if not days:
        return Streak(0, [])
    first = min(days)
    count = 1 if on_target(*days.get(today, (0, 0))) else 0
    bridged: list[date] = []
    missed: date | None = None  # bridged only if there is a good day before it
    last_missed: date | None = None
    day = today - timedelta(days=1)
    while day >= first:
        if on_target(*days.get(day, (0, 0))):
            count += 1
            if missed:
                bridged.append(missed)
                missed = None
        elif last_missed and (last_missed - day).days < BRIDGE_EVERY_DAYS:
            break
        else:
            missed = last_missed = day
        day -= timedelta(days=1)
    return Streak(count, bridged)
