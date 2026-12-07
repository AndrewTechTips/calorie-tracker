// The meal suggester's portion maths (UPGRADE_PLAN.md Phase 3.6b; was
// js/mealSuggester.js). Each suggestion's ingredients are rescaled from the
// weights the user dials in; what is logged is exactly what the card shows.
import { computeAggregate } from "../../js/ingredientsList.js";
import { scaleMacrosByWeight } from "../../js/nutritionMath.js";
import type { components } from "../api/schema";

export type Suggestion = components["schemas"]["MealSuggestion"];
export type Ingredient = components["schemas"]["IngredientItem"];
export type Totals = {
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  sugar: number;
  sodium: number;
};

/** A suggestion with no breakdown is its own single ingredient, so every
 *  card can be portioned the same way. */
export function normalizeIngredients(s: Suggestion): Ingredient[] {
  if (s.ingredients?.length) return s.ingredients;
  return [
    {
      food_name: s.name,
      weight_g: s.weight_g,
      calories: s.calories,
      protein: s.protein,
      carbs: s.carbs,
      fats: s.fats,
      fiber: s.fiber || 0,
      sugar: s.sugar || 0,
      sodium: s.sodium || 0,
    } as Ingredient,
  ];
}

/** One ingredient at `weight` grams: zero everything at no weight (and when
 *  the original has none to scale from). */
export function scaledIngredient(original: Ingredient, weight: number): Ingredient {
  if (!(weight > 0) || !(original.weight_g > 0)) {
    // biome-ignore lint/complexity/useMathMinMax: Math.max(NaN, 0) is NaN; an empty field must read as 0.
    return { ...original, weight_g: weight > 0 ? weight : 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0 };
  }
  return { ...original, weight_g: weight, ...scaleMacrosByWeight(original, weight) };
}

export const aggregate = (ingredients: readonly Ingredient[]) => computeAggregate(ingredients) as Totals;

/** What logging a card sends: its scaled totals and ingredients, with the
 *  zeroed ones left out (a 0 g row in a log's breakdown means nothing). Null
 *  when nothing has a weight. */
export function loggedSuggestion(original: Suggestion, ingredients: readonly Ingredient[], weights: readonly number[]) {
  const logged = ingredients.map((ing, i) => scaledIngredient(ing, weights[i] ?? 0)).filter((ing) => ing.weight_g > 0);
  const totals = aggregate(logged);
  if (!logged.length || !(totals.weight_g > 0)) return null;
  return { ...original, ...totals, ingredients: logged };
}
