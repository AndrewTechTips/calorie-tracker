"""The day streak's one rule. The app's half runs the cases of
test_frontend_parity.py; here is what they should come to, by hand."""
from datetime import date, timedelta

import pytest

from services.streak_service import current_streak

START = date(2026, 1, 1)
EATEN = {"g": 2000, "o": 2300, "u": 700}


def _streak(case: str):
    """One letter a day, the last is today: g on target, o over, u under,
    . nothing logged."""
    days = {START + timedelta(days=i): (EATEN[c], 2000) for i, c in enumerate(case) if c != "."}
    return current_streak(days, START + timedelta(days=len(case) - 1))


@pytest.mark.parametrize(
    "case, expected",
    [
        (".", 0),
        ("ggg.", 3),
        ("gggg", 4),
        ("gggu", 3),  # breakfast does not end it
        ("gggo", 3),  # nor does dinner, until the day is over
        ("gg.g.", 3),  # one missed day is bridged, not counted
        ("ggog.", 3),  # off target or not logged, the same
        ("ggg..", 3),  # the morning after the missed day, too
        ("gg..g", 1),  # two in a row are not
        ("gg.ggggg.g", 6),  # nor two in one week
        ("gg.gggggg.g", 9),  # one a week is fine
        ("." * 5 + "gg", 2),
        ("g" * 90, 90),
    ],
)
def test_the_streak(case, expected):
    assert _streak(case).days == expected


def test_only_a_day_with_the_streak_going_on_before_it_is_bridged():
    assert _streak("gg.g").bridged == [START + timedelta(days=2)]
    assert _streak(".ggg").bridged == []
    assert _streak("..gg").bridged == []


def test_a_day_out_of_reach_changes_nothing():
    """Tomorrow, in a timezone ahead of the user's."""
    days = {START: (2000, 2000), START + timedelta(days=1): (2000, 2000), START + timedelta(days=2): (9000, 2000)}
    assert current_streak(days, START + timedelta(days=1)).days == 2
