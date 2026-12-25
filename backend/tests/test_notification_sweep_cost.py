"""What the sweep sends over a day, and what it reads to decide it.

A database that applies the filters (fake_postgrest), a clock run through the
day in the sweep's own steps, and a list of what went out and when.

The reads matter: 2026-10-01 it made ~434 requests an hour, day and night, 82%
of the project's traffic, most of it for people nothing could reach.
"""
from datetime import datetime, timedelta, timezone
from itertools import product
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from services import notification_scheduler as sched
from tests.fake_postgrest import FakePostgrest

TZ = ZoneInfo("Europe/Bucharest")
WEDNESDAY = datetime(2026, 7, 22, tzinfo=TZ)
SUNDAY = WEDNESDAY + timedelta(days=4)
OLLIES = {"food_nudge", "water_nudge", "discover_pick"}


def _prefs(user_id="u", **overrides):
    return {
        "user_id": user_id,
        "push_enabled": True,
        "language": "en",
        "quiet_hours_start": "22:00",
        "quiet_hours_end": "08:00",
        "daily_reminder_enabled": False,
        "reminder_mode": "fixed",
        "daily_reminder_time": "19:00",
        "reminder_interval_hours": 4,
        "last_daily_reminder_sent_at": None,
        "smart_nudges_enabled": True,
        "weekly_recap_enabled": True,
        "last_food_nudge_sent": None,
        "last_water_nudge_sent": None,
        "last_discover_pick_sent": None,
        "last_weekly_recap_sent": None,
        **overrides,
    }


class Life:
    """One database, one clock."""

    def __init__(self, monkeypatch, day, prefs, devices=None, **profile):
        self.day = day
        self.sent: list[tuple[str, str, str]] = []  # (user, "HH:MM", kind)
        self.payloads: list[dict] = []
        self.delivers = True
        self.now = day
        users = [p["user_id"] for p in prefs]
        self.db = FakePostgrest(
            {
                "notification_preferences": prefs,
                "push_subscriptions": [{"user_id": u} for u in (users if devices is None else devices)],
                "profiles": [{"id": u, "timezone": TZ.key, "daily_calories": 2000, "daily_water_ml": 3000, **profile} for u in users],
                "daily_logs": [],
                "water_logs": [],
                "daily_calorie_summary": [],
            }
        )

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return self.now.astimezone(tz)

        def send(user_id, payload, ttl=None):
            self.sent.append((user_id, self.now.strftime("%H:%M"), payload["tag"]))
            self.payloads.append(payload)
            return 1 if self.delivers else 0

        sched._reset_sweep_memory()
        monkeypatch.setattr(sched, "datetime", Clock)
        monkeypatch.setattr(sched, "local_now", lambda tz: self.now.astimezone(ZoneInfo(tz)))
        monkeypatch.setattr(sched, "get_settings", lambda: SimpleNamespace(vapid_configured=True))
        monkeypatch.setattr(sched, "send_to_user", send)
        monkeypatch.setattr(sched, "get_supabase", lambda: self.db)
        monkeypatch.setattr(sched.water_link, "make", lambda user_id: f"glass for {user_id}")

    def eat(self, clock, days_ago=0, calories=500, user="u"):
        at = self.day.replace(hour=int(clock[:2]), minute=int(clock[3:])) - timedelta(days=days_ago)
        self.db.tables["daily_logs"].append(
            {"user_id": user, "log_date": at.date().isoformat(), "logged_at": at.astimezone(timezone.utc).isoformat(), "calories": calories}
        )

    def drink(self, ml, days_ago=0):
        self.db.tables["water_logs"].append(
            {"user_id": "u", "amount_ml": ml, "log_date": (self.day - timedelta(days=days_ago)).date().isoformat()}
        )

    def tick(self, clock):
        self.now = self.day.replace(hour=int(clock[:2]), minute=int(clock[3:]))
        self.db.reads.clear()
        sched.check_and_send_notifications()
        return dict(self.db.reads)

    def through(self, start="00:00", end="23:58", restart=False):
        """The day, tick by tick. `restart`: the server forgets, every hour."""
        first, last = (int(t[:2]) * 60 + int(t[3:]) for t in (start, end))
        reads = 0
        for minute in range(first, last + 1, sched.CHECK_INTERVAL_MINUTES):
            if restart and minute % 60 == 0:
                sched._reset_sweep_memory()
            reads += sum(self.tick(f"{minute // 60:02}:{minute % 60:02}").values())
        return reads

    @property
    def kinds(self):
        return [(at, kind) for _, at, kind in self.sent]


@pytest.fixture
def life(monkeypatch):
    yield lambda day=WEDNESDAY, prefs=None, **kw: Life(monkeypatch, day, prefs or [_prefs()], **kw)
    sched._reset_sweep_memory()


def _regular(one):
    """Lunch at one, dinner at eight, water counted."""
    for n in range(1, 7):
        one.eat("13:00", n)
        one.eat("20:00", n)
        one.drink(2000, n)
    return one


# --- a day ------------------------------------------------------------------
def test_an_empty_day_is_asked_about_at_the_usual_lunch_time(life):
    one = _regular(life())
    one.through()
    assert one.kinds == [("13:30", "food_nudge"), ("15:00", "water_nudge")]


def test_a_day_that_is_written_down_brings_nothing(life):
    one = _regular(life())
    one.eat("12:30")
    one.eat("18:00", calories=900)
    one.drink(1500)
    one.through()
    assert one.kinds == []


def test_dinner_is_offered_when_there_is_room_for_one(life):
    one = _regular(life())
    one.eat("12:30")
    one.drink(1500)
    one.through(end="19:58")
    assert one.kinds == [("17:00", "discover_pick")]


def test_dinner_goes_by_a_trimmed_day(life):
    one = _regular(life(temp_calorie_override=700, temp_override_date=WEDNESDAY.date().isoformat()))
    one.eat("12:30")
    one.drink(1500)
    one.through(end="19:58")
    assert one.kinds == []


def test_whoever_stopped_writing_things_down_is_left_alone(life):
    one = life()
    one.through()
    assert one.kinds == []


def test_nobody_who_does_not_count_water_is_asked_about_it(life):
    one = life()
    for n in range(1, 7):
        one.eat("13:00", n)
    one.eat("12:50")
    one.through(end="16:58")
    assert one.kinds == []


def test_after_end_of_day_nothing_comes(life):
    one = _regular(life(prefs=[_prefs(daily_reminder_enabled=True)], day_ended_date=WEDNESDAY.date().isoformat()))
    one.through()
    assert one.kinds == []


def test_the_users_own_reminder_comes_on_the_minute_whatever_ollie_sent(life):
    one = _regular(life(prefs=[_prefs(daily_reminder_enabled=True, daily_reminder_time="15:30")]))
    one.through()
    assert ("15:30", "daily_reminder") in one.kinds
    assert len(one.kinds) == 2


def test_one_every_hour_is_what_was_asked_for(life):
    one = _regular(life(prefs=[_prefs(daily_reminder_enabled=True, reminder_mode="interval", reminder_interval_hours=1)]))
    one.through()
    own = [at for at, kind in one.kinds if kind == "daily_reminder"]
    assert own == [f"{hour:02}:00" for hour in range(8, 22)]
    assert "food_nudge" not in {kind for _, kind in one.kinds}
    assert len(one.kinds) - len(own) <= 1


def test_the_water_reminder_carries_a_glass(life):
    one = _regular(life(prefs=[_prefs(language="ro")]))
    one.eat("12:30")
    one.tick("15:00")
    (payload,) = one.payloads
    assert payload["actions"] == [{"action": "water", "title": "+250 ml"}, {"action": "open", "title": "Deschide"}]
    assert payload["water"]["token"] == "glass for u"
    assert "250 ml" in payload["water"]["added"] and "{total}" in payload["water"]["added"]


# --- Sunday -----------------------------------------------------------------
def _summary(one, *days):
    one.db.tables["daily_calorie_summary"] = [
        {"user_id": "u", "date": (one.day - timedelta(days=n)).date().isoformat(), "calories": calories, "target": target}
        for n, (calories, target) in enumerate(days)
    ]


def test_the_recap_judges_a_day_by_the_target_it_had(life):
    one = life(day=SUNDAY)
    _summary(one, (2000, 2000), (1500, 1500), (1500, 1500), (900, 2000))
    one.through("17:58", "18:10")
    assert one.kinds == [("18:00", "weekly_recap")]
    assert "3 of 4" in one.payloads[0]["body"]
    assert one.payloads[0]["url"] == "?view=weekly_recap"


def test_a_hard_week_is_not_counted_out_loud(life):
    one = life(day=SUNDAY)
    _summary(one, (3000, 2000), (3000, 2000), (3000, 2000), (2000, 2000))
    one.through("18:00", "18:02")
    assert not any(c.isdigit() for c in one.payloads[0]["body"])


def test_a_week_with_nothing_in_it_has_no_recap(life):
    one = life(day=SUNDAY)
    one.through()
    assert one.kinds == []


# --- never more than two, never at night, never twice -----------------------
SETTINGS = {
    "none of their own": {},
    "at seven": {"daily_reminder_enabled": True},
    "at three": {"daily_reminder_enabled": True, "daily_reminder_time": "15:00"},
}
HABITS = {"lunch and dinner": ("13:00", "20:00"), "all in the evening": ("21:40",), "early": ("07:20", "11:30"), "no habit": ()}


@pytest.mark.parametrize(
    "day, own, habit, today, restart",
    list(product([WEDNESDAY, SUNDAY], SETTINGS, HABITS, [(), ("12:00",), ("09:00", "19:30")], [False, True])),
)
def test_two_a_day_at_most(life, day, own, habit, today, restart):
    one = life(day=day, prefs=[_prefs(**SETTINGS[own])])
    for n in range(1, 7):
        for at in HABITS[habit]:
            one.eat(at, n)
        one.drink(500, n)
    if not HABITS[habit]:
        one.eat("10:00", 5)
    _summary(one, *[(2000, 2000)] * 5)
    for at in today:
        one.eat(at)
    one.through(restart=restart)

    kinds = [kind for _, kind in one.kinds]
    assert len(kinds) <= 2, one.kinds
    assert len(set(kinds)) == len(kinds), one.kinds
    assert all("08:00" <= at < "22:00" for at, _ in one.kinds)
    if own != "none of their own":
        assert "daily_reminder" in kinds
    if day is SUNDAY:
        assert "weekly_recap" in kinds


# --- failures ---------------------------------------------------------------
def test_a_failed_send_waits_half_an_hour(life):
    one = _regular(life())
    one.delivers = False
    one.through("13:30", "14:10")
    assert one.kinds == [("13:30", "food_nudge"), ("14:00", "food_nudge")]


def test_one_that_could_not_be_noted_is_not_sent_again(life, monkeypatch):
    def refuse(*_args):
        raise RuntimeError("the database is away")

    one = _regular(life())
    monkeypatch.setattr(sched, "_mark_sent", refuse)
    one.through("13:30", "14:58")
    assert one.kinds == [("13:30", "food_nudge")]


# --- reads ------------------------------------------------------------------
def test_people_without_a_device_cost_two_shared_reads(life):
    one = life(prefs=[_prefs("a"), _prefs("b")], devices=[])
    assert one.tick("15:00") == {"notification_preferences": 1, "push_subscriptions": 1}


def test_a_night_tick_reads_nobodys_logs(life):
    one = life(prefs=[_prefs("a"), _prefs("b"), _prefs("c")])
    assert one.tick("03:00") == {"notification_preferences": 1, "push_subscriptions": 1, "profiles": 1}


@pytest.mark.parametrize("own", SETTINGS)
@pytest.mark.parametrize("today", [(), ("12:00",)])
def test_a_whole_day_adds_a_handful_of_reads(life, own, today):
    one = _regular(life(prefs=[_prefs(**SETTINGS[own])]))
    for at in today:
        one.eat(at)
    shared = 3 * 24 * 60 // sched.CHECK_INTERVAL_MINUTES
    assert one.through() - shared <= 12
