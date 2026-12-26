"""What Ollie knows about somebody when they write to him: their day so far,
yesterday, the week, the weight and the training, as a few plain lines rather
than JSON. A model given a table reads the table out; given a short note about
a person, it talks to the person.

Pure: routers/coach.py reads the rows. No name, age, height or sex goes in: the
text is sent to an outside provider and the answer does not need them.
"""

from collections import Counter
from datetime import date, datetime, timedelta

_GOALS = {"cut": "lose weight", "bulk": "gain weight and muscle", "maintain": "keep their weight"}
_MOST_FOODS = 14


def _n(value) -> int:
    return round(float(value or 0))


def _name(raw) -> str:
    """A food's name is the user's own text: one line, no longer than a name."""
    return " ".join(str(raw or "").split())[:60]


def _day_of(log: dict) -> str:
    return str(log.get("log_date") or log.get("logged_at") or "")[:10]


def _local(stamp: str, now: datetime) -> datetime:
    at = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    return at.astimezone(now.tzinfo) if at.tzinfo else at


def _against(eaten: float, target: float, unit: str) -> str:
    if target <= 0:
        return f"{_n(eaten)} {unit}"
    left = _n(target) - _n(eaten)
    rest = f"{left} {unit} left" if left > 0 else "target reached" if left == 0 else f"{-left} {unit} over the target"
    return f"{rest} (had {_n(eaten)} of {_n(target)})"


def _food(log: dict, now: datetime, with_time: bool) -> str:
    parts = f"{_name(log.get('food_name'))} {_n(log.get('calories'))} kcal, {_n(log.get('protein'))} g protein"
    tag = log.get("workout_tag")
    if tag in ("pre_workout", "post_workout"):
        when = "before" if tag == "pre_workout" else "after"
        parts += f", eaten {when} training: {_n(log.get('fats'))} g fat, {_n(log.get('sugar'))} g sugar"
    if not with_time or not log.get("logged_at"):
        return parts
    return f"{_local(log['logged_at'], now):%H:%M} {parts}"


def _list(logs: list[dict], now: datetime, with_time: bool) -> str:
    shown = [_food(log, now, with_time) for log in logs[-_MOST_FOODS:]]
    more = len(logs) - len(shown)
    return "; ".join(shown) + (f"; and {more} earlier" if more else "")


def describe(
    *,
    now: datetime,
    profile: dict,
    target_calories: float,
    logs: list[dict],
    water: list[dict],
    weights: list[dict],
    sessions: list[dict],
    past_days: list[tuple[int, bool]],
    streak: int,
) -> str:
    """`now` is their own clock. `past_days`: (kcal, on target) for each logged
    day of the week before today."""
    today, yesterday = now.date().isoformat(), (now.date() - timedelta(days=1)).isoformat()
    logs = sorted(logs, key=lambda log: str(log.get("logged_at") or ""))
    eaten = [log for log in logs if _day_of(log) == today]
    before = [log for log in logs if _day_of(log) == yesterday]
    total = lambda rows, key: sum(float(row.get(key) or 0) for row in rows)  # noqa: E731

    lines = [f"Now: {now:%A}, {now:%H:%M} for them. Their goal: {_GOALS.get(profile.get('goal_type') or '', _GOALS['maintain'])}."]
    if eaten:
        lines.append(
            "Today so far: "
            + "; ".join(
                [
                    "calories: " + _against(total(eaten, "calories"), target_calories, "kcal"),
                    "protein: " + _against(total(eaten, "protein"), float(profile.get("daily_protein") or 0), "g"),
                    "carbs: " + _against(total(eaten, "carbs"), float(profile.get("daily_carbs") or 0), "g"),
                    "fat: " + _against(total(eaten, "fats"), float(profile.get("daily_fats") or 0), "g"),
                ]
            )
            + "."
        )
        lines.append(f"Eaten today: {_list(eaten, now, True)}.")
    else:
        lines.append(
            f"Today so far: no food logged yet (they may have eaten and not logged it). Target {_n(target_calories)} kcal, {_n(profile.get('daily_protein'))} g protein."
        )
    drunk = sum(float(row.get("amount_ml") or 0) for row in water if _day_of(row) == today)
    lines.append(f"Water today: {_against(drunk, float(profile.get('daily_water_ml') or 0), 'ml')}.")

    trained = {}
    for session in sessions:
        trained.setdefault(str(session.get("session_date"))[:10], session)
    if today in trained:
        name = _name(trained[today].get("name"))
        state = "finished" if trained[today].get("ended_at") else "under way"
        lines.append(f"Training today: {name or 'a workout'}, {state}.")
    if trained:
        lines.append(f"Trained on {len(trained)} of the last 7 days.")

    if before:
        lines.append(f"Yesterday: {_n(total(before, 'calories'))} kcal. {_list(before, now, False)}.")
    if past_days:
        average = _n(sum(kcal for kcal, _ in past_days) / len(past_days))
        lines.append(
            f"The week before today: {len(past_days)} days logged, {sum(on for _, on in past_days)} of them on target, {average} kcal a day on average. Streak: {streak} days."
        )

    weighed = sorted((_local(row["logged_at"], now).date().isoformat(), float(row["weight_kg"])) for row in weights if row.get("weight_kg"))
    if weighed:
        (first_day, first), (last_day, last) = weighed[0], weighed[-1]
        line = f"Weight: {last:g} kg, weighed {_ago(last_day, now.date())}"
        days = (date.fromisoformat(last_day) - date.fromisoformat(first_day)).days
        if days >= 7:
            line += f"; {last - first:+.1f} kg in {days} days"
        lines.append(line + ".")

    usual = Counter(_name(log.get("food_name")).lower() for log in logs)
    often = [name for name, times in usual.most_common(6) if times > 1 and name]
    if often:
        lines.append(f"Eats often: {', '.join(often)}.")
    return "\n".join(lines)


def _ago(day: str, today: date) -> str:
    days = (today - date.fromisoformat(day)).days
    return "today" if days <= 0 else "yesterday" if days == 1 else f"{days} days ago"
