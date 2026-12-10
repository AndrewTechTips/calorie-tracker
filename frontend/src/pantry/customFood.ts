// Correcting a saved food (the Pantry's "My Foods"; UPGRADE_PLAN.md Phase
// 3.8f, was in js/app.js). No React; the view is CustomFoodSheet.tsx.
//
// The values are kept per 100 g, and the form is the ingredient editor with
// one row of 100 g: the same thing. So a label that gives its values per
// 30 g can be copied as it is, by typing 30 as the weight; saving converts.
import { api } from "../../js/api.js";
import { currentQueueOwner } from "../../js/db.js";
import { showToast } from "../../js/ui.js";
import type { components } from "../api/schema";
import { t } from "../i18n";
import { createIngredientsModel, type Ingredient } from "../log/ingredientsModel";
import { loadSmallSheets } from "../log/smallSheetsMount";
import type { CustomFood } from "./pantryModel";

interface Host {
  changed(food: CustomFood): void;
  forget(food: CustomFood): void;
}
let host: Host;
export function initCustomFood(h: Host): void {
  host = h;
}

export interface CustomFoodForm {
  food: CustomFood | null;
  open: boolean;
  saving: boolean;
  /** Goes up with each opening: the form starts anew. */
  opening: number;
}
let state: CustomFoodForm = { food: null, open: false, saving: false, opening: 0 };
/** The one row of values. */
export const customFoodValues = createIngredientsModel();
const listeners = new Set<() => void>();
export const getCustomFood = () => state;
export function subscribeCustomFood(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(change: Partial<CustomFoodForm>): void {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
}

export function openCustomFood(food: CustomFood): void {
  loadSmallSheets();
  customFoodValues.setIngredients([
    {
      food_name: food.display_name,
      weight_g: 100,
      calories: food.calories_per_100g,
      protein: food.protein_per_100g,
      carbs: food.carbs_per_100g,
      fats: food.fats_per_100g,
      fiber: food.fiber_per_100g,
      sugar: food.sugar_per_100g,
      sodium: food.sodium_per_100g,
      macro_source: "user_custom", // its "Your label" chip
    },
  ]);
  set({ food, open: true, saving: false, opening: state.opening + 1 });
}
export const closeCustomFood = (): void => set({ open: false });
/** Sign-out: none of it is the next account's. */
export function resetCustomFood(): void {
  customFoodValues.setIngredients([]);
  set({ food: null, open: false, saving: false });
}

/** The row's values, whatever weight they were typed for, per 100 g. */
export function per100g(row: Ingredient, weight: number) {
  const of = (value: unknown) => Math.round((((Number(value) || 0) * 100) / weight) * 100) / 100;
  return {
    calories_per_100g: of(row.calories),
    protein_per_100g: of(row.protein),
    carbs_per_100g: of(row.carbs),
    fats_per_100g: of(row.fats),
    fiber_per_100g: of(row.fiber),
    sugar_per_100g: of(row.sugar),
    sodium_per_100g: of(row.sodium),
  };
}

/** Waits for the server, which may refuse it (a limit, a name already used). */
export async function saveCustomFood(name: string): Promise<void> {
  const { food, saving, opening } = state;
  const row = customFoodValues.getIngredients()[0];
  if (!food || !row || saving || !name.trim()) return;
  const weight = Number(row.weight_g) || 0;
  if (weight <= 0) {
    showToast(t("customFoods.weightRequired"), "error");
    return;
  }
  const owner = currentQueueOwner();
  /** Still this form, not closed and opened on another food since. */
  const here = () => state.opening === opening;
  const payload: components["schemas"]["CustomFoodUpdate"] = { display_name: name.trim(), ...per100g(row, weight) };
  set({ saving: true });
  try {
    const saved = (await api.updateCustomFood(food.id, payload)) as CustomFood;
    if (owner !== currentQueueOwner()) return; // signed out meanwhile
    host.changed(saved);
    if (here()) closeCustomFood();
    showToast(t("customFoods.updated"), "learned");
  } catch (err) {
    if (owner === currentQueueOwner()) showToast((err as Error).message || t("customFoods.updateFailed"), "error");
  } finally {
    if (here()) set({ saving: false });
  }
}

export function forgetCustomFood(): void {
  const { food } = state;
  if (!food || !state.open) return;
  closeCustomFood();
  host.forget(food);
}
