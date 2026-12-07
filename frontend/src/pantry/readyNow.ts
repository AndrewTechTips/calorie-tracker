// Ready now: the user's own saved meals ranked against what is left of
// today's budget (UPGRADE_PLAN.md Phase 3.5b; was js/suggestions.js). Pure,
// client-side, no AI call: it only ever suggests meals that are already
// yours, so it works offline.
import type { SavedMeal } from "./pantryModel";

export interface Remaining {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
}

/** Up to 20% over what is left is "close enough"; past that it would
 *  mislead someone trying to stay in budget. */
export const CALORIE_OVER_BUDGET_RATIO = 1.2;
/** Below this many grams left, protein counts as met, and ranking falls back
 *  to the biggest meal that fits. */
export const MEANINGFUL_PROTEIN_GAP_G = 5;
export const FOOD_SUGGESTIONS_LIMIT = 3;

/** A multi-serving recipe's stored figures are the whole batch, but a tap
 *  logs one serving, so it is ranked and shown per serving: otherwise a
 *  4-serving 1,835 kcal batch is ruled out of a 600 kcal budget its 459 kcal
 *  portion fits, and when shown promises 1,835 and logs 459. `id` and `name`
 *  pass through, so the real meal is what gets logged. */
export function perServing(meal: SavedMeal): SavedMeal {
  // biome-ignore lint/complexity/useMathMinMax: Math.max(undefined, 1) is NaN; this is 1 for a missing value.
  const servings = meal.servings > 1 ? meal.servings : 1;
  if (servings === 1) return meal;
  return {
    ...meal,
    weight_g: meal.weight_g / servings,
    calories: meal.calories / servings,
    protein: meal.protein / servings,
    carbs: meal.carbs / servings,
    fats: meal.fats / servings,
  };
}

export type Reason = { key: "suggestions.reasonProtein"; vars: { grams: number } } | { key: "suggestions.reasonFits"; vars: { calories: number } };

export type EmptyReason = "noSavedMeals" | "budgetSpent" | "nothingFits";

export const EMPTY_TEXT: Record<EmptyReason, "suggestions.foodEmpty" | "suggestions.foodEmptyBudgetSpent" | "suggestions.foodEmptyNothingFits"> = {
  noSavedMeals: "suggestions.foodEmpty",
  budgetSpent: "suggestions.foodEmptyBudgetSpent",
  nothingFits: "suggestions.foodEmptyNothingFits",
};

/** Three different reasons can leave it empty, and they mean different
 *  things: nothing saved, the day's budget already spent ("nice work"), or
 *  nothing saved fits what is left. Saying the wrong one read as "you have
 *  not eaten today". */
export function suggestFoods(
  remaining: Remaining | null,
  savedMeals: readonly SavedMeal[],
  limit = FOOD_SUGGESTIONS_LIMIT,
): { items: { meal: SavedMeal; reason: Reason }[]; emptyReason: EmptyReason | null } {
  if (!savedMeals.length) return { items: [], emptyReason: "noSavedMeals" };
  if (!remaining || remaining.calories <= 0) return { items: [], emptyReason: "budgetSpent" };
  const proteinLeft = Math.max(remaining.protein, 0);
  const proteinIsGap = proteinLeft > MEANINGFUL_PROTEIN_GAP_G;
  const items = savedMeals
    .map(perServing)
    .filter((meal) => meal.calories > 0 && meal.calories <= remaining.calories * CALORIE_OVER_BUDGET_RATIO)
    .map((meal) => {
      const fitsCarbs = remaining.carbs > 0 ? meal.carbs <= remaining.carbs : meal.carbs <= 0;
      const fitsFats = remaining.fats > 0 ? meal.fats <= remaining.fats : meal.fats <= 0;
      return { meal, fitsBudget: fitsCarbs && fitsFats };
    })
    // Fitting the carb and fat budget outranks everything: a high-protein
    // option that blows the fat budget is not a good suggestion, only a
    // protein-heavy one. Stable sort: ties keep the saved order.
    .sort((a, b) => {
      if (a.fitsBudget !== b.fitsBudget) return a.fitsBudget ? -1 : 1;
      return proteinIsGap ? b.meal.protein - a.meal.protein : b.meal.calories - a.meal.calories;
    })
    .slice(0, limit)
    .map(({ meal }) => ({
      meal,
      reason: (proteinIsGap && meal.protein > 0
        ? { key: "suggestions.reasonProtein", vars: { grams: Math.round(Math.min(meal.protein, proteinLeft)) } }
        : { key: "suggestions.reasonFits", vars: { calories: Math.round(meal.calories) } }) as Reason,
    }));
  return { items, emptyReason: items.length ? null : "nothingFits" };
}
