"""Frontend <-> backend parity for the math that exists twice.

The day streak (services/streak_service.py vs frontend/src/dashboard/streak.ts),
cardio pricing (services/cardio_service.py vs frontend/src/train/cardioMath.ts)
and target calculation (services/analytics_service.py's Mifflin-St Jeor
constants vs frontend/src/lib/nutritionMath.ts's calculateTargets) are written once
per language and kept in step by hand. Nothing tied them together, so a
changed constant on one side would make the live cardio estimate in the form
disagree with the figure the server stores, or the Settings calculator
disagree with the adaptive-goal engine — silently.

tests/data/frontend_parity.json holds the expected outputs, GENERATED from
the backend by this file. Two tests guard it from both sides:
  * here: the backend must still produce exactly what the fixture says
    (so the fixture cannot go stale);
  * frontend/tests/parity.test.ts: the JavaScript must produce the same.

To regenerate after a deliberate change to either formula:
    REGENERATE_FRONTEND_PARITY=1 pytest tests/test_frontend_parity.py
then update the JavaScript until frontend `npm test` passes too.
"""
import json
import math
import os
from datetime import date, timedelta
from pathlib import Path

from services import analytics_service, cardio_service, effective_targets, streak_service

FIXTURE = Path(__file__).parent / "data" / "frontend_parity.json"

# Machines the cardio form actually offers. An unknown machine is priced from
# workout_service's flat MET table on the server but is not reachable from the
# form, so it is deliberately not a parity case.
CARDIO_CASES = [
    ("treadmill", {"speed_kmh": 5, "incline_percent": 0}, 80, 30),
    ("treadmill", {"speed_kmh": 5.5, "incline_percent": 10}, 80, 30),
    ("treadmill", {"speed_kmh": 10, "incline_percent": 1}, 70, 25),
    ("treadmill", {"speed_kmh": 16, "incline_percent": 0}, 90, 20),
    ("treadmill", {"speed_kmh": 2, "incline_percent": 0}, 60, 15),
    ("stairmaster", {"steps_per_min": 80}, 75, 20),
    ("stairmaster", {"floors_per_hour": 60}, 75, 20),
    ("stepmill", {"steps_per_min": 40, "step_height_m": 0.25}, 65, 10),
    ("bike", {"watts": 150}, 80, 45),
    ("cycling", {"watts": 20}, 55, 30),
    ("rower", {"watts": 200}, 85, 20),
    ("rowing", {"split_seconds": 120}, 85, 20),
    ("elliptical", {"resistance": 5}, 70, 30),
    ("elliptical", {}, 70, 30),
    ("outdoor", {"distance_km": 5, "duration_minutes": 30}, 70, 30),
    ("run", {"speed_kmh": 12}, 72, 40),
    ("walk", {"speed_kmh": 4.5, "incline_percent": 3}, 95, 60),
    ("treadmill", {"speed_kmh": 8}, 0, 30),
    ("treadmill", {"speed_kmh": 8}, 80, 0),
]

TARGET_CASES = [
    {"weightKg": 80, "heightCm": 180, "age": 30, "sex": "male", "activityLevel": "moderate", "goal": "cut"},
    {"weightKg": 62, "heightCm": 165, "age": 27, "sex": "female", "activityLevel": "light", "goal": "maintain"},
    {"weightKg": 95, "heightCm": 190, "age": 41, "sex": "male", "activityLevel": "very_active", "goal": "bulk"},
    {"weightKg": 55, "heightCm": 158, "age": 22, "sex": "female", "activityLevel": "sedentary", "goal": "cut"},
    {"weightKg": 72, "heightCm": 176, "age": 35, "sex": "male", "activityLevel": "active", "goal": "maintain"},
    # An unknown activity level falls back to "moderate" on both sides.
    {"weightKg": 70, "heightCm": 170, "age": 30, "sex": "male", "activityLevel": "unknown", "goal": "maintain"},
]


# One letter a day, oldest first; the last is today. g: on target, o: over,
# u: under, .: nothing logged, G: on the target it had, not today's.
STREAK_CASES = [
    "", ".", "g", "u", "ggg", "ggg.", "gggu", "gggo",
    "ggog.", "gg.g.", "gg.", "g..g", "gg.o.", "u.", "GGGg", "GGG.",
    "gg.gggggg.g", "gg.ggggg.g", "gg.gggggg..", "g.gggggg.gggggg.g",
    "g" * 90, "g" * 40 + "." + "g" * 48 + "u", ".....ggg", "ogggggggg",
]


# usual target, "Trim tomorrow"'s, eaten
JUDGED_CASES = [(2200, trimmed, eaten) for trimmed in (None, 1800, 2000) for eaten in (0, 1500, 1800, 1979, 1980, 1981, 2100, 2200, 2600)]


def _streak_days(case: str) -> dict:
    eaten = {"g": 2100, "o": 2300, "u": 700, "G": 1500}
    return {
        date(2026, 1, 1) + timedelta(days=i): (eaten[c], 1500 if c == "G" else 2000)
        for i, c in enumerate(case)
        if c != "."
    }


def _expected_streak(case: str) -> dict:
    today = date(2026, 1, 1) + timedelta(days=max(len(case) - 1, 0))
    days = _streak_days(case)
    streak = streak_service.current_streak(days, today)
    return {
        "case": case,
        "today": today.isoformat(),
        "days": [{"date": d.isoformat(), "calories": c, "target": t} for d, (c, t) in days.items()],
        "expected": {"days": streak.days, "bridged": [d.isoformat() for d in streak.bridged]},
    }


def _js_round(value: float) -> int:
    """JavaScript's Math.round (half away from zero for positives), which is
    what the frontend calculator shows the user. Python's round() is
    half-to-even and would disagree on exact .5 values."""
    return math.floor(value + 0.5)


def _expected_targets(case: dict) -> dict:
    bmr = analytics_service.calculate_bmr(
        weight_kg=case["weightKg"], age=case["age"], height_cm=case["heightCm"], sex=case["sex"]
    )
    tdee = analytics_service.calculate_tdee(bmr, case["activityLevel"])
    goal = case["goal"]
    calories = _js_round(tdee * (1 + analytics_service.GOAL_CALORIE_OFFSET.get(goal, 0)))
    protein = _js_round(case["weightKg"] * analytics_service.GOAL_PROTEIN_PER_KG.get(goal, analytics_service.GOAL_PROTEIN_PER_KG["maintain"]))
    fat_calories = calories * analytics_service.FAT_FRACTION_OF_CALORIES
    fats = _js_round(fat_calories / 9)
    carbs = _js_round(max(calories - protein * 4 - fat_calories, 0) / 4)
    return {"calories": calories, "protein": protein, "carbs": carbs, "fats": fats}


def _build() -> dict:
    cardio = []
    for machine, params, weight, minutes in CARDIO_CASES:
        for net in (True, False):
            est = cardio_service.estimate_cardio(machine, params, weight, minutes, net=net)
            cardio.append({
                "machine": machine, "params": params, "weightKg": weight, "durationMinutes": minutes, "net": net,
                "expected": {
                    "kcal": est.kcal, "met": est.met, "vo2": est.vo2_ml_kg_min,
                    "equationId": est.equation_id, "isEstimate": est.is_estimate, "basis": est.basis,
                },
            })
    targets = [{"input": case, "expected": _expected_targets(case)} for case in TARGET_CASES]
    return {
        "_comment": "Generated by backend/tests/test_frontend_parity.py — do not edit by hand.",
        "cardio": cardio,
        "targets": targets,
        "judged": [
            {"usual": usual, "trimmed": trimmed, "eaten": eaten, "expected": effective_targets.judged_target(usual, trimmed, eaten)}
            for usual, trimmed, eaten in JUDGED_CASES
        ],
        "streaks": [_expected_streak(case) for case in STREAK_CASES],
    }


def test_the_parity_fixture_matches_the_backend():
    built = _build()
    if os.environ.get("REGENERATE_FRONTEND_PARITY") == "1":
        FIXTURE.write_text(json.dumps(built, indent=2, ensure_ascii=False) + "\n")
    stored = json.loads(FIXTURE.read_text())
    assert stored == built, (
        "Backend cardio/target/streak math no longer matches tests/data/frontend_parity.json. "
        "If the change is deliberate, regenerate it (see this module's docstring) and update "
        "frontend/js to match; if not, the backend just changed a number the frontend relies on."
    )
