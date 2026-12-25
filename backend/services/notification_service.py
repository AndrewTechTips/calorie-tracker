"""When a reminder is due: the rules alone, with no database and no clock of
their own. services/notification_scheduler.py runs them every two minutes.

What the user set (the daily reminder, the Sunday recap) comes when they said.
What Ollie adds on his own (a meal, water, dinner) comes only when there is
something to be reminded of, and only while the day has fewer than MOST_A_DAY,
counting theirs. Nobody is told what they missed.
"""
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta
from statistics import median
from typing import NamedTuple

MOST_A_DAY = 2
# Ollie waits this long after anything else that was sent.
APART = timedelta(minutes=45)

# A meal is missed this long after the time it is usually written down.
MEAL_GRACE = 30
# And it is this much too late to say so.
MEAL_WINDOW = 90
# A meal written down this much before its usual time is still that meal.
MEAL_EARLY = 120
# A usual time needs this many of the last seven days.
USUAL_MIN_DAYS = 3
# Until there is one: early afternoon, if the day is still empty.
FIRST_MEAL = 14 * 60
# Nothing about food this close to the user's own reminder, which is about it.
NEAR_OWN = 120

# Half the day's water by three o'clock is on pace; nobody is sent to drink
# two glasses before bed.
WATER_FROM_HOUR, WATER_TO_HOUR = 15, 20
WATER_ON_PACE = 0.5

# Early enough to plan dinner, late enough to know what is left for it.
DINNER_FROM_HOUR, DINNER_TO_HOUR = 17, 20
DINNER_MIN_CALORIES = 300
DINNER_LOGGED_FROM_HOUR = 16

RECAP_WEEKDAY = 6  # Sunday, as date.weekday() counts
RECAP_HOUR = 18


def parse_hhmm(value: str, default: time) -> time:
    """Parses a "HH:MM" string (notification_preferences.daily_reminder_time /
    quiet_hours_start/end — validated at the API boundary by
    models.py::HHMM_PATTERN, but re-validated defensively here too since this
    also reads straight back out of the DB) into a time object. Falls back to
    `default` on anything malformed rather than raising — one bad row should
    never take down the whole scheduler sweep for every other user."""
    try:
        hours, minutes = value.split(":")
        return time(int(hours), int(minutes))
    except (ValueError, AttributeError):
        return default


def in_quiet_hours(now: time, start: time, end: time) -> bool:
    """Whether `now` falls inside the [start, end) quiet-hours window. Handles
    the common case of a window that wraps past midnight (e.g. 22:00 ->
    08:00): when start > end, "inside" means now >= start OR now < end,
    rather than the impossible start <= now < end. start == end is treated as
    "quiet hours off" (a zero-width window would otherwise wrap to mean
    "always", which is never what a user setting equal start/end intends)."""
    if start == end:
        return False
    if start < end:
        return start <= now < end
    return now >= start or now < end


def should_send_daily_reminder(
    *,
    enabled: bool,
    mode: str,
    reminder_time: time,
    interval_hours: int,
    now: datetime,
    quiet_start: time,
    quiet_end: time,
    last_sent_at: datetime | None,
) -> bool:
    """The user's own: it comes when they said, whatever is written down.

    Two modes (notification_preferences.reminder_mode):
      - "fixed": once a day, at `reminder_time` local, same as the original
        single-reminder design.
      - "interval": repeats every `interval_hours`, no fixed clock time —
        fires as soon as that much time has elapsed since the last send.

    `now` and `last_sent_at` must already share the same tzinfo/awareness —
    this function only ever compares them to each other, it never assumes a
    particular zone itself (services/notification_scheduler.py normalizes
    the stored UTC timestamp to the user's own local tz before calling
    this, so plain date/time comparisons below are safe)."""
    if not enabled:
        return False
    if in_quiet_hours(now.time(), quiet_start, quiet_end):
        return False

    if mode == "interval":
        if last_sent_at is None:
            return True
        return now - last_sent_at >= timedelta(hours=interval_hours)

    # "fixed" (the default, and the safe fallback for any unrecognized value)
    if now.time() < reminder_time:
        return False
    return last_sent_at is None or last_sent_at.date() != now.date()


def _minutes(at: time) -> int:
    return at.hour * 60 + at.minute


def _clock(minutes: float) -> time:
    return time(int(minutes) // 60, int(minutes) % 60)


class Meal(NamedTuple):
    """One a day can be reminded of. Minutes since midnight."""

    kind: str  # notification_copy's: when in the day it is
    due: int
    since: int  # anything written down from here on is this meal


# Where one meal ends and the next begins. Before four in the morning belongs
# to none of them.
_PARTS = (("food_morning", 4 * 60, 11 * 60), ("food_midday", 11 * 60, 16 * 60), ("food_evening", 16 * 60, 24 * 60))
ANY_MEAL = Meal("food_midday", FIRST_MEAL, 0)


def usual_meals(logs: Iterable[tuple[datetime, date, float]]) -> list[Meal]:
    """When this person writes their meals down: (when, for which day,
    calories), when in their own time. Many write the whole day down at once,
    in the evening; they have one time, and are not asked about lunch.

    A day's time for a part of it is that of its biggest entry, so that a snack
    does not pass for the meal. One written down on a later day says nothing."""
    days: dict[str, dict[date, tuple[float, int]]] = {kind: {} for kind, _, _ in _PARTS}
    for at, day, calories in logs:
        if at.date() != day:
            continue
        minutes = _minutes(at.time())
        for kind, start, end in _PARTS:
            if start <= minutes < end:
                days[kind][day] = max(days[kind].get(day, (-1.0, 0)), (calories, minutes))
    meals = []
    for kind, _, _ in _PARTS:
        times = [minutes for _, minutes in days[kind].values()]
        if len(times) >= USUAL_MIN_DAYS:
            usual = int(median(times))
            meals.append(Meal(kind, usual + MEAL_GRACE, max(min(*times, usual - MEAL_EARLY), 0)))
    return meals


def meal_due(meals: list[Meal], now: datetime, quiet_start: time, quiet_end: time, own_reminder: time | None) -> Meal | None:
    """The meal to ask about now, should nothing be written down for it."""
    if in_quiet_hours(now.time(), quiet_start, quiet_end):
        return None
    minute = _minutes(now.time())
    for meal in reversed(meals):
        due = meal.due
        # One due in the quiet hours is asked about just before they start.
        # If they started long before, it waits for them to end, or is not.
        before_quiet = (_minutes(quiet_start) or 1440) - 15
        if in_quiet_hours(_clock(due % 1440), quiet_start, quiet_end) and 0 <= due - before_quiet <= MEAL_WINDOW + MEAL_GRACE:
            due = before_quiet
        due = min(due, 1440 - 15)
        if own_reminder and abs(due - _minutes(own_reminder)) < NEAR_OWN:
            continue
        if due <= minute < due + MEAL_WINDOW:
            return meal._replace(due=due)
    return None


def water_due(now: datetime, quiet_start: time, quiet_end: time) -> bool:
    return WATER_FROM_HOUR <= now.hour < WATER_TO_HOUR and not in_quiet_hours(now.time(), quiet_start, quiet_end)


def dinner_due(now: datetime, quiet_start: time, quiet_end: time) -> bool:
    return DINNER_FROM_HOUR <= now.hour < DINNER_TO_HOUR and not in_quiet_hours(now.time(), quiet_start, quiet_end)


def left_for_ollie(*, own_reminder: bool, recap: bool, sent: int) -> int:
    """How many more he may send today. The user's own reminder counts once,
    however often they asked for it, and before it has come."""
    return max(MOST_A_DAY - own_reminder - recap - sent, 0)


def should_send_weekly_recap(
    *, enabled: bool, now: datetime, quiet_start: time, quiet_end: time, already_sent_today: bool
) -> bool:
    if not enabled or already_sent_today:
        return False
    if now.weekday() != RECAP_WEEKDAY or now.hour < RECAP_HOUR:
        return False
    return not in_quiet_hours(now.time(), quiet_start, quiet_end)
