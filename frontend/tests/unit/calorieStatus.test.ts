// The dashboard status banner (src/dashboard/calorieStatus.ts): which tone and icon a user gets
// for a given day, and that the numbers in the copy are the right ones.
import { beforeAll, describe, expect, test, vi } from "vitest";

let getCalorieStatus: typeof import("../../src/dashboard/calorieStatus").getCalorieStatus;

beforeAll(async () => {
  const store = new Map<string, string>([["ironlog_lang", "en"]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  ({ getCalorieStatus } = await import("../../src/dashboard/calorieStatus"));
});

const targets = { daily_calories: 2000, daily_protein: 150, daily_carbs: 200, daily_fats: 70, goal_type: "maintain" };
const totals = (calories: number, protein = 0, carbs = 0, fats = 0) => ({ calories, protein, carbs, fats });

describe("getCalorieStatus", () => {
  test("early in the day with protein still to get: a positive nudge", () => {
    const s = getCalorieStatus(totals(400, 20), targets);
    expect([s.tone, s.icon]).toEqual(["success", "flame"]);
    expect(s.text).toContain("1600");
  });

  test("past half the budget and well behind on protein: a warning naming the grams", () => {
    const s = getCalorieStatus(totals(1200, 40), targets);
    expect([s.tone, s.icon]).toEqual(["warning", "info"]);
    expect(s.text).toContain("800"); // kcal left
    expect(s.text).toContain("110"); // protein left
  });

  test("protein goal hit with fats well under: the 'dialed in' trophy", () => {
    const s = getCalorieStatus(totals(1300, 155, 120, 40), targets);
    expect([s.tone, s.icon]).toEqual(["success", "trophy"]);
  });

  test("exactly on target is the leaf, not a warning", () => {
    expect(getCalorieStatus(totals(2000, 150, 200, 70), targets).icon).toBe("leaf");
  });

  test("over budget mostly on carbs names carbs as the cause", () => {
    const s = getCalorieStatus(totals(2300, 120, 260, 60), targets);
    expect(s.tone).toBe("danger");
    expect(s.text).toContain("300");
    expect(s.text.toLowerCase()).toContain("carb");
  });

  test("over budget on a bulk is a success, never a scolding", () => {
    const s = getCalorieStatus(totals(2300, 160, 250, 80), { ...targets, goal_type: "bulk" });
    expect([s.tone, s.icon]).toEqual(["success", "flame"]);
  });

  test("a missing calorie target cannot divide by zero", () => {
    const s = getCalorieStatus(totals(0), { daily_calories: 0 });
    expect(s.text).not.toMatch(/NaN|Infinity|undefined/);
  });

  test("no copy ever leaks an untranslated key", () => {
    const cases = [totals(0), totals(500, 100), totals(1500, 150), totals(1900, 50), totals(2500, 100, 150, 120)];
    for (const goal of ["cut", "maintain", "bulk"]) {
      for (const c of cases) {
        const { text } = getCalorieStatus(c, { ...targets, goal_type: goal });
        expect(text).not.toMatch(/^status\./);
        expect(text).not.toMatch(/{{\w+}}/);
      }
    }
  });
});
