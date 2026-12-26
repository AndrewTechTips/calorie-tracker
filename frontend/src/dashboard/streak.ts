// The day streak, by the same rule as backend/services/streak_service.py, which
// says why; tests/unit/parity.test.ts holds the two together (UPGRADE_PLAN.md
// 6.13). It is worked out here too so that it moves the moment a meal is
// logged, with or without a connection. No React.
import type { components } from "../api/schema";

/** A day's calories and the target it had. */
export type DayTotal = components["schemas"]["DayTotal"];
type Days = ReadonlyMap<string, DayTotal>;
type Logged = { log_date: string; calories: number };

export interface Streak {
  days: number;
  /** The missed days it was carried over, latest first. */
  bridged: string[];
}

/** Within 10% either way; streak_service.py's ADHERENCE_TOLERANCE. */
const TOLERANCE = 0.1;
const BRIDGE_EVERY_DAYS = 7;
/** Days whose meals the app holds (config.py's retention_days). */
const WINDOW_DAYS = 7;

const DAY_MS = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const daysBefore = (date: string, n: number) => new Date(at(date) - n * DAY_MS).toISOString().slice(0, 10);

export const onTarget = (calories: number, target: number): boolean => calories > 0 && target > 0 && Math.abs(calories - target) <= target * TOLERANCE;

/** The account's targets, as far as they say what a day's calories should be. */
export type Budget = Pick<components["schemas"]["TargetsResponse"], "daily_calories" | "temp_calorie_override" | "temp_override_date">;

/** The target a day is held to. One that "Trim tomorrow" lowered is good on
 *  either: the one it came nearer to, each measured against itself. The same
 *  as judged_target in backend/services/effective_targets.py, which says why. */
export function targetOn(budget: Budget | null | undefined, date: string, calories: number): number {
  const usual = budget?.daily_calories ?? 0;
  const trimmed = budget?.temp_override_date === date ? budget.temp_calorie_override : null;
  if (trimmed == null || Math.abs(calories - trimmed) * usual >= Math.abs(calories - usual) * trimmed) return usual;
  return trimmed;
}

/** `history`: the server's, with the target each day had. The meals of the
 *  last week are here, so its days are counted from them. `budget`: for today,
 *  and for a day the server has not heard of yet. */
export function dayTotals(history: readonly DayTotal[], logs: readonly Logged[], budget: Budget | null | undefined, today: string): Map<string, DayTotal> {
  const days = new Map(history.map((day) => [day.date, day]));
  const eaten = new Map<string, number>();
  for (const { log_date, calories } of logs) eaten.set(log_date, (eaten.get(log_date) ?? 0) + calories);
  for (let n = 0; n < WINDOW_DAYS; n++) {
    const date = daysBefore(today, n);
    const calories = eaten.get(date) ?? 0;
    const had = n === 0 ? undefined : days.get(date)?.target;
    if (calories > 0) days.set(date, { date, calories, target: had ?? targetOn(budget, date, calories) });
    else days.delete(date);
  }
  return days;
}

export function streakOn(days: Days, today: string): Streak {
  const good = (date: string) => {
    const day = days.get(date);
    return !!day && onTarget(day.calories, day.target);
  };
  let first = today;
  for (const date of days.keys()) if (date < first) first = date;

  let count = good(today) ? 1 : 0;
  const bridged: string[] = [];
  let missed: string | null = null;
  let lastMissed: string | null = null;
  for (let date = daysBefore(today, 1); date >= first; date = daysBefore(date, 1)) {
    if (good(date)) {
      count++;
      if (missed) bridged.push(missed);
      missed = null;
    } else if (lastMissed && at(lastMissed) - at(date) < BRIDGE_EVERY_DAYS * DAY_MS) {
      break;
    } else {
      missed = lastMissed = date;
    }
  }
  return { days: count, bridged };
}

/** The longest there was in these days, today's included: what was earned
 *  is not taken back by a missed day. */
export const bestStreak = (days: Days, today: string): number =>
  [...days.keys()].reduce((best, date) => (date < today ? Math.max(best, streakOn(days, date).days) : best), streakOn(days, today).days);
