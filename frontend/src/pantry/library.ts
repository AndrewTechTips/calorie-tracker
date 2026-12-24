// The saved meals and My Foods: loading, showing and deleting them (was in
// js/app.js). Their screen is PantryScreen.tsx, loaded on its own; logging
// one is src/log/logging.ts's.
import { api } from "../api/api";
import { pantry, readyNowContext } from "../app/lazy";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { paintLogAgain } from "../dashboard/logAgain";
import { animateItemRemoval } from "../components/motion";
import { showToast } from "../components/toast";
import { thisVisit } from "../data/accountStorage";
import { type CustomFood, type SavedMeal, state } from "../data/appState";
import { putBack } from "../data/undo";
import { t } from "../i18n";
import { vibrate } from "../lib/haptics";
import type { Remaining } from "./readyNow";
import { detachPhoto, reconcile, refreshSavedMealPhotos } from "./savedMealPhotos";
import { forgetSavedMealStat, loadSavedMealStats } from "./savedMealStats";

const LIST = "saved-meals-list";

/** Shows the library, if its screen is up. Not otherwise: it is drawn again
 *  each time it is opened. */
export function renderPantry(): void {
  if (!pantry || document.getElementById("view-saved")?.hidden) return;
  pantry.publishPantry({ savedMeals: state.savedMeals, logs: state.logs, customFoods: state.customFoods });
}

/** What is left of today, which Ready now chooses by. */
let remaining: Remaining | null = null;
export function feedReadyNow(left: Remaining | null = remaining): void {
  remaining = left;
  readyNowContext.push({ remaining, savedMeals: state.savedMeals });
}

/** Sign-out. */
export function resetReadyNow(): void {
  remaining = null;
}

/** What the cards read as they are drawn (how often each was used, its
 *  photo) is kept in IndexedDB: read once, then drawn again. */
export function loadPantryMemory(): void {
  const drawn = () => {
    renderPantry();
    if (state.targets) paintLogAgain({ reorder: true });
  };
  loadSavedMealStats().then(drawn);
  refreshSavedMealPhotos().then(drawn);
}

// ----------------------------------------------------------------- saved meals
function setSavedMeals(meals: SavedMeal[]): void {
  state.savedMeals = meals;
  renderPantry();
  paintLogAgain();
  feedReadyNow();
}

/** Reads the list again after `created` was saved. It shows even if that
 *  fails, which is no reason to say it was not saved. */
export async function reloadSavedMeals(created: SavedMeal): Promise<void> {
  const here = thisVisit();
  const meals = await api.listSavedMeals().catch(() => [created, ...state.savedMeals.filter((m) => m.id !== created.id)]);
  if (here()) setSavedMeals(meals);
}

export async function updateSavedMeal(id: string, payload: Parameters<typeof api.updateSavedMeal>[1]): Promise<void> {
  const here = thisVisit();
  const updated = await api.updateSavedMeal(id, payload);
  if (here()) setSavedMeals(state.savedMeals.map((m) => (m.id === id ? updated : m)));
}

export async function deleteSavedMeal(id: string): Promise<void> {
  const here = thisVisit();
  await animateItemRemoval(LIST, id);
  if (!here()) return;
  vibrate(10);
  // Read after the animation: something may have been saved during it.
  const before = state.savedMeals;
  deleteWithUndo({
    removeNow: () => setSavedMeals(state.savedMeals.filter((m) => m.id !== id)),
    restore: () => setSavedMeals(putBack(state.savedMeals, before, id)),
    // Its use count and photo go last, once an Undo can no longer want them
    // back: there is no other copy.
    callDelete: async () => {
      await api.deleteSavedMeal(id);
      await forgetSavedMealStat(id);
      await detachPhoto(id);
    },
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteMealRestored",
  });
}

/** Drops the photos of meals that are gone by another way: deleted on another
 *  device, or by a reset. Once per visit to the page, and never against a
 *  list that is empty, which may only mean it has not loaded. */
let swept = false;
export async function sweepOrphanedPhotos(): Promise<void> {
  if (swept || !state.savedMeals.length) return;
  swept = true;
  if (await reconcile(state.savedMeals.map((m) => m.id))) renderPantry();
}

// -------------------------------------------------------------------- My Foods
/** Asked for once, when the Pantry is first opened. */
export async function loadCustomFoods(): Promise<void> {
  if (state.customFoodsLoaded) return;
  const here = thisVisit();
  try {
    const foods = await api.listCustomFoods();
    if (!here()) return;
    state.customFoods = foods;
    state.customFoodsLoaded = true;
    renderPantry();
  } catch (err) {
    if (here()) showToast((err as Error).message || t("customFoods.loadFailed"), "error");
  }
}

function setCustomFoods(foods: CustomFood[]): void {
  state.customFoods = foods;
  renderPantry();
}
export const customFoodChanged = (food: CustomFood): void => setCustomFoods(state.customFoods.map((f) => (f.id === food.id ? food : f)));

export async function deleteCustomFood({ id }: CustomFood): Promise<void> {
  const here = thisVisit();
  await animateItemRemoval(LIST, id);
  if (!here()) return;
  vibrate(10);
  const before = state.customFoods;
  deleteWithUndo({
    removeNow: () => setCustomFoods(state.customFoods.filter((f) => f.id !== id)),
    restore: () => setCustomFoods(putBack(state.customFoods, before, id)),
    callDelete: () => api.deleteCustomFood(id),
    removedToastKey: "customFoods.forgotten",
    revertToastKey: "customFoods.forgetFailed",
  });
}
