// The AI Coach's on-device answers (UPGRADE_PLAN.md Phase 3.6c; was
// js/aiCoach.js): today's opening insight and the quick questions, answered
// from numbers already in memory. No AI call, no cost, works offline.
// src/app/render.ts and the Progress tab push the context; nothing here fetches.
import { t as legacyT } from "../../js/i18n.js";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

export interface CoachContext {
  caloriesLeft: number;
  targetCalories: number;
  streak: number;
  weekAdherentDays: number;
  weekLoggedDays: number;
  waterMl: number;
  waterTargetMl: number;
  topFoodName: string | null;
  topFoodCalories: number;
  proteinLeft: number;
  proteinTarget: number;
  loggedToday: boolean;
  weightForecast: { ratePerWeek: number; projections: { days: number; weightKg: number }[] } | null;
}

const initial: CoachContext = {
  caloriesLeft: 0,
  targetCalories: 0,
  streak: 0,
  weekAdherentDays: 0,
  weekLoggedDays: 0,
  waterMl: 0,
  waterTargetMl: 3000,
  topFoodName: null,
  topFoodCalories: 0,
  proteinLeft: 0,
  proteinTarget: 0,
  loggedToday: false,
  weightForecast: null,
};
let context = initial;

export function setContext(next: Partial<CoachContext>): void {
  context = { ...context, ...next };
}

/** Sign-out: the next account's numbers arrive with its first render. */
export function resetContext(): void {
  context = initial;
}

export function getContext(): CoachContext {
  return context;
}

/** Still missing more than half the protein target. */
const PROTEIN_BEHIND_THRESHOLD = 0.5;
/** Still missing more than 60% of the water target. */
const WATER_BEHIND_THRESHOLD = 0.4;
const STREAK_CALLOUT_MIN = 3;

/** The one line Ollie opens with: the most useful thing to know right now,
 *  in priority order (nothing logged, over, protein, water, a streak, fine). */
export function computeInsight(c: CoachContext = context): string {
  if (!c.loggedToday && c.topFoodName === null) return translate("aiCoach.insightNoLogs");
  if (c.caloriesLeft < -0.5) return translate("aiCoach.insightOverCalories", { over: Math.round(-c.caloriesLeft) });
  const proteinPct = c.proteinTarget > 0 ? c.proteinLeft / c.proteinTarget : 0;
  if (c.proteinTarget > 0 && proteinPct > PROTEIN_BEHIND_THRESHOLD) {
    return translate("aiCoach.insightProteinBehind", { grams: Math.round(Math.max(0, c.proteinLeft)) });
  }
  const waterPct = c.waterTargetMl > 0 ? (c.waterTargetMl - c.waterMl) / c.waterTargetMl : 0;
  if (waterPct > WATER_BEHIND_THRESHOLD) return translate("aiCoach.insightWaterBehind", { ml: Math.round(Math.max(0, c.waterTargetMl - c.waterMl)) });
  if (c.streak >= STREAK_CALLOUT_MIN) return translate("aiCoach.insightStreak", { days: c.streak });
  return translate("aiCoach.insightOnTrack", { left: Math.round(Math.max(0, c.caloriesLeft)) });
}

export interface QuickQuestion {
  key: "caloriesLeft" | "streak" | "weekProgress" | "water" | "topFood" | "weightForecast";
  answer: (c?: CoachContext) => string;
}

export const QUESTIONS: QuickQuestion[] = [
  {
    key: "caloriesLeft",
    answer: (c = context) =>
      translate("aiCoach.aCaloriesLeft", { left: Math.round(Math.max(0, c.caloriesLeft)), target: Math.round(c.targetCalories) }),
  },
  {
    key: "streak",
    answer: (c = context) => (c.streak > 0 ? translate("aiCoach.aStreakActive", { days: c.streak }) : translate("aiCoach.aStreakNone")),
  },
  {
    key: "weekProgress",
    answer: (c = context) =>
      c.weekLoggedDays > 0
        ? translate("aiCoach.aWeekProgress", { adherent: c.weekAdherentDays, logged: c.weekLoggedDays })
        : translate("aiCoach.aWeekProgressNone"),
  },
  {
    key: "water",
    answer: (c = context) =>
      translate("aiCoach.aWater", { ml: Math.round(c.waterMl).toLocaleString(), target: Math.round(c.waterTargetMl).toLocaleString() }),
  },
  {
    key: "topFood",
    answer: (c = context) =>
      c.topFoodName ? translate("aiCoach.aTopFood", { name: c.topFoodName, calories: Math.round(c.topFoodCalories) }) : translate("aiCoach.aTopFoodNone"),
  },
  {
    key: "weightForecast",
    answer: (c = context) => {
      const forecast = c.weightForecast;
      if (!forecast) return translate("aiCoach.aWeightForecastNone");
      if (Math.abs(forecast.ratePerWeek) < 0.05) return translate("aiCoach.aWeightForecastFlat");
      // Without a 30-day point there is no sentence to finish.
      const in30 = forecast.projections.find((p) => p.days === 30);
      if (!in30) return translate("aiCoach.aWeightForecastNone");
      return translate("aiCoach.aWeightForecast", {
        direction: forecast.ratePerWeek > 0 ? translate("aiCoach.forecastUp") : translate("aiCoach.forecastDown"),
        rate: Math.abs(forecast.ratePerWeek),
        weight: in30.weightKg,
      });
    },
  },
];

/** The header avatar waves along with Ollie's line. */
export function waveOllie(): void {
  const btn = document.getElementById("ai-coach-btn");
  if (!btn) return;
  btn.classList.remove("waving");
  void btn.offsetWidth;
  btn.classList.add("waving");
  setTimeout(() => btn.classList.remove("waving"), 700);
}
