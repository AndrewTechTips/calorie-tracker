// The JavaScript half of backend/tests/test_frontend_parity.py: the cardio
// estimator and the target calculator must give the numbers the backend
// gives for the same inputs. The fixture is generated from the backend; see
// that file for how to regenerate it after a deliberate change.
import { describe, expect, test } from "vitest";
import fixture from "../../../backend/tests/data/frontend_parity.json";
import { calculateTargets } from "../../js/nutritionMath.js";
import { estimateCardio } from "../../js/workouts/cardioMath.js";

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
