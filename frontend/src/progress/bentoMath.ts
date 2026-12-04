// The Progress bento and the target-review banner (UPGRADE_PLAN.md Phase
// 3.4c; was progress.js's renderBento and countConsecutiveDirection). Pure:
// no DOM, no i18n, the clock passed in.
import { computeWeightVerdict } from "../../js/nutritionMath.js";
import { computeMuscleHeatmap, type CountedSet, MUSCLE_HEATMAP_CATEGORIES, type MuscleGroup } from "../train/muscleStats";
import { signed } from "./bodyMath";
import { type MacroKey, computeMacroWeeklyStats, type TrendDay, type TrendLog, type TrendTargets } from "./trendsMath";

// ---------------------------------------------------------------------------
// Calories: seven thin bars in a 112 x 30 viewBox. Tinted like the full
// chart (over target vs under); an unlogged day is a 2px stub so the week
// still reads as seven days.
// ---------------------------------------------------------------------------
export const SPARK_WIDTH = 112;
export const SPARK_HEIGHT = 30;
const SPARK_GAP = 3;

export interface SparkBar {
  date: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: "under" | "over" | "empty";
}

export function sparklineBars(days: readonly TrendDay[], targetCalories: number): SparkBar[] {
  const n = days.length || 1;
  const w = (SPARK_WIDTH - SPARK_GAP * (n - 1)) / n;
  const maxVal = Math.max(targetCalories, ...days.map((d) => d.calories), 1) * 1.1;
  return days.map((d, i) => {
    const height = d.calories > 0 ? Math.max((d.calories / maxVal) * SPARK_HEIGHT, 2) : 2;
    return {
      date: d.date,
      x: i * (w + SPARK_GAP),
      y: SPARK_HEIGHT - height,
      width: Math.max(w, 1),
      height,
      kind: d.calories > targetCalories ? "over" : d.calories > 0 ? "under" : "empty",
    };
  });
}

// ---------------------------------------------------------------------------
// Macros: four mini bars, this week's average as a share of each target.
// ---------------------------------------------------------------------------
export const BENTO_MACRO_LETTERS: Record<MacroKey, string> = { protein: "P", carbs: "C", fats: "F", fiber: "Fb" };

export interface BentoMacroRow {
  key: MacroKey;
  letter: string;
  /** The bar's scaleX, 0..1: a macro over its target fills the track. */
  scale: number;
  /** "72%", or "—" for a macro with nothing logged. */
  label: string;
}

export function bentoMacroRows(
  days: readonly TrendDay[],
  targets: TrendTargets,
  logs: readonly TrendLog[] | null | undefined,
): BentoMacroRow[] {
  return computeMacroWeeklyStats(days, targets, logs).map((row) => ({
    key: row.key,
    letter: BENTO_MACRO_LETTERS[row.key],
    scale: Math.max(0, Math.min(1, row.pct / 100)),
    label: row.loggedCount > 0 ? `${row.pct}%` : "—",
  }));
}

// ---------------------------------------------------------------------------
// Weight: the latest weigh-in and the smoothed trend.
// ---------------------------------------------------------------------------
export interface WeighIn {
  weight_kg: number;
  logged_at: string;
}

export type WeightTrend =
  | { kind: "none" }
  | { kind: "steady" }
  | { kind: "down" | "up"; rate: string };

/** `weights` newest first, as the body store keeps them. The verdict's rate
 *  is a magnitude (the direction is its kind), so the sign comes from the
 *  kind: a loss reads "-0.5", as the Weight sheet's own rate does. The old
 *  tile signed the magnitude and showed every loss as "↓ +0.5". */
export function weightTrend(weights: readonly WeighIn[]): WeightTrend {
  const v = computeWeightVerdict([...weights].reverse()) as { kind: string; ratePerWeek?: number };
  if (v.kind === "steady") return { kind: "steady" };
  if (v.kind !== "down" && v.kind !== "up") return { kind: "none" };
  const magnitude = Math.abs(v.ratePerWeek ?? 0);
  return { kind: v.kind, rate: signed(v.kind === "down" ? -magnitude : magnitude) };
}

// ---------------------------------------------------------------------------
// Training: sessions in the last seven calendar days (today included) and the
// first muscle group with no sets in that window.
// ---------------------------------------------------------------------------
function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export interface TrainingSummary {
  sessions: number;
  /** null when every group was trained this week. */
  neglected: MuscleGroup | null;
}

export function trainingSummary(
  sessions: readonly { session_date: string; sets?: readonly CountedSet[] | null }[],
  now: number,
): TrainingSummary {
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const from = localIso(weekAgo);
  const count = sessions.filter((s) => s.session_date >= from).length;
  const sets = sessions.flatMap((s) => s.sets || []);
  const { counts } = computeMuscleHeatmap(sets, now);
  return { sessions: count, neglected: MUSCLE_HEATMAP_CATEGORIES.find((c) => counts[c] === 0) || null };
}

// ---------------------------------------------------------------------------
// Target review: N consecutive complete days meaningfully over (or under) the
// calorie target suggests the target itself needs a look. Today is skipped
// while it has nothing logged (the day is not over); an empty past day ends
// either run (there is nothing to judge).
// ---------------------------------------------------------------------------
export const TARGET_REVIEW_OVER_RATIO = 1.1;
export const TARGET_REVIEW_UNDER_RATIO = 0.85;
export const TARGET_REVIEW_MIN_DAYS = 5;
export const TARGET_REVIEW_DISMISS_KEY = "ironlog_target_review_dismissed";

export interface TargetReview {
  direction: "over" | "under";
  count: number;
}

export function targetReview(days: readonly TrendDay[], targetCalories: number): TargetReview | null {
  let over = 0;
  let under = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i] as TrendDay;
    if (day.calories <= 0) {
      if (i === days.length - 1) continue;
      break;
    }
    const ratio = day.calories / (targetCalories || 1);
    if (ratio > TARGET_REVIEW_OVER_RATIO && under === 0) over++;
    else if (ratio < TARGET_REVIEW_UNDER_RATIO && over === 0) under++;
    else break;
  }
  if (over >= TARGET_REVIEW_MIN_DAYS) return { direction: "over", count: over };
  if (under >= TARGET_REVIEW_MIN_DAYS) return { direction: "under", count: under };
  return null;
}

/** "Not now" holds for the rest of the day, for that direction only: a run
 *  that flips from over to under is news and shows again. */
export function targetReviewDismissKey(days: readonly TrendDay[], direction: TargetReview["direction"]): string {
  return `${TARGET_REVIEW_DISMISS_KEY}:${days[days.length - 1]?.date || ""}:${direction}`;
}
