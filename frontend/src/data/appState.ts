// What the app holds in memory for the account signed in (UPGRADE_PLAN.md
// Phase 3.9d; was the `state` object of js/app.js). No React, no DOM.
//
// Slices are replaced, never changed in place: the shared query cache
// (cacheBridge.ts) and React tell a change by its reference. After changing
// one, call src/app/render.ts's render().
import type { components } from "../api/schema";
import type { Water } from "../dashboard/water";
import { localDateStr } from "../lib/dates";
import { computeDailyTotals } from "../lib/nutritionMath";
import type { FoodLog } from "../log/foodLogs";

type S = components["schemas"];
export type Targets = S["TargetsResponse"];
export type SavedMeal = S["SavedMealResponse"];
export type CustomFood = S["CustomFoodResponse"];
export type DayState = S["DayStateResponse"];
export type Pet = Pick<S["PetStateResponse"], "hearts" | "mood" | "max_hearts">;

export interface AppState {
  /** Null until this account's have loaded: nothing is drawn before. */
  targets: Targets | null;
  /** The whole kept window (7 days), newest first. */
  logs: FoodLog[];
  water: Water;
  savedMeals: SavedMeal[];
  /** My Foods, asked for when the Pantry is first opened. Until then it is
   *  not known to be empty, and must not be shown as such. */
  customFoods: CustomFood[];
  customFoodsLoaded: boolean;
  /** Which day the server says it is, and whether it was ended. */
  dayState: DayState | null;
  pet: Pet;
}

const empty = (): AppState => ({
  targets: null,
  logs: [],
  water: { total_ml: 0, target_ml: 3000, entries: [] },
  savedMeals: [],
  customFoods: [],
  customFoodsLoaded: false,
  dayState: null,
  pet: { hearts: 4, mood: "happy", max_hearts: 4 },
});

export const state: AppState = empty();

/** The device's own date when the server last said which day it is. */
let dayKnownOn: string | null = null;

/** Sign-out: nothing of this account stays. */
export function resetState(): void {
  Object.assign(state, empty());
}

// --------------------------------------------------------------------- the day
/** What the server said about the day, and when (now, unless it was kept). */
export function setDayState(day: DayState, heardAt: Date = new Date()): void {
  state.dayState = day;
  dayKnownOn = localDateStr(heardAt);
}

/** The day new food goes into and the dashboard shows. The server's word,
 *  which follows the profile's time zone; the device's until it comes. */
export const todayDate = (): string => state.dayState?.date || localDateStr();

/** Midnight has passed on this device since the server last said which day it
 *  is, and it cannot be asked: starts the new day here, open and with no
 *  water in it, so that yesterday is not shown, or logged into, as today.
 *  Whether it did. */
export function turnPage(): boolean {
  const today = localDateStr();
  if (!state.dayState || dayKnownOn === today) return false;
  setDayState({ ...state.dayState, date: today, ended: false });
  state.water = { total_ml: 0, target_ml: state.water.target_ml, entries: [] };
  if (state.targets) {
    // A trimmed budget is for its own day (backend: effective_targets.py).
    const { daily_calories, temp_calorie_override, temp_override_date } = state.targets;
    const effective = temp_override_date === today ? (temp_calorie_override ?? daily_calories) : daily_calories;
    state.targets = { ...state.targets, effective_daily_calories: effective };
  }
  return true;
}

/** Ended with "End day": only that day itself takes no more food. */
export const isDayLocked = (date: string = todayDate()): boolean => !!state.dayState?.ended && date === state.dayState.date;

export function todaysLogs(): FoodLog[] {
  const today = todayDate();
  return state.logs.filter((log) => log.log_date === today);
}
export const todaysTotals = () => computeDailyTotals(todaysLogs());

/** Today's budget: the daily one, unless "Trim tomorrow" set another for
 *  today. For how today is going; the streak and the week are judged against
 *  daily_calories itself, so what counts as a good day does not move. */
export const calorieTarget = (): number => state.targets?.effective_daily_calories ?? state.targets?.daily_calories ?? 0;
