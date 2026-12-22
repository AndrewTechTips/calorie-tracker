// The Calories and Macros sections' pure parts and their stores
// (src/progress/trendsMath.ts, trendsStore.ts, cardInfo.ts, Phase 3.4b).
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));

import { vibrate } from "../../src/lib/haptics";
import { CARD_INFO_KEYS, closeCardInfo, getCardInfo, isCardInfoKey, openCardInfo } from "../../src/progress/cardInfo";
import {
  CALORIE_CHART_HEIGHT,
  calorieAverage,
  calorieChartLayout,
  computeMacroInsight,
  computeMacroWeeklyStats,
  computeTopFoods,
  dayHasLogs,
  dayStatus,
  FIBER_TOLERANCE,
  macroBarSegments,
  macroConsistencyPct,
  macroOnTarget,
  TARGET_TOLERANCE,
  TOP_FOODS_LIMIT,
  type TrendDay,
  type TrendLog,
  type TrendTargets,
  trendDaysSignature,
  trendTargetsSignature,
} from "../../src/progress/trendsMath";
import {
  getTrends,
  openTrendDay,
  remeasureTrendCharts,
  resetTrends,
  setTrends,
  setTrendsHooks,
  subscribeTrends,
} from "../../src/progress/trendsStore";

const day = (date: string, calories: number, rest: Partial<TrendDay> = {}): TrendDay => ({
  date,
  calories,
  protein: 0,
  carbs: 0,
  fats: 0,
  water_ml: 0,
  adherent: false,
  calories_burned: 0,
  ...rest,
});

const log = (food_name: string, log_date: string, rest: Partial<TrendLog> = {}): TrendLog => ({
  food_name,
  log_date,
  calories: 0,
  protein: 0,
  carbs: 0,
  fats: 0,
  fiber: 0,
  ...rest,
});

/** An element that must exist (noUncheckedIndexedAccess). */
function at<T>(list: readonly T[] | null | undefined, i: number): T {
  const value = list?.[i];
  if (value === undefined) throw new Error(`no element ${i}`);
  return value;
}

const targets: TrendTargets = { daily_calories: 2000, daily_protein: 150, daily_carbs: 200, daily_fats: 70, daily_fiber: 30 };

describe("tolerances", () => {
  test("the same 10% as the backend's streak, a wider 25% for fiber", () => {
    expect(TARGET_TOLERANCE).toBe(0.1);
    expect(FIBER_TOLERANCE).toBe(0.25);
  });

  test("a floor counts from 90% (fiber from 75%), a budget up to 110%", () => {
    expect(macroOnTarget(135, 150, "min", "protein")).toBe(true);
    expect(macroOnTarget(134.9, 150, "min", "protein")).toBe(false);
    expect(macroOnTarget(500, 150, "min", "protein")).toBe(true);
    expect(macroOnTarget(22.5, 30, "min", "fiber")).toBe(true);
    expect(macroOnTarget(22.4, 30, "min", "fiber")).toBe(false);
    expect(macroOnTarget(220, 200, "max", "carbs")).toBe(true);
    expect(macroOnTarget(220.1, 200, "max", "carbs")).toBe(false);
    expect(macroOnTarget(0, 200, "max", "carbs")).toBe(true);
  });
});

describe("computeMacroWeeklyStats", () => {
  test("averages over logged days only, counts hits by direction, sums fiber from the logs", () => {
    const days = [
      day("2026-11-01", 2000, { protein: 150, carbs: 250, fats: 60 }),
      day("2026-11-02", 0),
      day("2026-11-03", 1800, { protein: 100, carbs: 180, fats: 80 }),
    ];
    const logs = [
      log("oats", "2026-11-01", { fiber: 10 }),
      log("beans", "2026-11-01", { fiber: 20 }),
      log("apple", "2026-11-03", { fiber: 4 }),
      log("ignored", "2026-11-02", { fiber: 99 }),
    ];
    const rows = computeMacroWeeklyStats(days, targets, logs);
    expect(rows.map((r) => r.key)).toEqual(["protein", "carbs", "fats", "fiber"]);
    expect(rows.map((r) => r.nameKey)).toEqual(["dashboard.protein", "dashboard.carbs", "dashboard.fats", "dashboard.fiber"]);
    const [protein, carbs, fats, fiber] = rows;
    expect(protein).toMatchObject({ direction: "min", target: 150, avg: 125, pct: 83, hitCount: 1, loggedCount: 2 });
    expect(carbs).toMatchObject({ direction: "max", target: 200, avg: 215, pct: 108, hitCount: 1, loggedCount: 2 });
    expect(fats).toMatchObject({ direction: "max", target: 70, avg: 70, pct: 100, hitCount: 1, loggedCount: 2 });
    expect(fiber).toMatchObject({ direction: "min", target: 30, avg: 17, pct: 57, hitCount: 1, loggedCount: 2 });
  });

  test("no target: 0%, no hits; no logged day: nothing to average", () => {
    const rows = computeMacroWeeklyStats([day("2026-11-01", 500, { protein: 40 })], { ...targets, daily_protein: 0 }, null);
    expect(rows[0]).toMatchObject({ target: 0, avg: 40, pct: 0, hitCount: 0, loggedCount: 1 });
    const empty = computeMacroWeeklyStats([day("2026-11-01", 0)], targets, []);
    expect(empty.every((r) => r.loggedCount === 0 && r.avg === 0 && r.pct === 0)).toBe(true);
  });

  test("a day counts as logged by its calories alone", () => {
    const rows = computeMacroWeeklyStats([day("2026-11-01", 0, { protein: 30 })], targets, []);
    expect(at(rows, 0).loggedCount).toBe(0);
  });
});

describe("macroConsistencyPct", () => {
  test("each row capped at 100, then averaged; null with nothing logged", () => {
    const rows = computeMacroWeeklyStats(
      [day("2026-11-01", 2000, { protein: 300, carbs: 100, fats: 35 })],
      targets,
      [log("x", "2026-11-01", { fiber: 15 })],
    );
    // 100 (200 capped) + 50 + 50 + 50
    expect(macroConsistencyPct(rows)).toBe(63);
    expect(macroConsistencyPct(computeMacroWeeklyStats([day("2026-11-01", 0)], targets, []))).toBeNull();
  });
});

describe("computeMacroInsight", () => {
  const days = [day("2026-11-01", 2400, { protein: 150, carbs: 300, fats: 60 }), day("2026-11-02", 2400, { protein: 150, carbs: 290, fats: 60 })];
  const logs = [
    log("pasta", "2026-11-01", { carbs: 200, fiber: 30 }),
    log("bread", "2026-11-02", { carbs: 120, fiber: 30 }),
    log("rice", "2026-11-02", { carbs: 140 }),
  ];

  test("a blown budget names the food that drives it most", () => {
    expect(computeMacroInsight(computeMacroWeeklyStats(days, targets, logs), logs)).toEqual({
      kind: "overTop",
      macro: "dashboard.carbs",
      food: "pasta",
      hit: 0,
      total: 2,
    });
  });

  test("a missed floor names the macro and its hit rate", () => {
    const lowProtein = days.map((d) => ({ ...d, protein: 50, carbs: 100 }));
    expect(computeMacroInsight(computeMacroWeeklyStats(lowProtein, targets, logs), logs)).toEqual({
      kind: "weak",
      macro: "dashboard.protein",
      hit: 0,
      total: 2,
    });
  });

  test("a missed floor never names a food, even when the logs carry that macro", () => {
    const lowProtein = days.map((d) => ({ ...d, protein: 50, carbs: 100 }));
    const proteinLogs = [log("chicken", "2026-11-01", { protein: 50, fiber: 30 }), log("tuna", "2026-11-02", { protein: 50, fiber: 30 })];
    expect(computeMacroInsight(computeMacroWeeklyStats(lowProtein, targets, proteinLogs), proteinLogs)).toEqual({
      kind: "weak",
      macro: "dashboard.protein",
      hit: 0,
      total: 2,
    });
  });

  test("a blown budget with no food carrying that macro falls back to the hit rate", () => {
    expect(computeMacroInsight(computeMacroWeeklyStats(days, targets, []), [])).toMatchObject({ kind: "weak", macro: "dashboard.carbs" });
  });

  test("every macro at 70% of days or better reads as good; ties keep the first", () => {
    const good = days.map((d) => ({ ...d, carbs: 200 }));
    expect(computeMacroInsight(computeMacroWeeklyStats(good, targets, logs), logs)).toEqual({ kind: "good" });
    // carbs and fats both miss every day: the first (carbs) is named.
    const both = days.map((d) => ({ ...d, fats: 100 }));
    expect(computeMacroInsight(computeMacroWeeklyStats(both, targets, logs), logs)).toMatchObject({ macro: "dashboard.carbs" });
  });

  test("the 70% line is inclusive", () => {
    const tenDays = Array.from({ length: 10 }, (_, i) =>
      day(`2026-11-${String(i + 1).padStart(2, "0")}`, 2000, { protein: i < 7 ? 150 : 10, carbs: 100, fats: 30 }),
    );
    const fiberLogs = tenDays.map((d) => log("f", d.date, { fiber: 30 }));
    expect(computeMacroInsight(computeMacroWeeklyStats(tenDays, targets, fiberLogs), fiberLogs)).toEqual({ kind: "good" });
    tenDays[6] = { ...at(tenDays, 6), protein: 10 };
    expect(computeMacroInsight(computeMacroWeeklyStats(tenDays, targets, fiberLogs), fiberLogs)).toMatchObject({ kind: "weak", hit: 6, total: 10 });
  });

  test("nothing logged, or no targets: no insight", () => {
    expect(computeMacroInsight(computeMacroWeeklyStats([day("2026-11-01", 0)], targets, []), [])).toBeNull();
    const noTargets = { daily_calories: 0, daily_protein: 0, daily_carbs: 0, daily_fats: 0, daily_fiber: 0 };
    expect(computeMacroInsight(computeMacroWeeklyStats(days, noTargets, logs), logs)).toBeNull();
  });
});

describe("the calorie average and day status", () => {
  test("averaged over logged days, rounded; null when nothing is logged", () => {
    expect(calorieAverage([day("a", 1000), day("b", 0), day("c", 1501)])).toBe(1251);
    expect(calorieAverage([day("a", 0)])).toBeNull();
    expect(calorieAverage([])).toBeNull();
  });

  test("any macro makes a day logged", () => {
    expect(dayHasLogs(day("a", 0))).toBe(false);
    expect(dayHasLogs(day("a", 0, { fats: 1 }))).toBe(true);
    expect(dayHasLogs(day("a", 0, { carbs: 1 }))).toBe(true);
    expect(dayHasLogs(day("a", 0, { protein: 1 }))).toBe(true);
    expect(dayHasLogs(day("a", 1))).toBe(true);
  });

  test("frozen wins over everything, then none, then adherence", () => {
    expect(dayStatus(day("a", 2000, { adherent: true }), "a")).toBe("frozen");
    expect(dayStatus(day("a", 0), "a")).toBe("frozen");
    expect(dayStatus(day("a", 0, { adherent: true }), null)).toBe("none");
    expect(dayStatus(day("a", 2000, { adherent: true }), "b")).toBe("adherent");
    expect(dayStatus(day("a", 2000), undefined)).toBe("off");
  });
});

describe("computeTopFoods", () => {
  test("grouped by exact name, ranked by calories, the top five", () => {
    const logs = [
      log("a", "d", { calories: 100, protein: 10, carbs: 5, fats: 1 }),
      log("b", "d", { calories: 300 }),
      log("a", "d", { calories: 200, protein: 2 }),
      log("A", "d", { calories: 50 }),
      log("c", "d", { calories: 10 }),
      log("d", "d", { calories: 20 }),
      log("e", "d", { calories: 5 }),
      log("f", "d", { calories: 15 }),
    ];
    const top = computeTopFoods(logs);
    expect(TOP_FOODS_LIMIT).toBe(5);
    expect(top.map((f) => f.name)).toEqual(["a", "b", "A", "d", "f"]);
    expect(top[0]).toEqual({ name: "a", calories: 300, protein: 12, carbs: 5, fats: 1, count: 2, avgCalories: 150, pct: (300 / 700) * 100 });
  });

  test("missing macros count as zero; all-zero calories give 0%", () => {
    const top = computeTopFoods([{ food_name: "x", log_date: "d", calories: 0 } as TrendLog]);
    expect(top[0]).toMatchObject({ protein: 0, carbs: 0, fats: 0, pct: 0 });
  });

  test("macro bar segments weigh fat at 9 kcal/g", () => {
    expect(macroBarSegments({ protein: 10, carbs: 10, fats: 10 })).toEqual({
      protein: (40 / 170) * 100,
      carbs: (40 / 170) * 100,
      fats: (90 / 170) * 100,
    });
    expect(macroBarSegments({ protein: 0, carbs: 0, fats: 0 })).toEqual({ protein: 0, carbs: 0, fats: 0 });
  });
});

describe("calorieChartLayout", () => {
  const days = [day("a", 0), day("b", 1000), day("c", 3000), day("d", 10)];
  const layout = calorieChartLayout(days, 2000, 320);

  test("bars share the width with a 6px gap; tracks span 110px under 22px of headroom", () => {
    expect(CALORIE_CHART_HEIGHT).toBe(152);
    expect(layout.trackY).toBe(22);
    expect(layout.trackHeight).toBe(110);
    const w = (320 - 6 * 5) / 4;
    expect(layout.bars.map((b) => b.x)).toEqual([6, 6 + w + 6, 6 + 2 * (w + 6), 6 + 3 * (w + 6)]);
    expect(layout.bars.every((b) => b.width === w)).toBe(true);
  });

  test("scaled to 120% of the larger of target and peak; a logged day is at least 3px", () => {
    const max = 3000 * 1.2;
    expect(at(layout.bars, 0).height).toBe(0);
    expect(at(layout.bars, 1).height).toBeCloseTo((1000 / max) * 110);
    expect(at(layout.bars, 2).height).toBeCloseTo((3000 / max) * 110);
    expect(at(layout.bars, 3).height).toBe(3);
    expect(at(layout.bars, 1).y).toBeCloseTo(22 + 110 - at(layout.bars, 1).height);
    expect(layout.targetY).toBeCloseTo(22 + 110 * (1 - 2000 / max));
  });

  test("over only above the target; today is the last day", () => {
    expect(layout.bars.map((b) => b.over)).toEqual([false, false, true, false]);
    expect(layout.bars.map((b) => b.today)).toEqual([false, false, false, true]);
    expect(at(calorieChartLayout([day("a", 2000)], 2000, 320).bars, 0).over).toBe(false);
  });

  test("everything under the target scales to the target", () => {
    const small = calorieChartLayout([day("a", 500)], 2000, 100);
    expect(small.targetY).toBeCloseTo(22 + 110 * (1 - 1 / 1.2));
    expect(at(small.bars, 0).height).toBeCloseTo((500 / 2400) * 110);
  });

  test("no target and nothing logged still draws (the scale floors at 1)", () => {
    const zero = calorieChartLayout([day("a", 0)], 0, 100);
    expect(zero.targetY).toBe(22 + 110);
  });
});

describe("signatures", () => {
  test("days: every field the sections read, in order", () => {
    const a = [day("a", 1, { protein: 2, carbs: 3, fats: 4, water_ml: 5, adherent: true })];
    expect(trendDaysSignature(a)).toBe(trendDaysSignature([{ ...at(a, 0) }]));
    for (const change of [{ date: "b" }, { calories: 9 }, { protein: 9 }, { carbs: 9 }, { fats: 9 }, { water_ml: 9 }, { adherent: false }]) {
      expect(trendDaysSignature([{ ...at(a, 0), ...change }])).not.toBe(trendDaysSignature(a));
    }
  });

  test("targets: the five daily figures", () => {
    expect(trendTargetsSignature(null)).toBe("");
    for (const k of ["daily_calories", "daily_protein", "daily_carbs", "daily_fats", "daily_fiber"] as const) {
      expect(trendTargetsSignature({ ...targets, [k]: 1 })).not.toBe(trendTargetsSignature(targets));
    }
  });
});

describe("trendsStore", () => {
  beforeEach(() => resetTrends());

  test("keeps copies, so an in-place patch by index.ts is seen as a change", () => {
    const days = [day("a", 100)];
    setTrends({ days, targets, logs: null, frozenDate: null });
    const stored = getTrends().days;
    expect(stored).not.toBe(days);
    expect(stored).toEqual(days);
    at(days, 0).calories = 200;
    expect(at(getTrends().days, 0).calories).toBe(100);
    setTrends({ days, targets, logs: null, frozenDate: null });
    expect(at(getTrends().days, 0).calories).toBe(200);
  });

  test("the same data keeps the old references and tells nobody", () => {
    const logs = [log("x", "a")];
    setTrends({ days: [day("a", 100)], targets, logs, frozenDate: "a" });
    const before = getTrends();
    const listener = vi.fn();
    const off = subscribeTrends(listener);
    setTrends({ days: [day("a", 100)], targets: { ...targets }, logs, frozenDate: "a" });
    expect(listener).not.toHaveBeenCalled();
    expect(getTrends()).toBe(before);
    off();
  });

  test("each part changes on its own", () => {
    const logs = [log("x", "a")];
    setTrends({ days: [day("a", 100)], targets, logs, frozenDate: null });
    const first = getTrends();
    setTrends({ days: [day("a", 100)], targets: { ...targets, daily_calories: 1 }, logs, frozenDate: null });
    expect(getTrends().days).toBe(first.days);
    expect(getTrends().targets?.daily_calories).toBe(1);
    const newLogs = [...logs];
    setTrends({ days: [day("a", 100)], targets: getTrends().targets, logs: newLogs, frozenDate: null });
    expect(getTrends().logs).toBe(newLogs);
    setTrends({ days: [day("a", 100)], targets: getTrends().targets, logs: newLogs, frozenDate: "a" });
    expect(getTrends().frozenDate).toBe("a");
    setTrends({ days: [day("a", 100)], targets: null, logs: null, frozenDate: null });
    expect(getTrends()).toMatchObject({ targets: null, logs: null, frozenDate: null });
  });

  test("remeasure bumps the layout; a reset forgets the account but not the layout", () => {
    setTrends({ days: [day("a", 1)], targets, logs: [], frozenDate: "a" });
    remeasureTrendCharts();
    remeasureTrendCharts();
    const layout = getTrends().layout;
    expect(layout).toBeGreaterThanOrEqual(2);
    resetTrends();
    expect(getTrends()).toEqual({ days: null, targets: null, logs: null, frozenDate: null, layout });
  });

  test("a day tap goes to the hook, and nowhere without one", () => {
    const onDayClick = vi.fn();
    const d = day("a", 1);
    openTrendDay(d);
    setTrendsHooks({ onDayClick });
    openTrendDay(d);
    expect(onDayClick).toHaveBeenCalledTimes(1);
    expect(onDayClick).toHaveBeenCalledWith(d);
    setTrendsHooks({});
    openTrendDay(d);
    expect(onDayClick).toHaveBeenCalledTimes(1);
  });
});

describe("cardInfo", () => {
  test("every key the app's buttons carry", () => {
    expect([...CARD_INFO_KEYS]).toEqual([
      "streak",
      "calories",
      "macros",
      "history",
      "adaptive",
      "foods",
      "workout",
      "forecast",
      "weight",
      "measurements",
      "achievements",
    ]);
    expect(isCardInfoKey("weight")).toBe(true);
    expect(isCardInfoKey("toString")).toBe(false);
    expect(isCardInfoKey(undefined)).toBe(false);
  });

  test("opens a known key with a tap, ignores an unknown one, keeps the key while closing", () => {
    openCardInfo("nope");
    expect(getCardInfo()).toEqual({ key: null, open: false });
    expect(vibrate).not.toHaveBeenCalled();
    openCardInfo("macros");
    expect(getCardInfo()).toEqual({ key: "macros", open: true });
    expect(vibrate).toHaveBeenCalledWith(8);
    closeCardInfo();
    expect(getCardInfo()).toEqual({ key: "macros", open: false });
    const before = getCardInfo();
    closeCardInfo();
    expect(getCardInfo()).toBe(before);
  });
});
