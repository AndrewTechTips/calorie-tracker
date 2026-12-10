// The recipe builder's arithmetic (UPGRADE_PLAN.md Phase 3.5b; was js/app.js's
// computeRecipeTotals and the recipe form's submit). A recipe is two or more
// saved meals summed into one new saved meal; the backend does not know or
// need to know how its numbers were derived.
import { roundTo1 } from "../../js/nutritionMath.js";
import type { SavedMeal } from "./pantryModel";

const round1 = roundTo1 as (n: number) => number;

export interface RecipeTotals {
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

export function recipeTotals(selected: readonly SavedMeal[]): RecipeTotals {
  return selected.reduce<RecipeTotals>(
    (acc, m) => ({
      weight_g: acc.weight_g + m.weight_g,
      calories: acc.calories + m.calories,
      protein: acc.protein + m.protein,
      carbs: acc.carbs + m.carbs,
      fats: acc.fats + m.fats,
      fiber: acc.fiber + (m.fiber || 0),
      sugar: acc.sugar + (m.sugar || 0),
      sodium: acc.sodium + (m.sodium || 0),
    }),
    { weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0 },
  );
}

/** At least 1 (an empty or nonsense field is one serving). */
export const servingsOf = (raw: string) => Math.max(Number(raw) || 1, 1);

/** Two or more, not one: a "recipe" of one saved meal is only a copy of it. */
export const canSaveRecipe = (selected: readonly SavedMeal[], name: string) => selected.length >= 2 && name.trim().length > 0;

/** What POST /meals is sent. The stored figures stay the whole batch, as for
 *  every saved meal; `servings` only changes how logging it behaves. Each
 *  combined meal becomes its own ingredient row: the breakdown is known. */
export function recipePayload(selected: readonly SavedMeal[], name: string, servingsRaw: string) {
  const totals = recipeTotals(selected);
  return {
    name: name.trim(),
    weight_g: Math.round(totals.weight_g),
    calories: Math.round(totals.calories),
    protein: round1(totals.protein),
    carbs: round1(totals.carbs),
    fats: round1(totals.fats),
    fiber: round1(totals.fiber),
    sugar: round1(totals.sugar),
    sodium: round1(totals.sodium),
    ingredients: selected.map((m) => ({
      food_name: m.name,
      weight_g: m.weight_g,
      calories: m.calories,
      protein: m.protein,
      carbs: m.carbs,
      fats: m.fats,
      fiber: m.fiber || 0,
      sugar: m.sugar || 0,
      sodium: m.sodium || 0,
    })),
    type: "meal" as const,
    servings: servingsOf(servingsRaw),
  };
}
