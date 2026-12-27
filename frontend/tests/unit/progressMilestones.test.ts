// The Progress milestones' pure parts and their store
// (src/progress/milestonesMath.ts, milestonesStore.ts).
import { beforeEach, describe, expect, test } from "vitest";
import {
  consecutiveStreak,
  consistencyScore,
  countBalancedDays,
  dailyFiber,
  evaluateMilestones,
  MILESTONE_DEFINITIONS,
  type MilestoneStats,
  milestoneFor,
  milestoneStats,
  petCareStreak,
  shelfOrder,
  shelfSignature,
} from "../../src/progress/milestonesMath";
import { closeMilestone, getMilestones, openMilestone, resetMilestones, setMilestoneStats, shelfEntered } from "../../src/progress/milestonesStore";
import type { TrendDay, TrendLog } from "../../src/progress/trendsMath";

const day = (date: string, calories: number, rest: Partial<TrendDay> = {}): TrendDay => ({
  date,
  calories,
  protein: 0,
  carbs: 0,
  fats: 0,
  water_ml: 0,
  calories_burned: 0,
  adherent: Math.abs(calories - 2000) <= 200,
  ...rest,
});

/** Days ending on 2026-12-07, oldest first. */
const days = (...rows: [number, Partial<TrendDay>?][]) =>
  rows.map(([c, rest], i) => day(`2026-12-${String(8 - rows.length + i).padStart(2, "0")}`, c, rest));

const log = (log_date: string, fiber: number): TrendLog => ({ food_name: "x", calories: 100, protein: 0, carbs: 0, fats: 0, fiber, log_date });

const zero: MilestoneStats = {
  bestStreak: 0,
  logsCount: 0,
  weighInsCount: 0,
  measurementsCount: 0,
  savedMealsCount: 0,
  workoutsCount: 0,
  totalVolumeKg: 0,
  balancedDaysCount: 0,
  fiberStreak: 0,
  waterStreak: 0,
  ollieTapCount: 0,
  petCareStreak: 0,
};
const stats = (over: Partial<MilestoneStats> = {}): MilestoneStats => ({ ...zero, ...over });

describe("consecutiveStreak", () => {
  test("counts back from today and stops at the first miss", () => {
    const d = days([1, { water_ml: 2000 }], [1, { water_ml: 500 }], [1, { water_ml: 2000 }], [1, { water_ml: 2500 }]);
    expect(consecutiveStreak(d, "water_ml", 2000)).toBe(2);
  });
  test("an empty today is skipped, not judged; a logged today that misses ends it", () => {
    const d = days([1, { water_ml: 2000 }], [1, { water_ml: 2000 }], [0, { water_ml: 0 }]);
    expect(consecutiveStreak(d, "water_ml", 2000)).toBe(2);
    const missed = days([1, { water_ml: 2000 }], [1, { water_ml: 2000 }], [5, { water_ml: 0 }]);
    expect(consecutiveStreak(missed, "water_ml", 2000)).toBe(0);
  });
  test("an empty day before today is judged", () => {
    const d = days([1, { water_ml: 2000 }], [0, { water_ml: 0 }], [1, { water_ml: 2000 }]);
    expect(consecutiveStreak(d, "water_ml", 2000)).toBe(1);
  });
  test("the tolerance lowers the bar, and no target means no streak", () => {
    const d = days([1, { water_ml: 1500 }], [1, { water_ml: 1500 }]);
    expect(consecutiveStreak(d, "water_ml", 2000)).toBe(0);
    expect(consecutiveStreak(d, "water_ml", 2000, 0.25)).toBe(2);
    expect(consecutiveStreak(d, "water_ml", 2000, 0.24)).toBe(0);
    expect(consecutiveStreak(d, "water_ml", null)).toBe(0);
    expect(consecutiveStreak([], "water_ml", 2000)).toBe(0);
  });
});

describe("dailyFiber", () => {
  test("sums the logs per date, in the days' order, zero for a day with none", () => {
    const d = days([100], [200], [0]);
    const rows = dailyFiber(d, [log("2026-12-07", 4), log("2026-12-05", 3), log("2026-12-05", 2), log("2026-11-01", 50)]);
    expect(rows).toEqual([
      { date: "2026-12-05", calories: 100, fiber: 5 },
      { date: "2026-12-06", calories: 200, fiber: 0 },
      { date: "2026-12-07", calories: 0, fiber: 4 },
    ]);
    expect(dailyFiber(d, null).map((r) => r.fiber)).toEqual([0, 0, 0]);
  });
});

describe("countBalancedDays", () => {
  const targets = { daily_calories: 2000, daily_protein: 100, daily_carbs: 200, daily_fats: 80, daily_fiber: 30 };
  test("protein within 10% of target and fats at or under 75% of theirs", () => {
    const d = days([1, { protein: 90, fats: 60 }], [1, { protein: 89.9, fats: 10 }], [1, { protein: 150, fats: 60.1 }], [1, { protein: 100, fats: 0 }]);
    expect(countBalancedDays(d, targets)).toBe(2);
  });
  test("no protein or fats target counts nothing", () => {
    const d = days([1, { protein: 100, fats: 0 }]);
    expect(countBalancedDays(d, { ...targets, daily_fats: 0 })).toBe(0);
    expect(countBalancedDays(d, { ...targets, daily_protein: 0 })).toBe(0);
    expect(countBalancedDays(d, null)).toBe(0);
  });
});

describe("petCareStreak", () => {
  const targets = { daily_calories: 2000, daily_protein: 1, daily_carbs: 1, daily_fats: 1, daily_fiber: 1, daily_water_ml: 2000 };
  test("calories within 10% and the water met, counted back from today", () => {
    const d = days([2000, { water_ml: 2000 }], [3000, { water_ml: 2000 }], [1800, { water_ml: 2000 }], [2200, { water_ml: 2500 }], [0]);
    expect(petCareStreak(d, targets)).toBe(2);
  });
  test("an unlogged earlier day breaks it even with the water met", () => {
    const d = days([2000, { water_ml: 2000 }], [0, { water_ml: 3000 }], [2000, { water_ml: 2000 }]);
    expect(petCareStreak(d, targets)).toBe(1);
  });
  test("a day is held to the target it had", () => {
    expect(petCareStreak(days([1500, { water_ml: 2000, adherent: true }], [2000, { water_ml: 2000 }]), targets)).toBe(2);
  });
  test("short on water or on calories ends it; no target means no streak", () => {
    expect(petCareStreak(days([2000, { water_ml: 1999 }]), targets)).toBe(0);
    expect(petCareStreak(days([1799, { water_ml: 2000 }]), targets)).toBe(0);
    expect(petCareStreak(days([2000, { water_ml: 2000 }]), { ...targets, daily_water_ml: 0 })).toBe(0);
    expect(petCareStreak(days([2000, { water_ml: 2000 }]), { ...targets, daily_calories: 0 })).toBe(0);
  });
});

describe("consistencyScore", () => {
  test("the mean of the streak share, the adherent share and the logging share", () => {
    const d = days([1, { adherent: true }], [1], [0], [1, { adherent: true }]);
    // streak 1/4, adherent 2/4, logging 3/4 -> 50
    expect(consistencyScore(d, 1)).toBe(50);
    expect(consistencyScore(d, 99)).toBe(Math.round(((1 + 0.5 + 0.75) / 3) * 100));
    expect(consistencyScore([], 3)).toBe(0);
  });
});

describe("milestoneStats", () => {
  test("gathers every stat from the tab's data", () => {
    const targets = { daily_calories: 2000, daily_protein: 100, daily_carbs: 200, daily_fats: 80, daily_fiber: 20, daily_water_ml: 2000 };
    const d = days([2000, { water_ml: 2000, protein: 100, fats: 50 }], [2000, { water_ml: 2000, protein: 100, fats: 50 }]);
    const s = milestoneStats({
      days: d,
      targets,
      logs: [log("2026-12-06", 20), log("2026-12-07", 16)],
      bestStreak: 2,
      weighInsCount: 3,
      measurementsCount: 4,
      savedMealsCount: 5,
      sessions: [{ sets: [{ weight_kg: 100, reps: 5 }, { weight_kg: null, reps: 10 }] }, { sets: null }, { sets: [{ weight_kg: 20.5, reps: 2 }] }],
      ollieTapCount: 7,
    });
    expect(s).toEqual({
      bestStreak: 2,
      logsCount: 2,
      weighInsCount: 3,
      measurementsCount: 4,
      savedMealsCount: 5,
      workoutsCount: 3,
      totalVolumeKg: 541,
      balancedDaysCount: 2,
      fiberStreak: 2, // 16g is within the 25% fiber tolerance of 20g
      waterStreak: 2,
      ollieTapCount: 7,
      petCareStreak: 2,
    });
  });
  test("no targets and no logs give zeros, not errors", () => {
    const s = milestoneStats({
      days: days([0]),
      targets: null,
      logs: null,
      bestStreak: 0,
      weighInsCount: 0,
      measurementsCount: 0,
      savedMealsCount: 0,
      sessions: [],
      ollieTapCount: 0,
    });
    expect(s).toEqual(zero);
  });
});

describe("evaluateMilestones and the shelf", () => {
  test("24 badges, in the legacy definition order, with unique keys", () => {
    expect(MILESTONE_DEFINITIONS).toHaveLength(24);
    expect(new Set(MILESTONE_DEFINITIONS.map((d) => d.key)).size).toBe(24);
    expect(MILESTONE_DEFINITIONS[0]?.key).toBe("firstLog");
    expect(MILESTONE_DEFINITIONS[23]?.key).toBe("olliePerfectCaretaker");
  });
  test("earned at the target, a fraction below it, the shown value capped", () => {
    const s = stats({ weighInsCount: 63, ollieTapCount: 10, totalVolumeKg: 9999.6 });
    expect(milestoneFor(s, "weightVeteran")).toMatchObject({ earned: true, frac: 0, shown: 50, value: 63 });
    expect(milestoneFor(s, "ollieDevotedFriend")).toMatchObject({ earned: false, frac: 0.4, shown: 10 });
    // The volume is rounded before it is judged.
    expect(milestoneFor(s, "heavyHitter")).toMatchObject({ earned: true, value: 10000 });
    expect(milestoneFor(stats({ totalVolumeKg: 9999.4 }), "heavyHitter")?.earned).toBe(false);
    expect(milestoneFor(s, "nope")).toBeNull();
  });
  test("wellRounded counts the four areas in use", () => {
    expect(milestoneFor(stats({ bestStreak: 3, weighInsCount: 1, measurementsCount: 1 }), "wellRounded")).toMatchObject({ value: 3, earned: false });
    expect(milestoneFor(stats({ bestStreak: 3, weighInsCount: 1, measurementsCount: 1, workoutsCount: 1 }), "wellRounded")?.earned).toBe(true);
    expect(milestoneFor(stats({ bestStreak: 2, weighInsCount: 1, measurementsCount: 1, workoutsCount: 1 }), "wellRounded")?.value).toBe(3);
  });
  test("closest: the three most progressed unearned; then earned in order; then the rest by progress", () => {
    const s = stats({ logsCount: 1, weighInsCount: 10, measurementsCount: 4, savedMealsCount: 1, workoutsCount: 2, ollieTapCount: 1 });
    const order = shelfOrder(evaluateMilestones(s));
    // bodyTracker 4/5 .8, trackingPro 10/20 .5, wellRounded 3/4 .75 (weigh-in, measurement, workout)
    expect(order.closest.map((m) => m.def.key)).toEqual(["bodyTracker", "wellRounded", "trackingPro"]);
    expect(order.earned.map((m) => m.def.key)).toEqual(["firstLog", "firstWeighIn", "firstWorkout", "ollieFirstHello", "ollieChef"]);
    // Four tie at .2 (10/50, 4/20, 1/5, 2/10): a tie keeps the definition order.
    expect(order.rest.slice(0, 4).map((m) => m.def.key)).toEqual(["weightVeteran", "precisionTracker", "mealPrepper", "consistentLifter"]);
    const fracs = order.rest.map((m) => m.frac);
    expect(fracs).toEqual([...fracs].sort((a, b) => b - a));
    expect(order.closest.length + order.earned.length + order.rest.length).toBe(24);
  });
  test("a badge with no progress is never 'closest'", () => {
    const order = shelfOrder(evaluateMilestones(stats({ ollieTapCount: 1 })));
    // ollieDevotedFriend 1/25 = .04 is the only unearned one with progress.
    expect(order.closest.map((m) => m.def.key)).toEqual(["ollieDevotedFriend"]);
    expect(shelfOrder(evaluateMilestones(zero)).closest).toEqual([]);
  });
  test("the signature moves with an earn or a thousandth of progress, not with less", () => {
    const sig = (s: MilestoneStats) => shelfSignature(evaluateMilestones(s));
    expect(sig(stats({ totalVolumeKg: 1000 }))).toBe(sig(stats({ totalVolumeKg: 1004 })));
    expect(sig(stats({ totalVolumeKg: 1000 }))).not.toBe(sig(stats({ totalVolumeKg: 1010 })));
    expect(sig(stats({ logsCount: 0 }))).not.toBe(sig(stats({ logsCount: 1 })));
    expect(sig(stats({ logsCount: 1 }))).toBe(sig(stats({ logsCount: 5 })));
  });
});

describe("milestonesStore", () => {
  beforeEach(() => {
    closeMilestone();
    resetMilestones();
  });

  test("the first shelf plays the entrance and celebrates nothing", () => {
    const before = getMilestones().celebration;
    setMilestoneStats(stats({ logsCount: 3, weighInsCount: 1 }), 40);
    const s = getMilestones();
    expect(s.entering).toBe(true);
    expect(s.justEarned).toEqual([]);
    expect(s.celebration).toBe(before);
    expect(s.consistency).toBe(40);
  });

  test("once seen, the entrance is over, and what the shelf shows stays", () => {
    setMilestoneStats(stats({ logsCount: 1 }), 10);
    const shown = getMilestones().stats;
    shelfEntered();
    expect(getMilestones()).toMatchObject({ entering: false, stats: shown });
  });

  test("a real earn is celebrated once, in definition order, and the entrance is over", () => {
    setMilestoneStats(stats({ logsCount: 1 }), 10);
    const before = getMilestones().celebration;
    setMilestoneStats(stats({ logsCount: 1, ollieTapCount: 1, weighInsCount: 1 }), 10);
    expect(getMilestones()).toMatchObject({ entering: false, justEarned: ["firstWeighIn", "ollieFirstHello"], celebration: before + 1 });
    // The same shelf again changes nothing at all: same snapshot object.
    const snap = getMilestones();
    setMilestoneStats(stats({ logsCount: 1, ollieTapCount: 1, weighInsCount: 1 }), 10);
    expect(getMilestones()).toBe(snap);
  });

  test("progress without an earn redraws without a celebration; losing a badge is not one either", () => {
    setMilestoneStats(stats({ ollieTapCount: 1 }), 0);
    const before = getMilestones().celebration;
    setMilestoneStats(stats({ ollieTapCount: 5 }), 0);
    expect(getMilestones()).toMatchObject({ justEarned: [], celebration: before });
    setMilestoneStats(stats({ ollieTapCount: 0 }), 0);
    expect(getMilestones()).toMatchObject({ justEarned: [], celebration: before });
    // Earning it back after losing it is a new earn.
    setMilestoneStats(stats({ ollieTapCount: 1 }), 0);
    expect(getMilestones()).toMatchObject({ justEarned: ["ollieFirstHello"], celebration: before + 1 });
  });

  test("stats below the shelf's resolution still reach the detail sheet", () => {
    setMilestoneStats(stats({ totalVolumeKg: 1000 }), 0);
    setMilestoneStats(stats({ totalVolumeKg: 1004 }), 0);
    expect(getMilestones().stats?.totalVolumeKg).toBe(1004);
  });

  test("the consistency score alone updates", () => {
    setMilestoneStats(stats(), 10);
    setMilestoneStats(stats(), 55);
    expect(getMilestones().consistency).toBe(55);
  });

  test("the sheet opens only once there are stats, and keeps its key while closing", () => {
    openMilestone("streak3");
    expect(getMilestones().detailOpen).toBe(false);
    setMilestoneStats(stats(), 0);
    openMilestone("streak3");
    expect(getMilestones()).toMatchObject({ detailKey: "streak3", detailOpen: true });
    closeMilestone();
    expect(getMilestones()).toMatchObject({ detailKey: "streak3", detailOpen: false });
  });

  test("sign-out: the next account's first shelf earns nothing and the counter never goes back", () => {
    setMilestoneStats(stats(), 0);
    setMilestoneStats(stats({ logsCount: 1 }), 0);
    const counter = getMilestones().celebration;
    expect(counter).toBeGreaterThan(0);
    resetMilestones();
    expect(getMilestones()).toMatchObject({ stats: null, consistency: null, justEarned: [], celebration: counter, detailOpen: false });
    setMilestoneStats(stats({ logsCount: 1, weighInsCount: 60 }), 0);
    expect(getMilestones()).toMatchObject({ entering: true, justEarned: [], celebration: counter });
  });
});
