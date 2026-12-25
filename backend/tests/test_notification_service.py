from datetime import date, datetime, time, timedelta

import pytest

from services.notification_service import (
    in_quiet_hours,
    left_for_ollie,
    meal_due,
    parse_hhmm,
    should_send_daily_reminder,
    should_send_weekly_recap,
    usual_meals,
)

# A Wednesday, deliberately not the recap's own Sunday — weekly-recap tests
# override this with a real Sunday instant instead.
WEDNESDAY_EVENING = datetime(2026, 7, 22, 20, 0)  # 20:00 local
SUNDAY_EVENING = datetime(2026, 7, 26, 19, 0)  # 19:00 local, a real Sunday


def test_parse_hhmm_valid():
    assert parse_hhmm("19:30", time(0, 0)) == time(19, 30)


def test_parse_hhmm_falls_back_on_malformed_input():
    assert parse_hhmm("not-a-time", time(9, 15)) == time(9, 15)
    assert parse_hhmm(None, time(9, 15)) == time(9, 15)


def test_in_quiet_hours_normal_window():
    start, end = time(9, 0), time(17, 0)
    assert in_quiet_hours(time(12, 0), start, end) is True
    assert in_quiet_hours(time(8, 59), start, end) is False
    assert in_quiet_hours(time(17, 0), start, end) is False  # end is exclusive


def test_in_quiet_hours_wraps_midnight():
    start, end = time(22, 0), time(8, 0)
    assert in_quiet_hours(time(23, 30), start, end) is True
    assert in_quiet_hours(time(3, 0), start, end) is True
    assert in_quiet_hours(time(12, 0), start, end) is False


def test_in_quiet_hours_equal_bounds_means_never():
    assert in_quiet_hours(time(22, 0), time(22, 0), time(22, 0)) is False


def _daily_reminder(**overrides):
    args = dict(
        enabled=True,
        mode="fixed",
        reminder_time=time(19, 0),
        interval_hours=4,
        now=WEDNESDAY_EVENING,
        quiet_start=time(22, 0),
        quiet_end=time(8, 0),
        last_sent_at=None,
    )
    args.update(overrides)
    return should_send_daily_reminder(**args)


def test_daily_reminder_fixed_fires_once_past_its_time():
    assert _daily_reminder() is True


def test_daily_reminder_fixed_does_not_fire_twice_same_day():
    assert _daily_reminder(last_sent_at=WEDNESDAY_EVENING.replace(hour=19, minute=1)) is False


def test_daily_reminder_fixed_fires_again_a_new_day_after_the_reminder_time():
    yesterday_send = WEDNESDAY_EVENING.replace(hour=19, minute=1) - timedelta(days=1)
    assert _daily_reminder(last_sent_at=yesterday_send) is True


def test_daily_reminder_fixed_waits_for_its_own_time():
    assert _daily_reminder(now=WEDNESDAY_EVENING.replace(hour=10)) is False


def test_daily_reminder_suppressed_during_quiet_hours():
    # Reminder time itself sits inside the quiet-hours window here.
    assert _daily_reminder(now=WEDNESDAY_EVENING.replace(hour=22, minute=30)) is False


def test_daily_reminder_interval_fires_immediately_if_never_sent():
    assert _daily_reminder(mode="interval", interval_hours=4, last_sent_at=None) is True


def test_daily_reminder_interval_waits_out_the_full_interval():
    just_under = WEDNESDAY_EVENING - timedelta(hours=3, minutes=59)
    assert _daily_reminder(mode="interval", interval_hours=4, last_sent_at=just_under) is False


def test_daily_reminder_interval_fires_once_elapsed():
    exactly_elapsed = WEDNESDAY_EVENING - timedelta(hours=4)
    assert _daily_reminder(mode="interval", interval_hours=4, last_sent_at=exactly_elapsed) is True


def test_daily_reminder_interval_suppressed_during_quiet_hours_even_if_elapsed():
    long_ago = WEDNESDAY_EVENING - timedelta(hours=10)
    assert _daily_reminder(mode="interval", interval_hours=4, now=WEDNESDAY_EVENING.replace(hour=23), last_sent_at=long_ago) is False


def test_daily_reminder_disabled_never_fires_regardless_of_mode():
    assert _daily_reminder(enabled=False) is False
    assert _daily_reminder(enabled=False, mode="interval", last_sent_at=None) is False


TODAY = date(2026, 7, 22)
QUIET = (time(22, 0), time(8, 0))


def _week(*times, calories=500):
    """The same meals on each of the last days: one list of "HH:MM" a day."""
    return [
        (datetime.combine(TODAY - timedelta(days=n), time.fromisoformat(at)), TODAY - timedelta(days=n), calories)
        for n, day in enumerate(times, 1)
        for at in day
    ]


def _at(clock):
    return datetime.combine(TODAY, time.fromisoformat(clock))


def test_a_usual_meal_is_the_median_of_its_times():
    meals = usual_meals(_week(["08:00", "13:00"], ["08:20", "12:40"], ["08:10", "13:30"]))
    assert [(m.kind, m.due) for m in meals] == [("food_morning", 8 * 60 + 40), ("food_midday", 13 * 60 + 30)]


def test_whoever_writes_the_day_down_in_the_evening_is_not_asked_about_lunch():
    """Taken from real use: everything at once, between eight and eleven."""
    meals = usual_meals(_week(["21:32", "21:33"], ["13:35"], ["22:51", "22:53"], ["19:57", "19:59"], ["21:43", "21:55"], ["14:03"]))
    assert [m.kind for m in meals] == ["food_evening"]
    assert meal_due(meals, _at("14:30"), *QUIET, None) is None
    due = meal_due(meals, _at("21:45"), *QUIET, None)  # before the quiet hours, not in them
    assert due and due.since <= 19 * 60 + 57


def test_a_time_needs_three_days():
    assert usual_meals(_week(["13:00"], ["13:00"])) == []


def test_a_snack_does_not_pass_for_the_meal():
    dinner = _week(["20:00"], ["20:00"], ["20:00"], calories=700)
    snack = _week(["16:30"], ["16:30"], ["16:30"], calories=100)
    assert usual_meals(snack + dinner)[0].due == 20 * 60 + 30


def test_what_was_written_down_a_day_late_says_nothing_about_when():
    late = [(at + timedelta(days=1), day, calories) for at, day, calories in _week(["09:00"], ["09:00"], ["09:00"])]
    assert usual_meals(late) == []


@pytest.mark.parametrize("clock, asked", [("13:29", False), ("13:30", True), ("14:59", True), ("15:00", False)])
def test_a_meal_is_asked_about_half_an_hour_late_and_not_for_long(clock, asked):
    meals = usual_meals(_week(["13:00"], ["13:00"], ["13:00"]))
    assert bool(meal_due(meals, _at(clock), *QUIET, None)) is asked


def test_a_meal_next_to_the_users_own_reminder_is_left_to_it():
    meals = usual_meals(_week(["19:00"], ["19:00"], ["19:00"]))
    assert meal_due(meals, _at("19:30"), *QUIET, time(21, 0)) is None
    assert meal_due(meals, _at("19:30"), *QUIET, time(9, 0))


@pytest.mark.parametrize(
    "usual, quiet, asked_at",
    [
        ("22:50", ("22:00", "08:00"), "21:45"),
        ("07:15", ("22:00", "08:00"), "08:00"),  # when they end
        ("05:00", ("22:00", "08:00"), None),
        ("23:50", ("00:00", "08:00"), "23:45"),
        ("23:50", ("00:00", "00:00"), "23:45"),  # none set
        ("23:50", ("01:00", "09:00"), "23:45"),
        ("20:45", ("21:00", "09:00"), "20:45"),
    ],
)
def test_the_quiet_hours_move_a_meal_or_drop_it(usual, quiet, asked_at):
    meals = usual_meals(_week([usual], [usual], [usual]))
    start, end = (time.fromisoformat(t) for t in quiet)
    asked = [m for m in range(1440) if meal_due(meals, _at("00:00") + timedelta(minutes=m), start, end, None)]
    assert (f"{asked[0] // 60:02}:{asked[0] % 60:02}" if asked else None) == asked_at
    assert not [m for m in asked if in_quiet_hours(time(m // 60, m % 60), start, end)]


def test_ollie_has_what_the_users_own_reminders_leave():
    assert left_for_ollie(own_reminder=False, recap=False, sent=0) == 2
    assert left_for_ollie(own_reminder=True, recap=False, sent=0) == 1
    assert left_for_ollie(own_reminder=True, recap=False, sent=1) == 0
    assert left_for_ollie(own_reminder=True, recap=True, sent=2) == 0


def test_weekly_recap_only_fires_sunday_evening():
    assert (
        should_send_weekly_recap(
            enabled=True, now=SUNDAY_EVENING, quiet_start=time(22, 0), quiet_end=time(8, 0), already_sent_today=False
        )
        is True
    )
    assert (
        should_send_weekly_recap(
            enabled=True, now=WEDNESDAY_EVENING, quiet_start=time(22, 0), quiet_end=time(8, 0), already_sent_today=False
        )
        is False
    )


def test_weekly_recap_respects_disabled_and_already_sent():
    assert (
        should_send_weekly_recap(
            enabled=False, now=SUNDAY_EVENING, quiet_start=time(22, 0), quiet_end=time(8, 0), already_sent_today=False
        )
        is False
    )
    assert (
        should_send_weekly_recap(
            enabled=True, now=SUNDAY_EVENING, quiet_start=time(22, 0), quiet_end=time(8, 0), already_sent_today=True
        )
        is False
    )
