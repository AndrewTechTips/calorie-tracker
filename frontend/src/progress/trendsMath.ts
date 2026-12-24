// The Calories and Macros detail sections' maths (UPGRADE_PLAN.md Phase 3.4b;
// was the middle of js/progress.js). Pure: no DOM, no i18n. The components
// translate the keys these return.
import { computeMacroContributions } from "../lib/nutritionMath";
import type { components } from "../api/schema";

type Schemas = components["schemas"];
export type TrendDay = Schemas["DayTrend"];
export type TrendLog = Pick<Schemas["DailyLogResponse"], "food_name" | "calories" | "protein" | "carbs" | "fats" | "log_date"> & {
  fiber?: number;
};
export type TrendTargets = Pick<
  Schemas["TargetsResponse"],
  "daily_calories" | "daily_protein" | "daily_carbs" | "daily_fats" | "daily_fiber"
>;

// A human reads "1g short of my protein target" or "1g over my carb budget"
// as a day they basically nailed, not a miss. The same 10% band the
// backend's streak (ADHERENCE_TOLERANCE in trends_service.py) gives calories,
// applied to every macro so "on target" means the same generous thing.
export const TARGET_TOLERANCE = 0.1;
// Fiber is a soft recommendation, not a hard floor: going over is always
// fine, and falling a bit short should not read as a miss the way being
// meaningfully under on protein does.
export const FIBER_TOLERANCE = 0.25;

/** The calorie target a chart or list is drawn against before targets load. */
export const DEFAULT_CALORIE_TARGET = 2000;

export type MacroKey = "protein" | "carbs" | "fats" | "fiber";
export type MacroDirection = "min" | "max";
export type MacroNameKey = "dashboard.protein" | "dashboard.carbs" | "dashboard.fats" | "dashboard.fiber";

// Protein and fiber are "at least" targets; carbs and fats are budgets
// (coach.js treats going over them as a caution), so "on target" means
// under for those two, or this card would reward the days coach.js warns about.
export const MACRO_CONSISTENCY_ROWS: readonly {
  key: MacroKey;
  nameKey: MacroNameKey;
  target: (t: TrendTargets) => number | null | undefined;
  direction: MacroDirection;
}[] = [
  { key: "protein", nameKey: "dashboard.protein", target: (t) => t.daily_protein, direction: "min" },
  { key: "carbs", nameKey: "dashboard.carbs", target: (t) => t.daily_carbs, direction: "max" },
  { key: "fats", nameKey: "dashboard.fats", target: (t) => t.daily_fats, direction: "max" },
  { key: "fiber", nameKey: "dashboard.fiber", target: (t) => t.daily_fiber, direction: "min" },
];

export function macroOnTarget(value: number, target: number, direction: MacroDirection, key: MacroKey): boolean {
  const tolerance = key === "fiber" ? FIBER_TOLERANCE : TARGET_TOLERANCE;
  return direction === "min" ? value >= target * (1 - tolerance) : value <= target * (1 + tolerance);
}

export interface MacroRow {
  key: MacroKey;
  nameKey: MacroNameKey;
  direction: MacroDirection;
  target: number;
  avg: number;
  pct: number;
  hitCount: number;
  loggedCount: number;
}

/** One row per macro: this week's average as a % of target, and how many of
 *  the days with any logging landed on target. An empty day is not a miss:
 *  it has nothing to average in. Fiber is not in the trends payload, so it
 *  is summed from the logs per date. */
export function computeMacroWeeklyStats(
  days: readonly TrendDay[] | null | undefined,
  targets: TrendTargets,
  logs: readonly TrendLog[] | null | undefined,
): MacroRow[] {
  const fiberByDate = new Map<string, number>();
  for (const log of logs || []) {
    fiberByDate.set(log.log_date, (fiberByDate.get(log.log_date) || 0) + (log.fiber || 0));
  }
  const loggedDays = (days || []).filter((d) => d.calories > 0);

  return MACRO_CONSISTENCY_ROWS.map((row) => {
    const target = row.target(targets) || 0;
    const values = loggedDays.map((d) => (row.key === "fiber" ? fiberByDate.get(d.date) || 0 : d[row.key] || 0));
    const avg = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
    const hitCount = target ? values.filter((v) => macroOnTarget(v, target, row.direction, row.key)).length : 0;
    return {
      key: row.key,
      nameKey: row.nameKey,
      direction: row.direction,
      target,
      avg,
      pct: target ? Math.round((avg / target) * 100) : 0,
      hitCount,
      loggedCount: values.length,
    };
  });
}

/** The card's overall figure: the rows' % of target, each capped at 100,
 *  averaged. Null when no day has any logging (nothing to say). */
export function macroConsistencyPct(rows: readonly MacroRow[]): number | null {
  if (!rows.some((r) => r.loggedCount > 0)) return null;
  return Math.round(rows.reduce((sum, r) => sum + Math.min(r.pct, 100), 0) / rows.length);
}

export type MacroInsight =
  | { kind: "good" }
  | { kind: "overTop"; macro: MacroNameKey; food: string; hit: number; total: number }
  | { kind: "weak"; macro: MacroNameKey; hit: number; total: number };

/** Which macro needs attention, and for a budget that was exceeded, which
 *  logged food drives it (the dashboard's own per-food ranking). A floor
 *  coming up short has no single culprit, so that case names the macro. */
export function computeMacroInsight(rows: readonly MacroRow[], logs: readonly TrendLog[] | null | undefined): MacroInsight | null {
  const scored = rows.filter((r) => r.loggedCount > 0 && r.target > 0).map((r) => ({ ...r, ratio: r.hitCount / r.loggedCount }));
  if (!scored.length) return null;
  const weakest = scored.reduce((min, r) => (r.ratio < min.ratio ? r : min));
  if (weakest.ratio >= 0.7) return { kind: "good" };
  if (weakest.direction === "max") {
    const top = (computeMacroContributions(logs || [], weakest.key) as { name: string }[])[0];
    if (top) return { kind: "overTop", macro: weakest.nameKey, food: top.name, hit: weakest.hitCount, total: weakest.loggedCount };
  }
  return { kind: "weak", macro: weakest.nameKey, hit: weakest.hitCount, total: weakest.loggedCount };
}

/** The week's average over days that have a log: an empty day dragging the
 *  average down would mislead. Null when nothing is logged. */
export function calorieAverage(days: readonly TrendDay[]): number | null {
  const logged = days.filter((d) => d.calories > 0);
  if (!logged.length) return null;
  return Math.round(logged.reduce((sum, d) => sum + d.calories, 0) / logged.length);
}

export type DayStatus = "adherent" | "off" | "none" | "frozen";

export function dayHasLogs(day: TrendDay): boolean {
  return day.calories > 0 || day.protein > 0 || day.carbs > 0 || day.fats > 0;
}

/** A missed day the streak was carried over reads as frozen, whatever it holds. */
export function dayStatus(day: TrendDay, frozenDate: string | null | undefined): DayStatus {
  if (day.date === frozenDate) return "frozen";
  if (!dayHasLogs(day)) return "none";
  return day.adherent ? "adherent" : "off";
}

export const TOP_FOODS_LIMIT = 5;

export interface TopFood {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  count: number;
  avgCalories: number;
  pct: number;
}

/** The window's food logs grouped by exact name and ranked by the calories
 *  they contributed: an at-a-glance breakdown, not a nutrition audit. */
export function computeTopFoods(logs: readonly TrendLog[]): TopFood[] {
  const totals = new Map<string, { calories: number; protein: number; carbs: number; fats: number; count: number }>();
  let grandTotal = 0;
  for (const log of logs) {
    grandTotal += log.calories;
    const entry = totals.get(log.food_name) || { calories: 0, protein: 0, carbs: 0, fats: 0, count: 0 };
    entry.calories += log.calories;
    entry.protein += log.protein || 0;
    entry.carbs += log.carbs || 0;
    entry.fats += log.fats || 0;
    entry.count += 1;
    totals.set(log.food_name, entry);
  }
  return [...totals.entries()]
    .map(([name, e]) => ({
      name,
      calories: e.calories,
      protein: e.protein,
      carbs: e.carbs,
      fats: e.fats,
      count: e.count,
      avgCalories: e.calories / e.count,
      pct: grandTotal > 0 ? (e.calories / grandTotal) * 100 : 0,
    }))
    .sort((a, b) => b.calories - a.calories)
    .slice(0, TOP_FOODS_LIMIT);
}

/** A row's macro bar weighted by calorie contribution (4/4/9 kcal per gram),
 *  not grams: what drives the total the row is ranked by. */
export function macroBarSegments(item: Pick<TopFood, "protein" | "carbs" | "fats">): { protein: number; carbs: number; fats: number } {
  const proteinCal = item.protein * 4;
  const carbsCal = item.carbs * 4;
  const fatsCal = item.fats * 9;
  const total = proteinCal + carbsCal + fatsCal;
  if (total <= 0) return { protein: 0, carbs: 0, fats: 0 };
  return { protein: (proteinCal / total) * 100, carbs: (carbsCal / total) * 100, fats: (fatsCal / total) * 100 };
}

// ---------------------------------------------------------------------------
// The calorie chart's geometry
// ---------------------------------------------------------------------------

export const CALORIE_CHART_HEIGHT = 152;
const TOP_PAD = 22; // headroom above the tallest bar for its value label
const BOTTOM_PAD = 20;
const GAP = 6;

export interface CalorieBar {
  date: string;
  x: number;
  width: number;
  /** 0 for a day with nothing logged: only the track is drawn. */
  height: number;
  y: number;
  over: boolean;
  today: boolean;
  calories: number;
}

export interface CalorieChartLayout {
  trackY: number;
  trackHeight: number;
  bars: CalorieBar[];
  targetY: number;
}

/** Bars scaled to 120% of the larger of the target and the biggest day, so
 *  the target line and the tallest bar's label always have room. A logged
 *  day is at least 3px tall, so a small snack still reads as a bar. The last
 *  day is today. */
export function calorieChartLayout(days: readonly TrendDay[], targetCalories: number, width: number): CalorieChartLayout {
  const chartHeight = CALORIE_CHART_HEIGHT - TOP_PAD - BOTTOM_PAD;
  const barWidth = (width - GAP * (days.length + 1)) / days.length;
  const maxVal = Math.max(targetCalories, ...days.map((d) => d.calories), 1) * 1.2;
  const bars = days.map((day, i) => {
    const height = day.calories > 0 ? Math.max((day.calories / maxVal) * chartHeight, 3) : 0;
    return {
      date: day.date,
      x: GAP + i * (barWidth + GAP),
      width: barWidth,
      height,
      y: TOP_PAD + chartHeight - height,
      over: day.calories > targetCalories,
      today: i === days.length - 1,
      calories: day.calories,
    };
  });
  return {
    trackY: TOP_PAD,
    trackHeight: chartHeight,
    bars,
    targetY: TOP_PAD + chartHeight * (1 - Math.min(targetCalories / maxVal, 1)),
  };
}

// ---------------------------------------------------------------------------
// Signatures: a refetch that brings the same data keeps the old reference
// ---------------------------------------------------------------------------

export function trendDaysSignature(days: readonly TrendDay[]): string {
  return JSON.stringify(days.map((d) => [d.date, d.calories, d.protein, d.carbs, d.fats, d.water_ml, d.adherent]));
}

export function trendTargetsSignature(targets: TrendTargets | null): string {
  return targets
    ? JSON.stringify([targets.daily_calories, targets.daily_protein, targets.daily_carbs, targets.daily_fats, targets.daily_fiber])
    : "";
}
