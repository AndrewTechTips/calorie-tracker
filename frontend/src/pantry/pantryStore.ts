// The Pantry screen's state (UPGRADE_PLAN.md Phase 3.5a). The library itself
// (saved meals, the log window, My Foods) is library.ts's: it publishes it here
// whenever it repaints the Pantry. The filter chips, the order held
// while the screen is open, which card's sheet is open and the +kcal chips
// in flight are the screen's own.
//
// The writes are library.ts's and src/log/logging.ts's (logging a saved meal
// is the dashboard's optimistic-insert path, editing opens the manual-entry
// sheet, My Foods its editor). The screen reaches them through
// setPantryHooks.
import { useSyncExternalStore } from "react";
import type { CustomFood, LogLike, OrderSnapshot, PantryFilter, SavedMeal } from "./pantryModel";
import type { Remaining } from "./readyNow";

export interface PantryState {
  savedMeals: readonly SavedMeal[];
  logs: readonly LogLike[];
  customFoods: readonly CustomFood[];
  filters: ReadonlySet<PantryFilter>;
  /** Bumped on every publish: the use tally and the photos are read during
   *  render and change without the lists changing. */
  version: number;
  /** Bumped when the screen is entered: the order is taken again. */
  orderEpoch: number;
  /** The card whose … sheet is open. */
  item: { kind: "meal" | "custom"; id: string } | null;
  infoOpen: boolean;
  /** One +kcal chip per card, keyed so a second tap restarts it. */
  pops: ReadonlyMap<string, { key: number; calories: number }>;
  /** Ready now's inputs, pushed by src/pantry/library.ts on every render that changes them
   *  (unlike the library, also while the screen is off: it is cheap, and
   *  opening the screen never shows a stale band). */
  ready: { remaining: Remaining | null; savedMeals: readonly SavedMeal[] };
  /** The recipe builder is open; `recipeSession` restarts its form. */
  recipeOpen: boolean;
  recipeSession: number;
}

const initial: PantryState = {
  savedMeals: [],
  logs: [],
  customFoods: [],
  filters: new Set(),
  version: 0,
  orderEpoch: 0,
  item: null,
  infoOpen: false,
  pops: new Map(),
  ready: { remaining: null, savedMeals: [] },
  recipeOpen: false,
  recipeSession: 0,
};

let snapshot = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<PantryState>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function subscribePantry(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function usePantry(): PantryState {
  return useSyncExternalStore(subscribePantry, () => snapshot);
}

export function getPantry(): PantryState {
  return snapshot;
}

export function publishPantry(data: { savedMeals: readonly SavedMeal[]; logs: readonly LogLike[]; customFoods: readonly CustomFood[] }): void {
  set({ ...data, version: snapshot.version + 1 });
}

/** The order the screen holds (see OrderSnapshot). Taken on the first paint
 *  after the screen is entered, and again while it is still empty (a cold
 *  start onto the Pantry before the meals have loaded would otherwise hold
 *  an empty order for the whole session). */
let order: OrderSnapshot | null = null;
export function heldOrder(take: () => OrderSnapshot): OrderSnapshot {
  if (!order?.ids.length) order = take();
  return order;
}

/** The screen was entered: the next paint ranks the library afresh. */
export function refreshPantryOrder(): void {
  order = null;
  set({ orderEpoch: snapshot.orderEpoch + 1 });
}

export function toggleFilter(filter: PantryFilter): void {
  const filters = new Set(snapshot.filters);
  if (filters.has(filter)) filters.delete(filter);
  else filters.add(filter);
  set({ filters });
}

export function openItem(kind: "meal" | "custom", id: string): void {
  set({ item: { kind, id } });
}
export function closeItem(): void {
  if (snapshot.item) set({ item: null });
}
export function openInfo(): void {
  set({ infoOpen: true });
}
export function closeInfo(): void {
  if (snapshot.infoOpen) set({ infoOpen: false });
}

let popKey = 0;
export function addPop(id: string, calories: number): void {
  const pops = new Map(snapshot.pops);
  pops.set(id, { key: ++popKey, calories });
  set({ pops });
}
export function removePop(id: string, key: number): void {
  if (snapshot.pops.get(id)?.key !== key) return;
  const pops = new Map(snapshot.pops);
  pops.delete(id);
  set({ pops });
}

/** Either or both; the other keeps its last value. */
export function setReadyNowContext({ remaining, savedMeals }: { remaining?: Remaining | null; savedMeals?: readonly SavedMeal[] }): void {
  set({
    ready: {
      remaining: remaining === undefined ? snapshot.ready.remaining : remaining,
      savedMeals: savedMeals === undefined ? snapshot.ready.savedMeals : savedMeals,
    },
  });
}

/** Each open starts an empty form (a new session remounts it). */
export function openRecipe(): void {
  set({ recipeOpen: true, recipeSession: snapshot.recipeSession + 1 });
}
export function closeRecipe(): void {
  if (snapshot.recipeOpen) set({ recipeOpen: false });
}

/** Sign-out: nothing of this account stays on the screen, behind the login
 *  screen or for the next one. */
export function resetPantry(): void {
  order = null;
  set({ ...initial, orderEpoch: snapshot.orderEpoch + 1, version: snapshot.version + 1, recipeSession: snapshot.recipeSession + 1 });
}

export interface PantryHooks {
  /** Logs a saved meal (with its Undo toast). The calories logged, or null
   *  when nothing was (the day is closed). */
  logMeal: (meal: SavedMeal) => number | null;
  editMeal: (meal: SavedMeal) => void;
  deleteMeal: (id: string) => void;
  editCustomFood: (food: CustomFood) => void;
  deleteCustomFood: (food: CustomFood) => void;
  newSaved: (type: "meal" | "product") => void;
  /** Refetches the library after a recipe is saved. */
  addSavedMeal: (meal: SavedMeal) => Promise<unknown>;
  back: () => void;
}

const noop = () => {};
let hooks: PantryHooks = {
  logMeal: () => null,
  editMeal: noop,
  deleteMeal: noop,
  editCustomFood: noop,
  deleteCustomFood: noop,
  newSaved: noop,
  addSavedMeal: () => Promise.resolve(),
  back: noop,
};
export function setPantryHooks(next: Partial<PantryHooks>): void {
  hooks = { ...hooks, ...next };
}
export function pantryHooks(): PantryHooks {
  return hooks;
}
