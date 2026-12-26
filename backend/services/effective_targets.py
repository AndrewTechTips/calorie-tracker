"""One tiny helper, shared by every backend read of "this user's calorie
goal FOR TODAY", so the "Trim tomorrow" one-day override
(profiles.temp_calorie_override / temp_override_date — see sql/schema.sql and
routers/coach.py's POST /coach/damage-control/trim-tomorrow) is honoured
identically everywhere instead of each call site reimplementing the check.

Looking back at a day is judged_target's: "Trim tomorrow" is an offer, so a day
that had one is good on either of the two targets. Whoever takes the app's
advice must not lose the streak, or one of Ollie's hearts, for it.

Pure and Supabase-free (takes an already-fetched profile dict + a date), so
it's unit-tested alongside the deterministic Damage Control math in
tests/test_damage_control_service.py.
"""

from datetime import date

DEFAULT_DAILY_CALORIES = 2200.0


def effective_calorie_target(profile: dict | None, local_today: date) -> float:
    """The calorie target to show/measure against for `local_today`.

    Returns profiles.temp_calorie_override IFF profiles.temp_override_date is
    exactly `local_today` (the override was set, by "Trim tomorrow", for this
    specific day and hasn't lapsed). Otherwise the normal
    profiles.daily_calories, falling back to DEFAULT_DAILY_CALORIES when the
    profile row or the column is missing (a not-yet-migrated project, or a
    brand-new row mid-self-heal — same defensive default the routers already
    use inline today).
    """
    trimmed = trimmed_target(profile, local_today)
    return usual_target(profile) if trimmed is None else trimmed


def usual_target(profile: dict | None) -> float:
    return float((profile or {}).get("daily_calories") or DEFAULT_DAILY_CALORIES)


def trimmed_target(profile: dict | None, day: date) -> float | None:
    """What "Trim tomorrow" made of `day`'s target; None if it is not its day."""
    profile = profile or {}
    trimmed, on = profile.get("temp_calorie_override"), profile.get("temp_override_date")
    # A date (rare) or an ISO string, as Supabase sends it.
    return float(trimmed) if trimmed is not None and on is not None and str(on)[:10] == day.isoformat() else None


def judged_target(usual: float, trimmed: float | None, calories: float) -> float:
    """The target a day is held to: of the two, the one it came nearer to, each
    measured against itself. The same rule is in the database
    (sync_daily_calorie_summary_for, sql/migrations/0006) and in the app
    (targetOn in frontend/src/dashboard/streak.ts)."""
    if trimmed is None or abs(calories - trimmed) * usual >= abs(calories - usual) * trimmed:
        return usual
    return trimmed
