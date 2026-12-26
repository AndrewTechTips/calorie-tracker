// The rule itself is held to the backend's by parity.test.ts; here is what
// the app adds: today's meals over the server's days, and the longest.
import { describe, expect, test } from "vitest";
import { bestStreak, dayTotals, onTarget, streakOn, targetOn } from "../../src/dashboard/streak";

const TODAY = "2026-12-24";
const before = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i);
const past = (ns: number[], calories = 2000, target = 2000) => ns.map((n) => ({ date: before(n), calories, target }));
const meals = (ns: number[], calories = 2000) => ns.flatMap((n) => [{ log_date: before(n), calories: calories / 2 }, { log_date: before(n), calories: calories / 2 }]);
const streak = (history: ReturnType<typeof past>, logs: ReturnType<typeof meals>, target = 2000) => streakOn(dayTotals(history, logs, { daily_calories: target }, TODAY), TODAY).days;

describe("the streak in the app", () => {
  test("past the week its meals are kept for", () => {
    expect(streak(past(range(40, 1)), meals(range(6, 1)))).toBe(40);
  });

  test("grows as today reaches its target; breakfast costs nothing", () => {
    const history = past(range(10, 1));
    expect(streak(history, meals(range(6, 1)))).toBe(10);
    expect(streak(history, [...meals(range(6, 1)), ...meals([0], 600)])).toBe(10);
    expect(streak(history, [...meals(range(6, 1)), ...meals([0], 1900)])).toBe(11);
  });

  test("a meal added to or taken from a day this week counts at once", () => {
    const history = past(range(20, 1));
    // Three days ago is emptied: bridged. So is the one before: it ends there.
    expect(streak(history, meals([6, 5, 4, 2, 1]))).toBe(19);
    expect(streak(history, meals([6, 5, 2, 1]))).toBe(2);
    // And a day the server had not heard of.
    expect(streak(past([3, 1]), meals([3, 2, 1]))).toBe(3);
  });

  test("a new target leaves the days before it alone", () => {
    expect(streak(past(range(12, 1)), meals(range(6, 1)), 2800)).toBe(12);
  });

  test("a trimmed day counts on its own target and on the usual one", () => {
    const budget = { daily_calories: 2200, temp_calorie_override: 1800, temp_override_date: TODAY };
    const on = (calories: number, date = TODAY) => onTarget(calories, targetOn(budget, date, calories));
    for (const eaten of [1650, 1800, 1979, 1985, 2200, 2400]) expect(on(eaten), `${eaten}`).toBe(true);
    for (const eaten of [0, 900, 1600, 2450]) expect(on(eaten), `${eaten}`).toBe(false);
    expect(on(1800, before(1))).toBe(false); // it is that day's alone
    expect(targetOn(null, TODAY, 1800)).toBe(0);
    const history = past(range(10, 1), 2200, 2200);
    const logs = [...meals(range(6, 1), 2200), ...meals([0], 1800)];
    expect(streakOn(dayTotals(history, logs, budget, TODAY), TODAY).days).toBe(11);
  });

  test("with nothing from the server yet, it is this week's", () => {
    expect(streak([], meals(range(5, 1)))).toBe(5);
    expect(streak([], [])).toBe(0);
  });

  test("over the changing of the clocks and of the year", () => {
    const days = new Map(["2026-12-30", "2026-12-31", "2027-01-01"].map((date) => [date, { date, calories: 2000, target: 2000 }]));
    expect(streakOn(days, "2027-01-02").days).toBe(3);
    const spring = new Map(["2026-03-28", "2026-03-29", "2026-03-30"].map((date) => [date, { date, calories: 2000, target: 2000 }]));
    expect(streakOn(spring, "2026-03-30").days).toBe(3);
  });

  test("the longest stays when the present one has ended", () => {
    const days = dayTotals(past([...range(60, 46), ...range(20, 8)]), meals([1]), { daily_calories: 2000 }, TODAY);
    expect(streakOn(days, TODAY).days).toBe(1);
    expect(bestStreak(days, TODAY)).toBe(15);
    expect(bestStreak(new Map(), TODAY)).toBe(0);
  });
});
