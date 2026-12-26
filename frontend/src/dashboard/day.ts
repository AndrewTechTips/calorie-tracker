// Today's food against its targets: what the top of the dashboard shows
// (UPGRADE_PLAN.md Phase 3.8c). No React; the view is Hero.tsx.
//
// src/app/render.ts hands the day over on every paint (showDay), with the calorie
// target already today's own (a "Trim tomorrow" may have lowered it).
import type { components } from "../api/schema";

export type DayLog = Pick<components["schemas"]["DailyLogResponse"], "food_name" | "calories" | "protein" | "carbs" | "fats"> & { fiber?: number };
export interface DayTargets {
  daily_calories: number;
  daily_protein: number;
  daily_carbs: number;
  daily_fats: number;
  daily_fiber: number;
  goal_type?: string | null;
}
export interface DayTotals {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
}
export interface Day {
  /** Null until this account's data is in. */
  targets: DayTargets | null;
  logs: readonly DayLog[];
  /** "End day" was pressed: nothing new can be logged until midnight. */
  ended: boolean;
  /** Back after a few days, and nothing logged since (comeback.ts). */
  comeback?: boolean;
}

export const MACROS = ["protein", "carbs", "fats", "fiber"] as const;
export type Macro = (typeof MACROS)[number];

interface Host {
  openCoach(): void;
  openTargets(): void;
  /** Both reject with the server's error. */
  endDay(): Promise<void>;
  reopenDay(): Promise<void>;
}
export let dayHost: Host;
export function initDay(h: Host): void {
  dayHost = h;
}

let day: Day = { targets: null, logs: [], ended: false };
const listeners = new Set<() => void>();
const notify = () => {
  for (const fn of listeners) fn();
};
export const getDay = () => day;
export function subscribeDay(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function showDay(next: Day): void {
  day = next;
  notify();
}

// ------------------------------------------------------------------ the ring
export const RING_RADIUS = 88;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface Ring {
  offset: number;
  over: boolean;
  /** Calories left, or over: never negative. */
  figure: number;
}
export function ringFor(calories: number, target: number): Ring {
  return {
    offset: RING_CIRCUMFERENCE * (1 - Math.min(calories / (target || 1), 1)),
    over: calories > target,
    figure: Math.abs(Math.round(target - calories)),
  };
}

// The tick on the ring: where the day would be if its calories were eaten
// evenly over the waking hours. Not the whole clock: eight hours of sleep in
// the sum put everyone "behind" from the moment they got up.
const WAKE_HOUR = 7;
const SLEEP_HOUR = 23;
const TICK_INNER = 75;
const TICK_OUTER = 99;

export function paceTick(now: Date): { x1: string; y1: string; x2: string; y2: string } {
  const hour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const fraction = Math.min(Math.max((hour - WAKE_HOUR) / (SLEEP_HOUR - WAKE_HOUR), 0), 1);
  const angle = fraction * 2 * Math.PI;
  const at = (r: number, f: (a: number) => number) => (100 + r * f(angle)).toFixed(2);
  return { x1: at(TICK_INNER, Math.cos), y1: at(TICK_INNER, Math.sin), x2: at(TICK_OUTER, Math.cos), y2: at(TICK_OUTER, Math.sin) };
}

const RING_PACE_KEY = "ironlog_ring_pace_enabled"; // the device's, not the account's
// Where storage is blocked it still works until the page goes.
let ringPace: boolean | null = null;
export function isRingPaceEnabled(): boolean {
  if (ringPace !== null) return ringPace;
  try {
    return localStorage.getItem(RING_PACE_KEY) !== "0"; // on by default
  } catch {
    return true;
  }
}
export function setRingPaceEnabled(enabled: boolean): void {
  ringPace = enabled;
  try {
    localStorage.setItem(RING_PACE_KEY, enabled ? "1" : "0");
  } catch {
    /* see above */
  }
  day = { ...day };
  notify();
}

// ---------------------------------------------------------------- the macros
/** "At least this much", as on Progress (trendsMath.ts): reaching one is good
 *  news, and so is going past it. Carbs and fats are budgets. */
export const BONUS_MACROS: ReadonlySet<Macro> = new Set<Macro>(["protein", "fiber"]);

export interface MacroState {
  scale: number;
  /** A budget passed. */
  over: boolean;
  /** An "at least" target reached, or passed. */
  bonus: boolean;
  /** Grams past the target. */
  excess: number;
}
export function macroState(macro: Macro, current: number, target: number): MacroState {
  return {
    scale: Math.min(current / (target || 1), 1),
    over: target > 0 && current > target && !BONUS_MACROS.has(macro),
    bonus: target > 0 && current >= target && BONUS_MACROS.has(macro),
    excess: Math.round(current - target),
  };
}
