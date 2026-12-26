// The AI Coach's on-device answers (was
// js/aiCoach.js): today's opening insight and the quick questions, answered
// from numbers already in memory. No AI call, no cost, works offline.
// src/app/render.ts and the Progress tab push the context; nothing here fetches.
import { getLanguage, getLocale, translate } from "../i18n/runtime";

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

/** More than half the protein target still to go, and the day half over: before
 *  that everybody has it all ahead of them. */
const PROTEIN_LEFT_SHARE = 0.5;
const PROTEIN_FROM_HOUR = 14;
/** More than 60% of the water still to go, from midday on. */
const WATER_LEFT_SHARE = 0.6;
const WATER_FROM_HOUR = 12;
const STREAK_CALLOUT_MIN = 3;
/** This near the target is at the target: the ring says the same. */
const AT_TARGET_KCAL = 50;
const GLASS_ML = 250;

const number = (n: number) => Math.round(n).toLocaleString(getLocale());

/** "o zi", "5 zile", "20 de zile". */
function counted(what: "days" | "glasses", n: number): string {
  const form = new Intl.PluralRules(getLanguage()).select(n);
  return translate(`coach.${what}${form === "one" ? "One" : form === "few" ? "Few" : "Other"}`, { n });
}

type Opening = "Night" | "Morning" | "Midday" | "Evening" | "Over" | "Protein" | "Water" | "Streak" | "Fine" | "Done";

/** The one line Ollie opens with: the most useful thing to say right now, in
 *  priority order (nothing logged, over, protein, water, a streak, fine). Each
 *  has two wordings, or he greets a regular with the same sentence for weeks. */
export function computeInsight(c: CoachContext = context, now = new Date(), random: () => number = Math.random): string {
  const say = (which: Opening, vars?: Record<string, string | number>) => translate(`coach.open${which}${random() < 0.5 ? 1 : 2}`, vars);
  const hour = now.getHours();
  if (!c.loggedToday && c.topFoodName === null) {
    return say(hour < 5 ? "Night" : hour < 11 ? "Morning" : hour < 18 ? "Midday" : "Evening");
  }
  if (c.caloriesLeft < -AT_TARGET_KCAL) return say("Over", { over: number(-c.caloriesLeft) });
  if (hour >= PROTEIN_FROM_HOUR && c.proteinTarget > 0 && c.proteinLeft / c.proteinTarget > PROTEIN_LEFT_SHARE) {
    return say("Protein", { grams: number(c.proteinLeft) });
  }
  const waterLeft = c.waterTargetMl - c.waterMl;
  if (hour >= WATER_FROM_HOUR && c.waterTargetMl > 0 && waterLeft / c.waterTargetMl > WATER_LEFT_SHARE) return say("Water", { ml: number(waterLeft) });
  if (c.streak >= STREAK_CALLOUT_MIN) return say("Streak", { days: counted("days", c.streak) });
  return c.caloriesLeft <= AT_TARGET_KCAL ? say("Done") : say("Fine", { left: number(c.caloriesLeft) });
}

export interface QuickQuestion {
  key: "caloriesLeft" | "streak" | "weekProgress" | "water" | "topFood" | "weightForecast";
  answer: (c?: CoachContext) => string;
}

export const QUESTIONS: QuickQuestion[] = [
  {
    key: "caloriesLeft",
    answer: (c = context) => {
      if (c.caloriesLeft < -AT_TARGET_KCAL) return translate("coach.aCaloriesOver", { over: number(-c.caloriesLeft) });
      if (c.caloriesLeft <= AT_TARGET_KCAL) return translate("coach.aCaloriesDone");
      if (c.caloriesLeft >= c.targetCalories) return translate("coach.aCaloriesAll", { target: number(c.targetCalories) });
      return translate("coach.aCaloriesLeft", { left: number(c.caloriesLeft), target: number(c.targetCalories) });
    },
  },
  {
    key: "streak",
    answer: (c = context) => {
      if (c.streak <= 0) return translate("coach.aStreakNone");
      return c.streak === 1 ? translate("coach.aStreakFirst") : translate("coach.aStreakActive", { days: counted("days", c.streak) });
    },
  },
  {
    key: "weekProgress",
    answer: (c = context) => {
      if (c.weekLoggedDays <= 0) return translate("coach.aWeekProgressNone");
      if (c.weekAdherentDays >= 7) return translate("coach.aWeekProgressAll");
      const logged = counted("days", c.weekLoggedDays);
      if (c.weekAdherentDays <= 0) return translate("coach.aWeekProgressNotYet", { logged });
      return translate("coach.aWeekProgress", { logged, adherent: counted("days", c.weekAdherentDays) });
    },
  },
  {
    key: "water",
    answer: (c = context) => {
      if (c.waterMl <= 0) return translate("coach.aWaterNone");
      const left = c.waterTargetMl - c.waterMl;
      if (left <= 0) return translate("coach.aWaterDone", { ml: number(c.waterMl) });
      return translate("coach.aWater", { ml: number(c.waterMl), left: number(left), glasses: counted("glasses", Math.ceil(left / GLASS_ML)) });
    },
  },
  {
    key: "topFood",
    answer: (c = context) =>
      c.topFoodName ? translate("coach.aTopFood", { name: c.topFoodName, calories: number(c.topFoodCalories) }) : translate("coach.aTopFoodNone"),
  },
  {
    key: "weightForecast",
    answer: (c = context) => {
      const forecast = c.weightForecast;
      if (!forecast) return translate("coach.aWeightNone");
      if (Math.abs(forecast.ratePerWeek) < 0.05) return translate("coach.aWeightFlat");
      // Without a 30-day point there is no sentence to finish.
      const in30 = forecast.projections.find((p) => p.days === 30);
      if (!in30) return translate("coach.aWeightNone");
      const kilos = (kg: number) => kg.toLocaleString(getLocale(), { maximumFractionDigits: 1 });
      return translate(forecast.ratePerWeek > 0 ? "coach.aWeightUp" : "coach.aWeightDown", {
        rate: kilos(Math.abs(forecast.ratePerWeek)),
        weight: kilos(in30.weightKg),
      });
    },
  },
];
