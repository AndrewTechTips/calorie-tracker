// How the days went against the calorie target (was in js/app.js). Pure.
// Read from the logs already in memory, so Ollie can answer about the week in
// a session that never opens Progress. The streak: streak.ts.
import { type Budget, onTarget, targetOn } from "./streak";

type Logged = { log_date: string; calories: number };

/** `targets`: what each day's target was, where it is known; else `budget` says. */
export function weekAdherence(
  logs: readonly Logged[],
  budget: Budget,
  targets: readonly { date: string; target: number }[] = [],
): { adherentDays: number; loggedDays: number } {
  if (!budget.daily_calories) return { adherentDays: 0, loggedDays: 0 };
  const had = new Map(targets.map((day) => [day.date, day.target]));
  const days = new Map<string, number>();
  for (const { log_date, calories } of logs) days.set(log_date, (days.get(log_date) ?? 0) + calories);
  return { adherentDays: [...days].filter(([date, calories]) => onTarget(calories, had.get(date) ?? targetOn(budget, date, calories))).length, loggedDays: days.size };
}

/** The entry with the most calories; null when none has any. */
export function biggest<T extends { calories: number }>(logs: readonly T[]): T | null {
  return logs.reduce<T | null>((top, log) => (log.calories > (top?.calories ?? 0) ? log : top), null);
}
