// What logging a saved meal logs (UPGRADE_PLAN.md Phase 3.8f; was spelled out
// in three places in js/app.js). A saved meal's figures are the whole batch;
// one with several servings logs one of them.
import { roundTo1 } from "../../js/nutritionMath.js";
import type { SavedMeal } from "../pantry/pantryModel";
import type { NewLog } from "./foodLogs";

export const servingsIn = (meal: Pick<SavedMeal, "servings">): number => (meal.servings > 0 ? meal.servings : 1);

export function oneServing(meal: SavedMeal): NewLog {
  const n = servingsIn(meal);
  const part = (value: number | null | undefined) => (value == null || n === 1 ? (value ?? undefined) : (roundTo1(value / n) as number));
  return {
    food_name: meal.name,
    weight_g: part(meal.weight_g) as number,
    calories: n === 1 ? meal.calories : Math.round(meal.calories / n),
    protein: part(meal.protein) as number,
    carbs: part(meal.carbs) as number,
    fats: part(meal.fats) as number,
    fiber: part(meal.fiber),
    sugar: part(meal.sugar),
    sodium: part(meal.sodium),
    // The breakdown is the batch's: only a meal of one serving keeps it.
    ingredients: n === 1 ? (meal.ingredients ?? undefined) : undefined,
    source: "saved_meal",
  };
}
