from datetime import date

from services.trends_service import compute_trends

TODAY = date(2026, 7, 23)


def _log(log_date: str, calories: float, protein=0.0, carbs=0.0, fats=0.0):
    return {
        "log_date": log_date,
        "calories": calories,
        "protein": protein,
        "carbs": carbs,
        "fats": fats,
    }


def _water(log_date: str, amount_ml: int):
    return {"log_date": log_date, "amount_ml": amount_ml}


def test_empty_window_has_no_streak_and_zeroed_days():
    result = compute_trends([], [], [], retention_days=7, target_calories=2000, today=TODAY)
    assert len(result.days) == 7
    assert result.streak == 0
    assert all(d.calories == 0 and not d.adherent for d in result.days)
    # Oldest first, today last — and every date is unique by construction.
    assert result.days[0].date == "2026-07-17"
    assert result.days[-1].date == "2026-07-23"
    assert len({d.date for d in result.days}) == 7


def test_day_within_tolerance_is_adherent():
    logs = [_log("2026-07-22", 2050)]  # 2.5% over a 2000 target — within ±10%
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.adherent is True
    assert day.calories == 2050


def test_day_outside_tolerance_is_not_adherent():
    logs = [_log("2026-07-22", 2500)]  # 25% over — outside ±10%
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.adherent is False


def test_multiple_logs_same_date_are_summed():
    logs = [
        _log("2026-07-22", 800, protein=50),
        _log("2026-07-22", 700, protein=40),
        _log("2026-07-22", 500, protein=30),
    ]
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.calories == 2000
    assert day.protein == 120


def test_streak_counts_consecutive_adherent_days_ending_today():
    logs = [
        _log("2026-07-21", 2000),
        _log("2026-07-22", 2000),
        _log("2026-07-23", 2000),  # today, adherent
    ]
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY)
    assert result.streak == 3


def test_today_with_no_logs_yet_does_not_zero_an_intact_streak():
    """Today isn't over yet — 'nothing logged so far' must never read as a
    broken streak, only a bad day *already logged* should."""
    logs = [
        _log("2026-07-21", 2000),
        _log("2026-07-22", 2000),
        # nothing for today (07-23) yet
    ]
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY)
    assert result.streak == 2


def test_the_streak_reaches_past_the_window_through_the_summary():
    logs = [_log(f"2026-07-{d}", 2000) for d in range(17, 23)]
    summary = [{"date": f"2026-07-{d:02}", "calories": 1500, "target": 1500} for d in range(1, 17)]
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2000, today=TODAY, summary_rows=summary)
    assert result.streak == 22


def test_a_past_day_keeps_the_target_it_had_and_today_has_the_new_one():
    logs = [_log("2026-07-22", 2000), _log("2026-07-23", 2000)]
    summary = [{"date": d, "calories": 2000, "target": 2000} for d in ("2026-07-22", "2026-07-23")]
    result = compute_trends(logs, [], [], retention_days=7, target_calories=2600, today=TODAY, summary_rows=summary)
    assert [d.adherent for d in result.days[-2:]] == [True, False]
    assert result.streak == 1


def test_water_is_grouped_per_calendar_date():
    water = [_water("2026-07-22", 250), _water("2026-07-22", 500)]
    result = compute_trends([], water, [], retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.water_ml == 750


def test_weight_is_matched_by_calendar_date_and_latest_wins():
    logs = [_log("2026-07-22", 2000)]
    weight = [
        {"weight_kg": 80.5, "logged_at": "2026-07-22T07:00:00+00:00"},
        {"weight_kg": 80.2, "logged_at": "2026-07-22T20:00:00+00:00"},  # later same day — should win
    ]
    result = compute_trends(logs, [], weight, retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.weight_kg == 80.2


def test_z_suffixed_weight_timestamps_parse_the_same_as_offset_timestamps():
    logs = [_log("2026-07-22", 1000)]
    weight = [{"weight_kg": 79.0, "logged_at": "2026-07-22T12:00:00Z"}]
    result = compute_trends(logs, [], weight, retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.weight_kg == 79.0


def test_workout_calories_are_summed_per_calendar_date():
    sessions = [
        {"session_date": "2026-07-22", "calories_burned": 250},
        {"session_date": "2026-07-22", "calories_burned": 100},  # two sessions same day
    ]
    result = compute_trends([], [], [], sessions, retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    other_day = next(d for d in result.days if d.date == "2026-07-21")
    assert day.calories_burned == 350
    assert other_day.calories_burned == 0.0


def test_workout_calories_never_affect_adherence():
    # A day whose food intake is way over target must NOT be pulled back
    # into "adherent" by a large logged workout burn — calories_burned is
    # display-only (see CLAUDE.md's Workout Diary section).
    logs = [_log("2026-07-22", 4000)]
    sessions = [{"session_date": "2026-07-22", "calories_burned": 2000}]
    result = compute_trends(logs, [], [], sessions, retention_days=7, target_calories=2000, today=TODAY)
    day = next(d for d in result.days if d.date == "2026-07-22")
    assert day.adherent is False
    assert day.calories == 4000
    assert day.calories_burned == 2000
