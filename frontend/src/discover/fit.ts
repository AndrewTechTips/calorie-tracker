// The macro-fit engine (UPGRADE_PLAN.md Phase 3.3c; was the top of
// js/discover.js): one deterministic, client-side "does this plate fit what
// is left of my day" score, behind both Tonight's pick and the "More that
// fit" rail. It ranks against what the app already holds (today's remaining
// calories and protein, the goal phase, whether a workout meal was logged
// today), so there is no backend ranking call and it works offline off the
// cached catalog. Pure: the clock is passed in, so it is unit-tested.
import type { Recipe } from "./recipes";

export interface Remaining {
  calories: number;
  protein: number;
  carbs?: number;
  fats?: number;
}

export interface FitContext {
  /** What is left of today's targets; null before the first dashboard render. */
  remaining: Remaining | null;
  goalType: string;
  trainedToday: boolean;
  loggedToday: boolean;
}

export interface Fit {
  score: number;
  calorieFit: number;
  proteinClose: number;
  goalAlign: number;
  trainingBonus: number;
  proteinIsGap: boolean;
  proteinGap: number;
  isDessert: boolean;
}

export interface Ranked {
  recipe: Recipe;
  fit: Fit;
}

/** Below this many grams, protein counts as met. */
export const MEANINGFUL_PROTEIN_GAP_G = 5;
// A recipe above its goal's ceiling (a multiple of the calories left) is not
// a candidate at all: a cut tolerates almost no overshoot, a bulk day some.
const OVERSHOOT_CAP: Record<string, number> = { cut: 1.05, maintain: 1.15, bulk: 1.3 };
// How hard an over-budget (but still under the cap) recipe is penalised.
const OVERSHOOT_PENALTY: Record<string, number> = { cut: 1.0, maintain: 0.6, bulk: 0.35 };
const FIT_WEIGHTS = { calorie: 0.34, protein: 0.34, goal: 0.22, training: 0.1 };

const byGoal = (table: Record<string, number>, goal: string): number => (Object.hasOwn(table, goal) ? (table[goal] as number) : (table.maintain as number));

export const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Stable within a (UTC) calendar day and different the next, so the pick
 *  rotates day to day even when the numbers barely move, but never
 *  reshuffles within a day. Only ever breaks a near-tie (±0.02). */
export function dailyJitter(id: string, now: Date): number {
  const seed = `${id}|${now.toISOString().slice(0, 10)}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export type MealSlot = "morning" | "midday" | "evening";

/** The meal the local time of day is closest to. */
export function mealSlot(now: Date): MealSlot {
  const h = now.getHours();
  if (h < 11) return "morning";
  if (h < 16) return "midday";
  return "evening";
}

/** Scores one recipe (one standard serving) against the context. Null when
 *  it is no candidate: nothing left today, or over the goal's ceiling. */
export function fitComponents(recipe: Recipe, ctx: FitContext, now: Date): Fit | null {
  const rem = ctx.remaining;
  if (!rem || !(rem.calories > 0) || !(recipe.calories > 0)) return null;
  const cap = byGoal(OVERSHOOT_CAP, ctx.goalType);
  if (recipe.calories > rem.calories * cap) return null;

  const tags = new Set(recipe.tags);
  const isDessert = tags.has("dessert");
  const proteinGap = Math.max(rem.protein, 0);
  const proteinIsGap = proteinGap > MEANINGFUL_PROTEIN_GAP_G;

  // Peaks when the plate uses a healthy slice of what is left (~0.65), and
  // tails off when it is trivially small or pushes over.
  const cr = recipe.calories / rem.calories;
  let calorieFit: number;
  if (cr < 0.25) calorieFit = (cr / 0.25) * 0.6;
  else if (cr <= 0.9) calorieFit = 0.6 + (1 - Math.abs(cr - 0.65) / 0.4) * 0.4;
  else if (cr <= 1) calorieFit = 0.75 - ((cr - 0.9) / 0.1) * 0.25;
  else calorieFit = Math.max(0, 0.5 - ((cr - 1) / (cap - 1)) * 0.5);
  calorieFit = clamp01(calorieFit);

  // How much of the protein gap this plate closes; neutral once protein is
  // essentially met, so ranking leans on the rest instead of a few grams.
  const proteinClose = proteinIsGap ? clamp01(recipe.protein / proteinGap) : 0.5;

  let goalAlign = 0.5;
  if (ctx.goalType === "cut") {
    if (tags.has("cut")) goalAlign += 0.28;
    if (tags.has("low-calorie")) goalAlign += 0.14;
    if (tags.has("high-protein")) goalAlign += 0.12;
    if (tags.has("bulk")) goalAlign -= 0.22;
    if (isDessert) goalAlign -= 0.2;
  } else if (ctx.goalType === "bulk") {
    if (tags.has("bulk")) goalAlign += 0.26;
    if (tags.has("high-protein")) goalAlign += 0.14;
    if (tags.has("comfort-food")) goalAlign += 0.08;
    if (tags.has("low-calorie")) goalAlign -= 0.12;
  } else {
    if (tags.has("balanced")) goalAlign += 0.24;
    if (tags.has("maintain")) goalAlign += 0.16;
    if (tags.has("high-protein")) goalAlign += 0.06;
  }
  goalAlign = clamp01(goalAlign);

  // Only after a logged workout meal: protein, and real post-workout carbs.
  let trainingBonus = 0;
  if (ctx.trainedToday) {
    if (tags.has("high-protein")) trainingBonus += 0.5;
    if (recipe.carbs >= 35) trainingBonus += 0.5;
    trainingBonus = clamp01(trainingBonus);
  }

  // A soft meal-time nudge, never decisive on its own.
  const slot = mealSlot(now);
  let slotAdj = 0;
  if (slot === "morning") {
    if (tags.has("breakfast")) slotAdj += 0.12;
    if (recipe.prep_minutes > 35) slotAdj -= 0.1;
  } else if (slot === "evening" && tags.has("breakfast")) {
    slotAdj -= 0.08;
  }

  let score =
    FIT_WEIGHTS.calorie * calorieFit + FIT_WEIGHTS.protein * proteinClose + FIT_WEIGHTS.goal * goalAlign + FIT_WEIGHTS.training * trainingBonus + slotAdj;
  if (recipe.calories > rem.calories) {
    score -= ((recipe.calories - rem.calories) / rem.calories) * byGoal(OVERSHOOT_PENALTY, ctx.goalType);
  }
  if (isDessert) score -= 0.12;
  score = clamp01(score + (dailyJitter(recipe.id, now) - 0.5) * 0.04);

  return { score, calorieFit, proteinClose, goalAlign, trainingBonus, proteinIsGap, proteinGap, isDessert };
}

/** Best first. Ties prefer a savoury dish, then more protein, then a
 *  shorter cook. */
export function rankRecipesByFit(recipes: readonly Recipe[], ctx: FitContext, now: Date): Ranked[] {
  return recipes
    .map((recipe) => ({ recipe, fit: fitComponents(recipe, ctx, now) }))
    .filter((x): x is Ranked => x.fit !== null)
    .sort(
      (a, b) =>
        b.fit.score - a.fit.score ||
        Number(a.fit.isDessert) - Number(b.fit.isDessert) ||
        b.recipe.protein - a.recipe.protein ||
        a.recipe.prep_minutes - b.recipe.prep_minutes,
    );
}

/** A dessert is never the headline unless protein is met and it leaves
 *  comfortable room; otherwise "eat cake" would score as a fine fit. */
export function heroEligible({ recipe, fit }: Ranked, ctx: FitContext): boolean {
  if (!fit.isDessert) return true;
  const rem = ctx.remaining;
  return Boolean(rem) && (rem as Remaining).protein <= MEANINGFUL_PROTEIN_GAP_G && recipe.calories <= (rem as Remaining).calories * 0.6;
}

export type FitReason =
  | { key: "discover.fitReasonPostWorkout"; vars: { protein: number; carbs: number } }
  | { key: "discover.fitReasonProtein"; vars: { grams: number } }
  | { key: "discover.fitReasonCut" | "discover.fitReasonBulk" | "discover.fitReasonMaintain"; vars?: undefined }
  | { key: "discover.fitReasonCalories"; vars: { calories: number } }
  | { key: "discover.fitReasonGeneric"; vars?: undefined };

/** The one "why this plate" line: the strongest real reason wins. */
export function fitReason({ recipe, fit }: Ranked, ctx: FitContext): FitReason {
  if (fit.trainingBonus >= 0.6) {
    return { key: "discover.fitReasonPostWorkout", vars: { protein: Math.round(recipe.protein), carbs: Math.round(recipe.carbs) } };
  }
  if (fit.proteinIsGap && fit.proteinClose >= fit.goalAlign && recipe.protein >= Math.min(fit.proteinGap * 0.6, 25)) {
    return { key: "discover.fitReasonProtein", vars: { grams: Math.round(Math.min(recipe.protein, fit.proteinGap)) } };
  }
  if (fit.goalAlign >= 0.72) {
    return { key: ctx.goalType === "cut" ? "discover.fitReasonCut" : ctx.goalType === "bulk" ? "discover.fitReasonBulk" : "discover.fitReasonMaintain" };
  }
  if (fit.calorieFit >= 0.7) {
    return { key: "discover.fitReasonCalories", vars: { calories: Math.round(ctx.remaining?.calories ?? 0) } };
  }
  return { key: "discover.fitReasonGeneric" };
}

/** How many ranked candidates the hero's "Next" cycles through. */
export const PICK_CANDIDATES = 5;
/** Cards on the "More that fit" rail. */
export const RAIL_SIZE = 4;

export interface Picks {
  /** "met": today's calories are spent; "none": nothing to suggest. */
  state: "picks" | "met" | "none";
  /** The hero's candidates, best first (desserts only when eligible). */
  candidates: Ranked[];
  /** Everything that fits, best first, for the rail. */
  ranked: Ranked[];
}

export function picksFor(recipes: readonly Recipe[], ctx: FitContext, now: Date): Picks {
  if (!ctx.remaining) return { state: "none", candidates: [], ranked: [] };
  if (ctx.remaining.calories <= 0) return { state: "met", candidates: [], ranked: [] };
  const ranked = rankRecipesByFit(recipes, ctx, now);
  const candidates = ranked.filter((x) => heroEligible(x, ctx)).slice(0, PICK_CANDIDATES);
  return { state: candidates.length ? "picks" : "none", candidates, ranked };
}

/** The rail: the best that fit, without the recipe the hero shows. */
export function railFor(ranked: readonly Ranked[], heroId: string | null): Ranked[] {
  return ranked.filter((x) => x.recipe.id !== heroId).slice(0, RAIL_SIZE);
}
