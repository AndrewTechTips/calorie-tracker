// Behaviour pins for js/nutritionMath.js, written against the code as it is
// (Phase 1.3: tests first, conversion to TypeScript later). Every expected
// number below is derived by hand in the comment next to it.
import { describe, expect, test } from "vitest";
import {
  caloriesFromMacros,
  computeEMA,
  computeLinearTrendRate,
  computeWeightForecast,
  computeWeightVerdict,
  roundTo1,
  scaleMacrosByWeight,
} from "../../src/lib/nutritionMath";

const day = (n: number) => new Date(Date.UTC(2026, 10, 1 + n, 8)).toISOString();

describe("caloriesFromMacros", () => {
  test("4/4/9 Atwater factors, rounded", () => {
    expect(caloriesFromMacros({ protein: 30, carbs: 50, fats: 10 })).toBe(410); // 120 + 200 + 90
    expect(caloriesFromMacros({ protein: 0.3, carbs: 0, fats: 0 })).toBe(1);
  });
  test("missing or non-numeric macros count as zero instead of producing NaN", () => {
    expect(caloriesFromMacros({ protein: undefined, carbs: "", fats: null } as never)).toBe(0);
    expect(caloriesFromMacros({ protein: "20", carbs: 0, fats: 0 } as never)).toBe(80);
  });
});

describe("scaleMacrosByWeight", () => {
  const base = { weight_g: 200, calories: 330, protein: 62, carbs: 0, fats: 7.2, fiber: 0, sugar: 0, sodium: 148 };
  test("rescales every field proportionally with the app's rounding", () => {
    expect(scaleMacrosByWeight(base, 150)).toEqual({
      calories: 248, // 330 * 0.75 = 247.5 -> 248
      protein: 46.5,
      carbs: 0,
      fats: 5.4,
      fiber: 0,
      sugar: 0,
      sodium: 111, // 148 * 0.75 = 111
    });
  });
  test("absent micronutrients scale as zero, never as an invented value", () => {
    const { fiber, sugar, sodium, ...rest } = base;
    const scaled = scaleMacrosByWeight(rest as typeof base, 100);
    expect([scaled.fiber, scaled.sugar, scaled.sodium]).toEqual([0, 0, 0]);
  });
});

describe("computeEMA", () => {
  test("seeds with the first value, then alpha = 0.25", () => {
    const ema = computeEMA([{ w: 80 }, { w: 84 }, { w: 84 }], "w");
    expect(ema).toEqual([80, 81, 81.75]); // 0.25*84 + 0.75*80 = 81; 0.25*84 + 0.75*81 = 81.75
  });
  test("empty input is an empty series", () => {
    expect(computeEMA([], "w")).toEqual([]);
    expect(computeEMA(undefined as never, "w")).toEqual([]);
  });
});

describe("computeLinearTrendRate", () => {
  test("an exact 0.1 kg/day decline reads as -0.7 kg/week", () => {
    const entries = [0, 1, 2, 3].map((n) => ({ logged_at: day(n), weight_kg: 80 - 0.1 * n }));
    expect(computeLinearTrendRate(entries, "weight_kg")).toBe(-0.7);
  });
  test("fewer than two points has no trend", () => {
    expect(computeLinearTrendRate([{ logged_at: day(0), weight_kg: 80 }], "weight_kg")).toBeNull();
  });
  test("every point at the same instant is flat, not a division by zero", () => {
    const t = day(0);
    expect(computeLinearTrendRate([{ logged_at: t, weight_kg: 80 }, { logged_at: t, weight_kg: 81 }], "weight_kg")).toBe(0);
  });
});

describe("computeWeightVerdict", () => {
  test("needs at least three weigh-ins", () => {
    const two = [0, 1].map((n) => ({ logged_at: day(n), weight_kg: 80 }));
    expect(computeWeightVerdict(two)).toEqual({ kind: "insufficient", ratePerWeek: 0 });
  });
  test("a flat line is steady", () => {
    const flat = [0, 2, 4, 6].map((n) => ({ logged_at: day(n), weight_kg: 80 }));
    expect(computeWeightVerdict(flat)).toEqual({ kind: "steady", ratePerWeek: 0 });
  });
  test("a clear decline reads as down, with a positive magnitude", () => {
    const falling = [0, 3, 6, 9, 12, 15].map((n) => ({ logged_at: day(n), weight_kg: 82 - 0.1 * n }));
    const verdict = computeWeightVerdict(falling);
    expect(verdict.kind).toBe("down");
    expect(verdict.ratePerWeek).toBeGreaterThan(0);
  });
});

describe("computeWeightForecast", () => {
  test("projects 30/60/90 days from the latest weight at the trend rate", () => {
    const entries = [0, 1, 2, 3].map((n) => ({ logged_at: day(n), weight_kg: 80 - 0.1 * n }));
    const forecast = computeWeightForecast(entries);
    expect(forecast?.ratePerWeek).toBe(-0.7);
    // latest 79.7, -0.1 kg/day
    expect(forecast?.projections).toEqual([
      { days: 30, weightKg: 76.7 },
      { days: 60, weightKg: 73.7 },
      { days: 90, weightKg: 70.7 },
    ]);
  });
  test("too little history has no forecast", () => {
    expect(computeWeightForecast([{ logged_at: day(0), weight_kg: 80 }])).toBeNull();
  });
});

test("roundTo1", () => {
  expect([roundTo1(1.25), roundTo1(1.24), roundTo1(-1.26)]).toEqual([1.3, 1.2, -1.3]);
});
