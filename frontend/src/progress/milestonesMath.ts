// The Progress tab's milestones (UPGRADE_PLAN.md Phase 3.4d; was the middle
// of js/progress.js). Pure: no DOM, no i18n, no storage.
//
// Every badge is built only from data the app can honestly compute; there is
// no "earned at" table. The streak badges go by the longest one in the last 90
// days (src/dashboard/streak.ts), so a missed day takes none back. Weigh-ins,
// measurements and workouts are kept indefinitely, so their counts are
// lifetime totals.
import { FIBER_TOLERANCE, TARGET_TOLERANCE, type TrendDay, type TrendLog, type TrendTargets } from "./trendsMath";

export interface MilestoneStats {
  bestStreak: number;
  /** Logs in the retention window, with no accuracy condition: firstLog
   *  must unlock on a first snack, which the ±10% streak never would. */
  logsCount: number;
  weighInsCount: number;
  measurementsCount: number;
  savedMealsCount: number;
  workoutsCount: number;
  totalVolumeKg: number;
  balancedDaysCount: number;
  fiberStreak: number;
  waterStreak: number;
  /** Lifetime taps on Ollie, kept by src/coach/ollie3d.ts. */
  ollieTapCount: number;
  petCareStreak: number;
}

export type MilestoneTier = "bronze" | "silver" | "gold" | "platinum";

export interface MilestoneDefinition {
  key: string;
  icon: string;
  /** Presentation only (which glow an earned badge gets); never earn logic. */
  tier: MilestoneTier;
  value: (s: MilestoneStats) => number;
  target: number;
}

export const MILESTONE_DEFINITIONS: readonly MilestoneDefinition[] = [
  { key: "firstLog", icon: "🌱", tier: "bronze", value: (s) => s.logsCount, target: 1 },
  { key: "streak3", icon: "🔥", tier: "bronze", value: (s) => s.bestStreak, target: 3 },
  { key: "streak7", icon: "🏆", tier: "silver", value: (s) => s.bestStreak, target: 7 },
  { key: "streak14", icon: "🌙", tier: "gold", value: (s) => s.bestStreak, target: 14 },
  { key: "streak30", icon: "☀️", tier: "platinum", value: (s) => s.bestStreak, target: 30 },
  { key: "firstWeighIn", icon: "⚖️", tier: "bronze", value: (s) => s.weighInsCount, target: 1 },
  { key: "trackingPro", icon: "📈", tier: "silver", value: (s) => s.weighInsCount, target: 20 },
  { key: "weightVeteran", icon: "🎯", tier: "gold", value: (s) => s.weighInsCount, target: 50 },
  { key: "bodyTracker", icon: "📏", tier: "bronze", value: (s) => s.measurementsCount, target: 5 },
  { key: "precisionTracker", icon: "🧭", tier: "silver", value: (s) => s.measurementsCount, target: 20 },
  { key: "mealPrepper", icon: "⭐", tier: "bronze", value: (s) => s.savedMealsCount, target: 5 },
  { key: "mealPrepMaster", icon: "👨‍🍳", tier: "silver", value: (s) => s.savedMealsCount, target: 15 },
  { key: "firstWorkout", icon: "🏋️", tier: "bronze", value: (s) => s.workoutsCount, target: 1 },
  { key: "consistentLifter", icon: "💪", tier: "silver", value: (s) => s.workoutsCount, target: 10 },
  { key: "ironVeteran", icon: "🦾", tier: "gold", value: (s) => s.workoutsCount, target: 50 },
  // Total volume (reps x weight over every set): effort, not just entries.
  { key: "heavyHitter", icon: "🏔️", tier: "gold", value: (s) => Math.round(s.totalVolumeKg), target: 10000 },
  // The one combined badge: how many of the four tracked areas are in use.
  {
    key: "wellRounded",
    icon: "🌟",
    tier: "platinum",
    value: (s) => [s.bestStreak >= 3, s.weighInsCount >= 1, s.measurementsCount >= 1, s.workoutsCount >= 1].filter(Boolean).length,
    target: 4,
  },
  // Days with the protein target hit and fats still in check (coach.js's
  // "dialed in" day, counted across the window).
  { key: "balancedWeek", icon: "🥗", tier: "bronze", value: (s) => s.balancedDaysCount, target: 5 },
  { key: "fiberStreak", icon: "🌾", tier: "silver", value: (s) => s.fiberStreak, target: 3 },
  // Ollie's badges read the same logging the pet HUD shows ("feeding" him IS
  // logging food); only the two tap badges need a signal of their own.
  { key: "ollieFirstHello", icon: "🦉", tier: "bronze", value: (s) => s.ollieTapCount, target: 1 },
  { key: "ollieChef", icon: "🥣", tier: "bronze", value: (s) => s.logsCount, target: 1 },
  { key: "ollieHydration", icon: "💧", tier: "silver", value: (s) => s.waterStreak, target: 3 },
  { key: "ollieDevotedFriend", icon: "🐾", tier: "silver", value: (s) => s.ollieTapCount, target: 25 },
  { key: "olliePerfectCaretaker", icon: "💖", tier: "gold", value: (s) => s.petCareStreak, target: 5 },
];

export const MILESTONE_TIER_ICONS: Record<MilestoneTier, string> = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💎" };

/** The unearned badges with progress pulled to the front of the shelf. */
export const MILESTONE_CLOSEST_COUNT = 3;

// ---------------------------------------------------------------------------
// The stats the badges read
// ---------------------------------------------------------------------------

/** Days in a row, counted back from today, with `valueKey` at or above
 *  `target` (less `tolerance`). Today is skipped while it has no calories
 *  logged: the day is not over. */
export function consecutiveStreak<K extends string>(
  days: readonly ({ calories: number } & Record<K, number>)[],
  valueKey: K,
  target: number | null | undefined,
  tolerance = 0,
): number {
  if (!target || !days.length) return 0;
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i] as { calories: number } & Record<K, number>;
    if (i === days.length - 1 && !(day.calories > 0)) continue;
    if (day[valueKey] >= target * (1 - tolerance)) streak++;
    else break;
  }
  return streak;
}

/** The trends carry no fiber, so it is summed from the logs per date,
 *  aligned to the days. */
export function dailyFiber(days: readonly TrendDay[], logs: readonly TrendLog[] | null | undefined) {
  const byDate = new Map<string, number>();
  for (const log of logs || []) byDate.set(log.log_date, (byDate.get(log.log_date) || 0) + (log.fiber || 0));
  return days.map((d) => ({ date: d.date, calories: d.calories, fiber: byDate.get(d.date) || 0 }));
}

/** Fats at or under 75% of their target on a protein-target day. */
export const FATS_DISCIPLINE_THRESHOLD = 0.75;

export function countBalancedDays(days: readonly TrendDay[], targets: TrendTargets | null | undefined): number {
  const protein = targets?.daily_protein || 0;
  const fats = targets?.daily_fats || 0;
  if (!protein || !fats) return 0;
  return days.filter((d) => d.protein >= protein * (1 - TARGET_TOLERANCE) && d.fats <= fats * FATS_DISCIPLINE_THRESHOLD).length;
}

/** Days in a row that would have kept Ollie's hearts climbing: a log, the
 *  calories within the streak's ±10%, and the water target met (the same
 *  judgment as backend/services/pet_service.py's evaluate_day). */
export function petCareStreak(days: readonly TrendDay[], targets: (TrendTargets & { daily_water_ml?: number | null }) | null | undefined): number {
  const calories = targets?.daily_calories || 0;
  const water = targets?.daily_water_ml || 0;
  if (!calories || !water || !days.length) return 0;
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i] as TrendDay;
    const hasLog = day.calories > 0;
    if (i === days.length - 1 && !hasLog) continue;
    if (!hasLog) break;
    if (Math.abs(day.calories - calories) <= calories * TARGET_TOLERANCE && day.water_ml >= water) streak++;
    else break;
  }
  return streak;
}

/** 0-100: the mean of how much of the window the streak covers, the share of
 *  calorie-adherent days and the share of days with any logging. */
export function consistencyScore(days: readonly TrendDay[], streak: number): number {
  if (!days.length) return 0;
  const streakRatio = Math.min(streak / days.length, 1);
  const adherent = days.filter((d) => d.adherent).length / days.length;
  const logging = days.filter((d) => d.calories > 0).length / days.length;
  return Math.round(((streakRatio + adherent + logging) / 3) * 100);
}

export interface MilestoneInput {
  days: readonly TrendDay[];
  targets: (TrendTargets & { daily_water_ml?: number | null }) | null;
  logs: readonly TrendLog[] | null;
  bestStreak: number;
  weighInsCount: number;
  measurementsCount: number;
  savedMealsCount: number;
  sessions: readonly { sets?: readonly { weight_kg?: number | null; reps?: number | null }[] | null }[];
  ollieTapCount: number;
}

export function milestoneStats(input: MilestoneInput): MilestoneStats {
  const { days, targets, logs } = input;
  return {
    bestStreak: input.bestStreak,
    logsCount: logs?.length || 0,
    weighInsCount: input.weighInsCount,
    measurementsCount: input.measurementsCount,
    savedMealsCount: input.savedMealsCount,
    workoutsCount: input.sessions.length,
    totalVolumeKg: input.sessions.flatMap((s) => s.sets || []).reduce((sum, s) => sum + (s.weight_kg || 0) * (s.reps || 0), 0),
    balancedDaysCount: countBalancedDays(days, targets),
    fiberStreak: consecutiveStreak(dailyFiber(days, logs), "fiber", targets?.daily_fiber, FIBER_TOLERANCE),
    waterStreak: consecutiveStreak(days, "water_ml", targets?.daily_water_ml),
    ollieTapCount: input.ollieTapCount,
    petCareStreak: petCareStreak(days, targets),
  };
}

// ---------------------------------------------------------------------------
// The shelf
// ---------------------------------------------------------------------------

export interface MilestoneState {
  def: MilestoneDefinition;
  value: number;
  earned: boolean;
  /** Progress toward the target, 0..1; 0 once earned (no ring to draw). */
  frac: number;
  /** The value shown, capped at the target ("50/50", never "63/50"). */
  shown: number;
}

export function evaluateMilestones(stats: MilestoneStats): MilestoneState[] {
  return MILESTONE_DEFINITIONS.map((def) => {
    const value = def.value(stats);
    const earned = value >= def.target;
    return {
      def,
      value,
      earned,
      frac: earned || def.target <= 0 ? 0 : Math.min(value / def.target, 1),
      shown: Math.min(value, def.target),
    };
  });
}

export function milestoneFor(stats: MilestoneStats, key: string): MilestoneState | null {
  return evaluateMilestones(stats).find((m) => m.def.key === key) ?? null;
}

/** The shelf's order: the few closest unearned badges (with a ring and an
 *  "X/Y"), then the earned ones in definition order, then the rest of the
 *  locked ones, most progressed first. Nothing is hidden. */
export function shelfOrder(states: readonly MilestoneState[]) {
  const unearned = states.filter((s) => !s.earned);
  const closest = unearned
    .filter((s) => s.frac > 0.001)
    .sort((a, b) => b.frac - a.frac)
    .slice(0, MILESTONE_CLOSEST_COUNT);
  const closestKeys = new Set(closest.map((s) => s.def.key));
  return {
    closest,
    earned: states.filter((s) => s.earned),
    rest: unearned.filter((s) => !closestKeys.has(s.def.key)).sort((a, b) => b.frac - a.frac),
  };
}

/** What the shelf shows, to a thousandth of a ring: equal signatures draw
 *  the same shelf. */
export function shelfSignature(states: readonly MilestoneState[]): string {
  return states.map((s) => `${s.def.key}:${s.earned ? "E" : Math.round(s.frac * 1000)}`).join(",");
}
