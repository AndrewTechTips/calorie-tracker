// The JavaScript half of backend/tests/test_frontend_parity.py: the cardio
// estimator, the day streak and the target calculator must give the numbers the backend
// gives for the same inputs. The fixture is generated from the backend; see
// that file for how to regenerate it after a deliberate change.
import { describe, expect, test } from "vitest";
import fixture from "../../../backend/tests/data/frontend_parity.json";
import { streakOn, targetOn } from "../../src/dashboard/streak";
import { calculateTargets } from "../../src/lib/nutritionMath";
import { estimateCardio } from "../../src/train/cardioMath";

function expectWithinOneUnit(actual: number, expected: number, unit: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(unit + 1e-9);
}

describe("cardio estimate matches cardio_service.estimate_cardio", () => {
  test.each(fixture.cardio)("$machine $params.speed_kmh/$params.watts, net=$net, $weightKg kg", (c) => {
    const out = estimateCardio(c.machine, c.params, c.weightKg, c.durationMinutes, { net: c.net });
    // Python rounds half-to-even and JavaScript half-up, so a value landing
    // exactly on a rounding boundary may differ by ONE unit in the last
    // displayed place (the elliptical's 20.125 ml/kg/min is 20.12 on the
    // server and 20.13 here). Anything larger is a real divergence.
    expectWithinOneUnit(out.kcal, c.expected.kcal, 0.1);
    expectWithinOneUnit(out.met, c.expected.met, 0.01);
    expectWithinOneUnit(out.vo2, c.expected.vo2, 0.01);
    expect(out.equationId).toBe(c.expected.equationId);
    expect(out.isEstimate).toBe(c.expected.isEstimate);
    expect(out.basis).toBe(c.expected.basis);
  });
});

describe("Settings target calculator matches the backend's Mifflin-St Jeor constants", () => {
  test.each(fixture.targets)("$input.sex $input.weightKg kg, $input.activityLevel, $input.goal", ({ input, expected }) => {
    expect(calculateTargets(input)).toEqual(expected);
  });
});

describe("the day streak matches streak_service.current_streak", () => {
  test.each(fixture.streaks)("$case", ({ days, today, expected }) => {
    expect(streakOn(new Map(days.map((day) => [day.date, day])), today)).toEqual(expected);
  });
});

describe("the target a trimmed day is held to", () => {
  test.each(fixture.judged)("$usual / $trimmed, $eaten eaten", ({ usual, trimmed, eaten, expected }) => {
    expect(targetOn({ daily_calories: usual, temp_calorie_override: trimmed, temp_override_date: "2027-01-01" }, "2027-01-01", eaten)).toBe(expected);
  });
});
