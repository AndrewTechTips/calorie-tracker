// @vitest-environment jsdom
// The first-run onboarding's rules (src/onboarding/model.ts and
// firstStepsModel.ts), UPGRADE_PLAN.md 2.6a and 2.6b.
import { beforeEach, describe, expect, test } from "vitest";
import {
  activateFirstSteps,
  enableTips,
  hideFirstSteps,
  markTipSeen,
  provenSteps,
  readFirstSteps,
  rememberDone,
  resetTips,
  showsFirstSteps,
  tipPending,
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

describe("first steps", () => {
  test("off until activated, sticky once done, gone once hidden", () => {
    expect(showsFirstSteps("a")).toBe(false);
    activateFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(true);
    expect(rememberDone("a", provenSteps({ logCount: 0, waterMl: 250, savedMealCount: 0 })).done).toEqual(["water"]);
    // Water resets at midnight; the step stays done.
    expect(rememberDone("a", provenSteps({ logCount: 1, waterMl: 0, savedMealCount: 0 })).done).toEqual(["meal", "water"]);
    activateFirstSteps("a"); // a second activation keeps progress
    expect(readFirstSteps("a")?.done).toEqual(["meal", "water"]);
    hideFirstSteps("a");
    expect(showsFirstSteps("a")).toBe(false);
  });

  test("a tampered record keeps only known steps", () => {
    localStorage.setItem("ironlog_first_steps:a", JSON.stringify({ done: ["meal", "<img>"], hidden: "yes" }));
    expect(readFirstSteps("a")).toEqual({ done: ["meal"], hidden: false });
  });
});
