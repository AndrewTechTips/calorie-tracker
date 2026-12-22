// How the days went against the calorie target (was in js/app.js). Pure.
// Read from the logs already in memory, so Ollie can answer about the streak
// in a session that never opens Progress.
import { localDateStr } from "../lib/dates";

type Logged = { log_date: string; calories: number };

/** Within 10% either way. The same as trends_service.py's
 *  ADHERENCE_TOLERANCE and the weekly recap's compute_week_adherence. */
const TOLERANCE = 0.1;
const onTarget = (calories: number, target: number) => Math.abs(calories - target) <= target * TOLERANCE;

function caloriesByDay(logs: readonly Logged[]): Map<string, number> {
  const days = new Map<string, number>();
  for (const { log_date, calories } of logs) days.set(log_date, (days.get(log_date) ?? 0) + calories);
  return days;
}

export function weekAdherence(logs: readonly Logged[], target: number): { adherentDays: number; loggedDays: number } {
  if (!target) return { adherentDays: 0, loggedDays: 0 };
  const days = [...caloriesByDay(logs).values()];
  return { adherentDays: days.filter((calories) => onTarget(calories, target)).length, loggedDays: days.length };
}

/** Good days in a row up to `today`, which does not count against it while
 *  nothing is logged. Progress has its own, which a streak freeze can carry
 *  over a gap (src/progress/streakFreeze.ts): the two may differ by a day. */
export function simpleStreak(logs: readonly Logged[], target: number, today: string): number {
  if (!target) return 0;
  const days = caloriesByDay(logs);
  const day = new Date(`${today}T00:00:00`);
  if (!days.get(today)) day.setDate(day.getDate() - 1);
  let streak = 0;
  for (;;) {
    const calories = days.get(localDateStr(day)) ?? 0;
    if (calories <= 0 || !onTarget(calories, target)) return streak;
    streak++;
    day.setDate(day.getDate() - 1);
  }
}

/** The entry with the most calories; null when none has any. */
export function biggest<T extends { calories: number }>(logs: readonly T[]): T | null {
  return logs.reduce<T | null>((top, log) => (log.calories > (top?.calories ?? 0) ? log : top), null);
}
