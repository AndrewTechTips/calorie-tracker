// Keeping something logged as a saved meal: the Journal's "Save as…" and the
// Pantry's "+ New" (UPGRADE_PLAN.md Phase 3.8f; was in js/app.js). No React;
// the view is SaveChoiceSheet in SmallSheets.tsx.
import { api } from "../../js/api.js";
import { currentQueueOwner } from "../../js/db.js";
import { attachPhotoFromLog } from "../../js/savedMealPhotos.js";
import { showToast } from "../../js/ui.js";
import { t } from "../i18n";
import type { SavedMeal } from "../pantry/pantryModel";
import { findLog, type FoodLog, type NewLog } from "./foodLogs";
import { loadSmallSheets } from "./smallSheetsMount";

export type MealType = "meal" | "product";
/** A log, or what is about to be one. */
export type Keepable = NewLog & { id?: string };

interface Host {
  /** A logged entry with its breakdown fetched; as it was if it cannot be. */
  withIngredients(log: Keepable): Promise<Keepable>;
  /** Shows a new saved meal. */
  added(meal: SavedMeal): Promise<unknown>;
}
let host: Host;
export function initSaveMeal(h: Host): void {
  host = h;
}

/** The log being asked about; null when the choice is closed. */
let choosing: FoodLog | null = null;
const listeners = new Set<() => void>();
export const getSaveChoice = () => choosing;
export function subscribeSaveChoice(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(log: FoodLog | null): void {
  choosing = log;
  for (const fn of listeners) fn();
}
export function askHowToSave(log: FoodLog): void {
  loadSmallSheets();
  set(log);
}
export const closeSaveChoice = (): void => set(null);
export function chooseType(type: MealType): void {
  const log = choosing;
  if (!log) return; // a second tap
  set(null);
  saveMeal(log, type);
}

/** Whether it was saved; says so either way. */
export async function saveMeal(from: Keepable, type: MealType): Promise<boolean> {
  const owner = currentQueueOwner();
  const log = await host.withIngredients(from);
  try {
    const created = (await api.saveMeal({
      name: log.food_name,
      weight_g: log.weight_g,
      calories: log.calories,
      protein: log.protein,
      carbs: log.carbs,
      fats: log.fats,
      fiber: log.fiber,
      sugar: log.sugar,
      sodium: log.sodium,
      ingredients: log.ingredients || undefined,
      type,
    })) as SavedMeal;
    if (owner !== currentQueueOwner()) return true; // signed out meanwhile
    // Its scan's photo, if it had one. Before the Pantry paints it.
    if (log.id) await attachPhotoFromLog(created.id, findLog(log.id)?.id ?? log.id).catch(() => {});
    await host.added(created);
    showToast(t("toast.savedAsFavorite"), "success");
    return true;
  } catch (err) {
    if (owner === currentQueueOwner()) showToast((err as Error).message || t("toast.couldNotSaveFavorite"), "error");
    return false;
  }
}
