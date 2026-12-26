// The end of the day (UPGRADE_PLAN.md 6.14): what went well in it, and what
// tomorrow's target is. No React; the view is Hero.tsx's summary.
//
// Only what went well is put into words. What did not is in the figures, for
// whoever wants it: nobody is told off on the way to bed. And eating far under
// the target is never among the good things.
import { state, type Targets, todayDate, todaysTotals } from "../data/appState";
import { addDays } from "../lib/dates";
import { getHeader } from "../shell/whoIsIn";
import { sessionsForDate } from "../train/sessionsStore";
import type { DayTotals } from "./day";
import { onTarget } from "./streak";

export type Good = "target" | "protein" | "water" | "fiber" | "streak" | "trained" | "logged";
/** So that each still means something. */
const MOST = 3;
/** As in the header: a shorter one is not mentioned. */
const STREAK_MIN = 3;

export interface DayDone {
  totals: DayTotals;
  /** Today's own: a "Trim tomorrow" may have lowered the calories. */
  calories: number;
  targets: Pick<Targets, "daily_calories" | "daily_protein" | "daily_fiber">;
  water: { total_ml: number; target_ml: number };
  streak: number;
  trained: boolean;
}

/** The best first. Empty when nothing was written down. */
export function wentWell({ totals, calories, targets, water, streak, trained }: DayDone): Good[] {
  const reached = (amount: number, target: number | null | undefined) => !!target && amount >= target;
  const good: Good[] = [];
  if (onTarget(totals.calories, calories)) good.push("target");
  // Only a streak that today is part of, on either of its targets (streak.ts).
  if (streak >= STREAK_MIN && [calories, targets.daily_calories].some((target) => onTarget(totals.calories, target))) good.push("streak");
  if (reached(totals.protein, targets.daily_protein)) good.push("protein");
  if (trained) good.push("trained");
  if (reached(water.total_ml, water.target_ml)) good.push("water");
  if (reached(totals.fiber, targets.daily_fiber)) good.push("fiber");
  if (totals.calories > 0) good.push("logged");
  return good.slice(0, MOST);
}

export interface Tomorrow {
  calories: number;
  protein: number;
}
type Budget = Pick<Targets, "daily_calories" | "daily_protein" | "temp_calorie_override" | "temp_override_date">;
/** A trimmed budget is for the day it names (backend: effective_targets.py). */
export function tomorrowsTarget(targets: Budget, today: string): Tomorrow {
  const trimmed = targets.temp_override_date === addDays(today, 1) ? targets.temp_calorie_override : null;
  return { calories: Math.round(trimmed ?? targets.daily_calories), protein: Math.round(targets.daily_protein) };
}

/** Today, as the app knows it now. `calories`: its target. */
export function todayDone(calories: number): Good[] {
  if (!state.targets) return [];
  const trained = sessionsForDate(todayDate()).some((session) => session.sets?.length || session.cardio?.length);
  return wentWell({ totals: todaysTotals() as DayTotals, calories, targets: state.targets, water: state.water, streak: getHeader().streak, trained });
}
export const tomorrow = (): Tomorrow | null => state.targets && tomorrowsTarget(state.targets, todayDate());
