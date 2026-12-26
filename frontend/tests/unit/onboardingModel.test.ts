// @vitest-environment jsdom
// The first-run onboarding's rules (src/onboarding/model.ts and
// firstStepsModel.ts), UPGRADE_PLAN.md 2.6a and 2.6b.
import { beforeEach, describe, expect, test } from "vitest";
import {
  activateFirstSteps,
  enableTips,
  FIRST_STEPS,
  type FirstStep,
  firstStepsOn,
  hideFirstSteps,
  listedSteps,
  markTipSeen,
  nextStep,
  provenSteps,
  readFirstSteps,
  readWhatsNew,
  rememberWhatsNew,
  resetTips,
  showsFirstSteps,
  showsWhatsNew,
  tipPending,
  unhideFirstSteps,
  WHATS_NEW_CUTOFF,
} from "../../src/onboarding/firstStepsModel";
import {
  AFTER_SAVE,
  answered,
  doneOnDevice,
  invalid,
  loadDraft,
  macroShares,
  markDoneOnDevice,
  needsOnboarding,
  previousStep,
  QUICK_FOODS,
  resumableDraft,
  saveDraft,
  targetsFor,
  valid,
  waterFor,
} from "../../src/onboarding/model";

beforeEach(() => localStorage.clear());

const body = { goal: "cut", sex: "male", age: "30", height: "180", weight: "80", activity: "moderate" } as const;

describe("answers", () => {
  test("numbers are read leniently and only inside their range", () => {
    expect(valid({ weight: "64,5" }, "weight")).toBe(64.5);
    expect(valid({ age: " 30 " }, "age")).toBe(30);
    expect(valid({ age: "7" }, "age")).toBeNull();
    expect(valid({ height: "" }, "height")).toBeNull();
    expect(invalid({ height: "" }, "height")).toBe(false);
    expect(invalid({ height: "1" }, "height")).toBe(true);
  });

  test("each answer heats one segment; a typed target heats them all", () => {
    expect(answered({})).toEqual([false, false, false, false, false, false]);
    expect(answered({ goal: "cut", age: "30", weight: "999" })).toEqual([true, false, true, false, false, false]);
    expect(answered({ ...body }).every(Boolean)).toBe(true);
    expect(answered({ manualCalories: "2400" }).every(Boolean)).toBe(true);
    expect(answered({ manualCalories: "50" }).some(Boolean)).toBe(false);
  });

  test("targets come from Mifflin-St Jeor once everything is known", () => {
    expect(targetsFor({ ...body, activity: undefined })).toBeNull();
    expect(targetsFor({ ...body })).toEqual({ calories: 2207, protein: 176, carbs: 238, fats: 61 });
  });

  test("a typed target splits its macros, protein capped at 40% of the day", () => {
    const t = targetsFor({ goal: "maintain", manualCalories: "2400" });
    expect(t).toEqual({ calories: 2400, protein: 180, carbs: 269, fats: 67 });
    const heavy = targetsFor({ goal: "cut", manualCalories: "1200", weight: "150" });
    expect(heavy?.protein).toBe(120);
    expect(targetsFor({ manualCalories: "abc" })).toBeNull();
  });

  test("macro shares add up to the whole ring", () => {
    const s = macroShares({ calories: 2000, protein: 150, carbs: 200, fats: 67 });
    expect(s.protein + s.carbs + s.fats).toBeCloseTo(1);
  });

  test("water is 35 ml/kg in whole glasses, within 1.5-4 l", () => {
    expect(waterFor({ weight: "80" })).toBe(2750);
    expect(waterFor({ weight: "35" })).toBe(1500);
    expect(waterFor({ weight: "200" })).toBe(4000);
    expect(waterFor({})).toBeNull();
  });

  test("Back from the payoff returns to the form a typed target came from", () => {
    expect(previousStep("payoff", { manualCalories: "2400" })).toBe("about");
    expect(previousStep("payoff", {})).toBe("activity");
    expect(previousStep("hello", {})).toBeNull();
  });
});

describe("who sees it", () => {
  const fresh = { onboardingCompletedAt: null, daysLogged: 0, hasLogs: false, completedOnDevice: false };
  test("only an account with no record and no history", () => {
    expect(needsOnboarding(fresh)).toBe(true);
    expect(needsOnboarding({ ...fresh, onboardingCompletedAt: "2026-12-01T10:00:00Z" })).toBe(false);
    expect(needsOnboarding({ ...fresh, onboardingCompletedAt: undefined, daysLogged: 3 })).toBe(false);
    expect(needsOnboarding({ ...fresh, hasLogs: true })).toBe(false);
    expect(needsOnboarding({ ...fresh, completedOnDevice: true })).toBe(false);
  });

  test("a draft parked after the payoff resumes, though the server has it done", () => {
    const done = { ...fresh, onboardingCompletedAt: "2026-12-01T10:00:00Z", daysLogged: 1, hasLogs: true };
    expect(needsOnboarding({ ...done, resumable: true })).toBe(true);
    // Finished on this device wins over everything.
    expect(needsOnboarding({ ...done, resumable: true, completedOnDevice: true })).toBe(false);
  });

  test("only a saved draft past the payoff is resumable", () => {
    expect(resumableDraft("a")).toBe(false);
    saveDraft("a", { step: "about", answers: body });
    expect(resumableDraft("a")).toBe(false);
    for (const step of AFTER_SAVE) {
      saveDraft("a", { step, answers: body });
      expect(resumableDraft("a")).toBe(true);
      expect(resumableDraft("b")).toBe(false);
    }
    markDoneOnDevice("a");
    expect(resumableDraft("a")).toBe(false);
  });
});

describe("after the payoff", () => {
  test("there is no going back to the form once the targets are saved", () => {
    for (const step of AFTER_SAVE) expect(previousStep(step, body)).toBeNull();
  });

  test("every common food is internally consistent (Atwater within 15%)", () => {
    expect(new Set(QUICK_FOODS.map((f) => f.key)).size).toBe(QUICK_FOODS.length);
    for (const food of QUICK_FOODS) {
      const atwater = food.protein * 4 + food.carbs * 4 + food.fats * 9;
      expect(Math.abs(atwater - food.calories) / food.calories).toBeLessThan(0.15);
      expect(food.weight_g).toBeGreaterThan(0);
      expect(food.fiber).toBeLessThanOrEqual(food.carbs);
    }
  });
});

describe("tab tips", () => {
  test("off for an account without a record, once each when switched on", () => {
    expect(tipPending("a", "progress")).toBe(false);
    enableTips("a");
    expect(tipPending("a", "progress")).toBe(true);
    expect(tipPending("a", "dashboard")).toBe(false);
    expect(tipPending("b", "progress")).toBe(false);
    markTipSeen("a", "progress");
    expect(tipPending("a", "progress")).toBe(false);
    expect(tipPending("a", "train")).toBe(true);
    // Switching on again does not bring back what was seen.
    enableTips("a");
    expect(tipPending("a", "progress")).toBe(false);
    resetTips("a");
    expect(tipPending("a", "progress")).toBe(true);
  });

  test("a tampered record keeps only known tabs", () => {
    localStorage.setItem("ironlog_tips:a", JSON.stringify({ seen: ["progress", "<script>"] }));
    expect(tipPending("a", "progress")).toBe(false);
    expect(tipPending("a", "discover")).toBe(true);
    localStorage.setItem("ironlog_tips:a", "not json");
    expect(tipPending("a", "discover")).toBe(false);
  });
});

describe("persistence", () => {
  test("a draft resumes per account, and a corrupt one starts over", () => {
    saveDraft("a", { step: "about", answers: { age: "41" } });
    expect(loadDraft("a")).toEqual({ step: "about", answers: { age: "41" } });
    expect(loadDraft("b")).toEqual({ step: "hello", answers: {} });
    localStorage.setItem("ironlog_onboarding:a", "{nope");
    expect(loadDraft("a").step).toBe("hello");
    localStorage.setItem("ironlog_onboarding:a", JSON.stringify({ step: "elsewhere", answers: {} }));
    expect(loadDraft("a").step).toBe("hello");
  });

  test("an edited draft keeps only values this flow could have written", () => {
    localStorage.setItem(
      "ironlog_onboarding:a",
      JSON.stringify({ step: "payoff", answers: { goal: "starve", sex: "male", age: "30<script>", weight: 80, activity: "moderate" } }),
    );
    expect(loadDraft("a").answers).toEqual({ sex: "male", age: "30", activity: "moderate" });
  });

  test("finishing clears the draft and is remembered for that account only", () => {
    saveDraft("a", { step: "goal", answers: {} });
    markDoneOnDevice("a");
    expect(doneOnDevice("a")).toBe(true);
    expect(doneOnDevice("b")).toBe(false);
    expect(loadDraft("a").step).toBe("hello");
  });
});

describe("the first week", () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;
  const listed = (n: number, ...proven: FirstStep[]) => listedSteps(firstStepsOn("a", day(n), proven));

  test("off until activated, sticky once done, gone once hidden", () => {
    expect(showsFirstSteps("a")).toBe(false);
    activateFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(true);
    expect(firstStepsOn("a", day(1), provenSteps({ logCount: 0, waterMl: 250, savedMealCount: 0 })).done).toEqual(["water"]);
    // Water resets at midnight; the goal stays done.
    expect(firstStepsOn("a", day(1), provenSteps({ logCount: 1, waterMl: 0, savedMealCount: 0 })).done).toEqual(["meal", "water"]);
    activateFirstSteps("a"); // a second activation keeps progress
    expect(readFirstSteps("a")?.done).toEqual(["meal", "water"]);
    hideFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(false);
  });

  test("two goals on the first day, then a new one with each day", () => {
    activateFirstSteps("a");
    expect(listed(1)).toEqual(["meal", "water"]);
    expect(listed(1, "meal")).toEqual(["meal", "water"]); // ticked, until tomorrow
    firstStepsOn("a", day(1), ["water"]);
    for (const [i, step] of (["favourite", "ollie", "progress", "discover", "train"] as const).entries()) {
      expect(nextStep(firstStepsOn("a", day(1 + i)))).toBe(step);
      expect(listed(2 + i)).toEqual([step]);
      expect(listed(2 + i, step)).toEqual([step]);
    }
    expect(readFirstSteps("a")?.done).toEqual(FIRST_STEPS);
  });

  test("days away change nothing; what was passed by waits, but does not pile up", () => {
    activateFirstSteps("a");
    firstStepsOn("a", day(1), ["meal", "water"]);
    expect(listed(9)).toEqual(["favourite"]);
    expect(listed(20)).toEqual(["favourite", "ollie"]);
    firstStepsOn("a", day(21));
    expect(listed(22)).toEqual(["ollie", "progress", "discover"]);
  });

  test("what is done before its day is not offered again", () => {
    activateFirstSteps("a");
    expect(listed(1, "meal", "discover")).toEqual(["meal", "water", "discover"]);
    firstStepsOn("a", day(1), ["water", "favourite"]);
    expect(listed(2)).toEqual(["ollie"]);
  });

  test("it does not outstay its welcome", () => {
    activateFirstSteps("a");
    for (let n = 1; n <= 9; n++) expect(firstStepsOn("a", day(n)).hidden).toBe(false);
    expect(firstStepsOn("a", day(10)).hidden).toBe(true);
    expect(showsFirstSteps("a")).toBe(false);
  });

  test("the card from before it goes on with the next goal", () => {
    localStorage.setItem("ironlog_first_steps:a", JSON.stringify({ done: ["meal", "water"], hidden: false }));
    expect(listed(1)).toEqual(["favourite"]);
    localStorage.setItem("ironlog_first_steps:a", JSON.stringify({ done: ["meal", "water", "favourite", "ollie"], hidden: true }));
    expect(showsFirstSteps("a")).toBe(false);
  });

  test("a tampered record keeps only known goals", () => {
    localStorage.setItem("ironlog_first_steps:a", JSON.stringify({ done: ["meal", "<img>"], hidden: "yes", open: "all", days: "x", day: 3 }));
    expect(readFirstSteps("a")).toEqual({ done: ["meal"], hidden: false, open: [], days: 0, day: "", doneToday: [] });
  });
});

describe("hide and undo", () => {
  test("undo brings the card back with its progress", () => {
    activateFirstSteps("a");
    firstStepsOn("a", "2026-12-01", ["meal"]);
    hideFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(false);
    unhideFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(true);
    expect(readFirstSteps("a")?.done).toEqual(["meal"]);
  });

  test("undo never creates a card that was not there", () => {
    unhideFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(false);
  });
});

describe("what's new", () => {
  const before = new Date(WHATS_NEW_CUTOFF - 86_400_000).toISOString();
  const after = new Date(WHATS_NEW_CUTOFF + 1000).toISOString();

  test("only accounts onboarded before the cutoff see it", () => {
    expect(showsWhatsNew("a", before)).toBe(true);
    expect(showsWhatsNew("a", after)).toBe(false);
    expect(showsWhatsNew("a", null)).toBe(false);
    expect(showsWhatsNew("a", undefined)).toBe(false);
    expect(showsWhatsNew("a", "not a date")).toBe(false);
  });

  test("not on a device that already ran the new onboarding", () => {
    activateFirstSteps("a");
    expect(showsWhatsNew("a", before)).toBe(false);
  });

  test("gone once dismissed, or once both offers are taken", () => {
    rememberWhatsNew("a", { recalc: true });
    expect(showsWhatsNew("a", before)).toBe(true);
    rememberWhatsNew("a", { tips: true });
    expect(showsWhatsNew("a", before)).toBe(false);
    rememberWhatsNew("b", { closed: true });
    expect(showsWhatsNew("b", before)).toBe(false);
  });

  test("per account", () => {
    rememberWhatsNew("a", { closed: true });
    expect(showsWhatsNew("b", before)).toBe(true);
  });

  test("a tampered record reads as untouched booleans", () => {
    localStorage.setItem("ironlog_whats_new:a", JSON.stringify({ recalc: "yes", tips: 1, closed: null }));
    expect(readWhatsNew("a")).toEqual({ recalc: false, tips: false, closed: false });
    localStorage.setItem("ironlog_whats_new:a", "{broken");
    expect(readWhatsNew("a")).toEqual({ recalc: false, tips: false, closed: false });
  });
});
