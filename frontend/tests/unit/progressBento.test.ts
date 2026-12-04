// The Progress bento and the target-review banner's pure parts
// (src/progress/bentoMath.ts, bentoHooks.ts, Phase 3.4c).
import { describe, expect, test, vi } from "vitest";
import {
  bentoMacroRows,
  SPARK_HEIGHT,
  SPARK_WIDTH,
  sparklineBars,
  TARGET_REVIEW_DISMISS_KEY,
  TARGET_REVIEW_MIN_DAYS,
  targetReview,
  targetReviewDismissKey,
  trainingSummary,
  weightTrend,
} from "../../src/progress/bentoMath";
import { openBentoDetail, openTargetsFromReview, setBentoHooks } from "../../src/progress/bentoHooks";
import type { TrendDay, TrendTargets } from "../../src/progress/trendsMath";

function at<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`no item ${i}`);
  return item;
}

const day = (date: string, calories: number, rest: Partial<TrendDay> = {}): TrendDay => ({
  date,
  calories,
  protein: 0,
  carbs: 0,
  fats: 0,
  water_ml: 0,
  calories_burned: 0,
  adherent: false,
  ...rest,
});

/** One day per calorie figure, oldest first, ending on 2026-12-07. */
const week = (...calories: number[]) => calories.map((c, i) => day(`2026-12-${String(8 - calories.length + i).padStart(2, "0")}`, c));

const targets: TrendTargets = { daily_calories: 2000, daily_protein: 100, daily_carbs: 200, daily_fats: 60, daily_fiber: 30 };

describe("sparklineBars", () => {
  test("seven bars across the viewBox, a 3-unit gap, tinted over, under and empty", () => {
    const bars = sparklineBars(week(0, 2500, 1000, 2000, 0, 1800, 0), 2000);
    expect(bars.map((b) => b.kind)).toEqual(["empty", "over", "under", "under", "empty", "under", "empty"]);
    const w = (SPARK_WIDTH - 3 * 6) / 7;
    expect(at(bars, 1).x).toBeCloseTo(w + 3);
    expect(at(bars, 1).width).toBeCloseTo(w);
    const last = at(bars, 6);
    expect(last.x + last.width).toBeCloseTo(SPARK_WIDTH);
  });

  test("the tallest of the target and the week, plus a tenth, is the full height", () => {
    const bars = sparklineBars(week(2500, 1000), 2000);
    expect(at(bars, 0).height).toBeCloseTo(SPARK_HEIGHT / 1.1);
    expect(at(bars, 0).y).toBeCloseTo(SPARK_HEIGHT - SPARK_HEIGHT / 1.1);
    // Under the target, scaled against it when the week never reaches it.
    expect(at(sparklineBars(week(1000), 2000), 0).height).toBeCloseTo((1000 / 2200) * SPARK_HEIGHT);
  });

  test("an empty day is a 2-unit stub on the baseline, and so is a sliver", () => {
    const bars = sparklineBars(week(0, 10), 2000);
    expect(at(bars, 0)).toMatchObject({ height: 2, y: SPARK_HEIGHT - 2, kind: "empty" });
    expect(at(bars, 1)).toMatchObject({ height: 2, kind: "under" });
  });

  test("exactly on target is not over", () => {
    expect(at(sparklineBars(week(2000), 2000), 0).kind).toBe("under");
  });

  test("an empty week draws nothing", () => {
    expect(sparklineBars([], 2000)).toEqual([]);
  });
});

describe("bentoMacroRows", () => {
  test("P, C, F, Fb: the week's average as a share of each target, the bar capped at full", () => {
    const days = week(1800, 2000).map((d, i) => ({ ...d, protein: [80, 100][i] ?? 0, carbs: [400, 400][i] ?? 0, fats: [30, 30][i] ?? 0 }));
    const rows = bentoMacroRows(days, targets, [{ food_name: "x", calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 15, log_date: at(days, 1).date }]);
    expect(rows.map((r) => r.letter)).toEqual(["P", "C", "F", "Fb"]);
    expect(rows.map((r) => r.label)).toEqual(["90%", "200%", "50%", "25%"]);
    expect(rows.map((r) => r.scale)).toEqual([0.9, 1, 0.5, 0.25]);
  });

  test("a macro with no logged day reads as a dash", () => {
    const rows = bentoMacroRows(week(0, 0), targets, []);
    expect(rows.map((r) => r.label)).toEqual(["—", "—", "—", "—"]);
    expect(rows.map((r) => r.scale)).toEqual([0, 0, 0, 0]);
  });
});

describe("weightTrend", () => {
  const w = (kg: number, d: number) => ({ weight_kg: kg, logged_at: `2026-11-${String(d).padStart(2, "0")}T07:00:00Z` });

  test("fewer than three weigh-ins say nothing about a trend", () => {
    expect(weightTrend([w(80, 2), w(81, 1)])).toEqual({ kind: "none" });
    expect(weightTrend([])).toEqual({ kind: "none" });
  });

  test("a flat line is steady", () => {
    expect(weightTrend([w(80, 3), w(80, 2), w(80, 1)])).toEqual({ kind: "steady" });
  });

  test("judged on the last three weeks before the newest weigh-in, so the order matters", () => {
    // Newest first. A weigh-in from October is outside the window: the three
    // flat November ones are the current trend.
    const october = { weight_kg: 90, logged_at: "2026-10-01T07:00:00Z" };
    expect(weightTrend([w(80, 15), w(80, 8), w(80, 1), october])).toEqual({ kind: "steady" });
  });

  test("a loss is signed minus, as the Weight sheet signs it; a gain plus", () => {
    // Newest first, as the body store keeps them.
    const losing = weightTrend([w(79, 15), w(80, 8), w(81, 1)]);
    expect(losing.kind).toBe("down");
    expect(losing).toMatchObject({ rate: expect.stringMatching(/^-\d/) });
    const gaining = weightTrend([w(81, 15), w(80, 8), w(79, 1)]);
    expect(gaining.kind).toBe("up");
    expect(gaining).toMatchObject({ rate: expect.stringMatching(/^\+\d/) });
    if (losing.kind === "down" && gaining.kind === "up") expect(losing.rate.slice(1)).toBe(gaining.rate.slice(1));
  });
});

describe("trainingSummary", () => {
  const now = new Date(2026, 11, 7, 20, 0).getTime(); // 7 Dec, 20:00 local
  const session = (date: string, groups: string[], loggedAt = now) => ({
    session_date: date,
    sets: groups.map((category) => ({ category, logged_at: new Date(loggedAt).toISOString() })),
  });

  test("sessions from the last seven calendar days, today included", () => {
    const sessions = [session("2026-12-07", []), session("2026-12-01", []), session("2026-11-30", [])];
    expect(trainingSummary(sessions, now).sessions).toBe(2);
  });

  test("the first group, in the muscle map's order, with nothing this week", () => {
    expect(trainingSummary([session("2026-12-07", ["Chest", "Legs"])], now).neglected).toBe("Back");
    expect(trainingSummary([session("2026-12-07", ["chest", "back"])], now).neglected).toBe("Legs");
  });

  test("every group covered: nothing to point at", () => {
    const all = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"];
    expect(trainingSummary([session("2026-12-07", all)], now)).toEqual({ sessions: 1, neglected: null });
  });

  test("sets older than the seven-day window do not cover a group", () => {
    const old = session("2026-11-20", ["Chest"], now - 10 * 86400000);
    expect(trainingSummary([old], now)).toEqual({ sessions: 0, neglected: "Chest" });
  });

  test("no sessions", () => {
    expect(trainingSummary([], now)).toEqual({ sessions: 0, neglected: "Chest" });
  });
});

describe("targetReview", () => {
  test(`${TARGET_REVIEW_MIN_DAYS} complete days over by more than 10% in a row`, () => {
    expect(targetReview(week(2300, 2300, 2300, 2300, 2300, 0), 2000)).toEqual({ direction: "over", count: 5 });
    expect(targetReview(week(2300, 2300, 2300, 2300, 0), 2000)).toBeNull();
  });

  test("today counts once it has a log, and is skipped while it has none", () => {
    expect(targetReview(week(2300, 2300, 2300, 2300, 2300), 2000)).toEqual({ direction: "over", count: 5 });
    expect(targetReview(week(2300, 2300, 2300, 2300, 0), 2000)).toBeNull();
    expect(targetReview(week(2300, 2300, 2300, 2300, 2300, 2300, 0), 2000)).toEqual({ direction: "over", count: 6 });
  });

  test("an empty past day ends the run", () => {
    expect(targetReview(week(2300, 2300, 0, 2300, 2300, 2300, 2300), 2000)).toBeNull();
  });

  test("under by more than 15%", () => {
    expect(targetReview(week(1500, 1500, 1500, 1500, 1500, 0), 2000)).toEqual({ direction: "under", count: 5 });
  });

  test("the boundaries themselves are not over or under", () => {
    expect(targetReview(week(2200, 2200, 2200, 2200, 2200), 2000)).toBeNull();
    expect(targetReview(week(1700, 1700, 1700, 1700, 1700), 2000)).toBeNull();
    expect(targetReview(week(2201, 2201, 2201, 2201, 2201), 2000)).toEqual({ direction: "over", count: 5 });
    expect(targetReview(week(1699, 1699, 1699, 1699, 1699), 2000)).toEqual({ direction: "under", count: 5 });
  });

  test("a day on target, or the other way, ends the run", () => {
    expect(targetReview(week(2300, 2000, 2300, 2300, 2300, 2300), 2000)).toBeNull();
    expect(targetReview(week(1500, 2300, 2300, 2300, 2300, 2300), 2000)).toEqual({ direction: "over", count: 5 });
    expect(targetReview(week(2300, 2300, 2300, 2300, 1500, 2300), 2000)).toBeNull();
    // Under today, then five days over before it: the under day ends it.
    expect(targetReview(week(2300, 2300, 2300, 2300, 2300, 1500), 2000)).toBeNull();
  });

  test("no days", () => {
    expect(targetReview([], 2000)).toBeNull();
  });

  test("the dismissal is per day and per direction", () => {
    const days = week(2300, 2300);
    expect(targetReviewDismissKey(days, "over")).toBe(`${TARGET_REVIEW_DISMISS_KEY}:2026-12-07:over`);
    expect(targetReviewDismissKey(days, "under")).toBe(`${TARGET_REVIEW_DISMISS_KEY}:2026-12-07:under`);
  });
});

describe("bentoHooks", () => {
  test("a tile and the banner reach what progress.js handed in, and nothing before that", () => {
    openBentoDetail("macros");
    openTargetsFromReview();
    const openDetail = vi.fn();
    const openTargets = vi.fn();
    setBentoHooks({ openDetail, openTargets });
    openBentoDetail("macros");
    openTargetsFromReview();
    expect(openDetail).toHaveBeenCalledWith("macros");
    expect(openTargets).toHaveBeenCalledOnce();
  });
});
