// The recipe catalog and the one recipe-log write path (UPGRADE_PLAN.md
// Phase 3.3b; was the fetch, cache, collection and logging half of
// js/discover.js, which imports it back for the parts still there: Tonight's
// pick, the rail, the rotation and cook mode). No React: the collection
// rules and the serving maths are unit-tested on their own.
import { api } from "../../js/api.js";
import { cacheDiscoverList, getCachedDiscoverList } from "../../js/db.js";
import { getLanguage } from "../../js/i18n.js";
import { roundTo1 } from "../../js/nutritionMath.js";
import { PetHud } from "../../js/petHud.js";
import type { components } from "../api/schema";

export type Recipe = components["schemas"]["RecipeResult"];
export type GoalType = "cut" | "maintain" | "bulk";

// ---------------------------------------------------------------------------
// Fetching. Every request carries the UI language (the backend localizes the
// catalog), and the unfiltered list is mirrored into IndexedDB per language.
// ---------------------------------------------------------------------------

/** A text search over the catalog, in the current language. */
export async function searchRecipes(search: string, signal?: AbortSignal): Promise<Recipe[]> {
  return (await api.getRecipes({ search, language: getLanguage() }, { signal })) as Recipe[];
}

let baselineLanguage: string | null = null;
let baselinePromise: Promise<Recipe[]> | null = null;

/** The whole catalog in the current language. One request per language per
 *  session, shared by every caller (the shelves, a collection, Tonight's
 *  pick, the rail and the rotation all want this same list). When the
 *  network fails, the device's last copy answers instead, and the next call
 *  tries the network again; with no copy either, the failure is thrown. */
export function getBaselineRecipes(): Promise<Recipe[]> {
  const language = getLanguage();
  if (language !== baselineLanguage) {
    baselineLanguage = language;
    baselinePromise = null;
  }
  if (!baselinePromise) {
    const request = (api.getRecipes({ language }) as Promise<Recipe[]>).then(
      (list) => {
        void cacheDiscoverList("recipes", language, list);
        return list;
      },
      async (err: unknown) => {
        // Not kept: whoever asks next should get a fresh attempt.
        if (baselinePromise === request) baselinePromise = null;
        const cached = (await getCachedDiscoverList("recipes", language)) as Recipe[] | null;
        if (cached?.length) return cached;
        throw err;
      },
    );
    baselinePromise = request;
  }
  return baselinePromise;
}

// ---------------------------------------------------------------------------
// "The Iron Log Table": editorial collections instead of filter chips.
// Membership comes from the catalog's own fields, so the shelves need no
// backend and work offline off the cached list.
// ---------------------------------------------------------------------------
export interface Collection {
  id: string;
  icon: string;
  match: (recipe: Recipe) => boolean;
}

export const COLLECTIONS: readonly Collection[] = [
  { id: "bunicas-kitchen", icon: "stew", match: (r) => r.tags.includes("romanian") },
  { id: "fast-protein", icon: "stirfry", match: (r) => r.prep_minutes <= 20 && r.protein >= 28 },
  { id: "cutting-board", icon: "salad", match: (r) => r.tags.includes("cut") || (r.calories <= 330 && r.protein >= 22) },
  { id: "big-plates", icon: "bowl", match: (r) => r.tags.includes("bulk") },
  { id: "no-cook", icon: "parfait", match: (r) => r.prep_minutes <= 8 },
  { id: "one-pan", icon: "curry", match: (r) => ["stew", "stirfry", "curry", "soup"].includes(r.icon) },
];
/** A shelf with fewer recipes than this is not shown. */
export const MIN_SHELF_RECIPES = 3;
/** Cards on a shelf's strip; "See all" shows the rest. */
export const SHELF_STRIP_MAX = 8;
const GOAL_LEAD_COLLECTION: Record<GoalType, string> = { cut: "cutting-board", bulk: "big-plates", maintain: "bunicas-kitchen" };
const WEEK_MS = 7 * 864e5;

export function collectionById(id: string | null): Collection | null {
  return COLLECTIONS.find((c) => c.id === id) ?? null;
}

/** The goal's own shelf leads; the rest rotate by week, so the page
 *  reorders itself over time without a shelf ever disappearing. */
export function orderedCollections(goalType: string, now = Date.now()): Collection[] {
  // Own keys only: a goal spelled like an Object.prototype member would
  // otherwise find a function and lead with nothing.
  const leadId = Object.hasOwn(GOAL_LEAD_COLLECTION, goalType) ? GOAL_LEAD_COLLECTION[goalType as GoalType] : GOAL_LEAD_COLLECTION.maintain;
  const lead = COLLECTIONS.filter((c) => c.id === leadId);
  const rest = COLLECTIONS.filter((c) => c.id !== leadId);
  const week = Math.floor(now / WEEK_MS) % rest.length;
  return [...lead, ...rest.slice(week), ...rest.slice(0, week)];
}

/** The shelves to show: each collection with its recipes, in shelf order,
 *  without the ones too small to be worth a shelf. */
export function shelvesFor(recipes: readonly Recipe[], goalType: string, now = Date.now()): { collection: Collection; items: Recipe[] }[] {
  return orderedCollections(goalType, now)
    .map((collection) => ({ collection, items: recipes.filter(collection.match) }))
    .filter((shelf) => shelf.items.length >= MIN_SHELF_RECIPES);
}

// ---------------------------------------------------------------------------
// Logging a recipe.
// ---------------------------------------------------------------------------
export interface Portion {
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
}

/** A recipe's figures are for ONE standard serving (RecipeResult.weight_g);
 *  this is `servings` of them, rounded the way a log stores them. */
export function scaleServing(recipe: Recipe, servings: number): Portion {
  return {
    weight_g: Math.round((recipe.weight_g || 0) * servings),
    calories: Math.round(recipe.calories * servings),
    protein: roundTo1(recipe.protein * servings),
    carbs: roundTo1(recipe.carbs * servings),
    fats: roundTo1(recipe.fats * servings),
    fiber: roundTo1((recipe.fiber || 0) * servings),
  };
}

/** What discover.js does after a recipe is logged (refresh the dashboard,
 *  the cooked counter and the challenge), and how it opens cook mode. Both
 *  stay there until 3.3d/3.3e; registered rather than imported, because
 *  discover.js imports this module. */
let afterLog: (() => Promise<void> | void) | null = null;
let cookModeOpener: ((recipe: Recipe) => void) | null = null;

export function setRecipeHooks(hooks: { afterLog: () => Promise<void> | void; openCookMode: (recipe: Recipe) => void }): void {
  afterLog = hooks.afterLog;
  cookModeOpener = hooks.openCookMode;
}

export function openCookMode(recipe: Recipe): void {
  cookModeOpener?.(recipe);
}

/** The one write path for a recipe log (the detail sheet, cook mode's
 *  finish, the rotation's re-log): saved as a meal, so it lands in the
 *  user's favourites too, then logged with the recipe's id, so it counts as
 *  a Discover cook. Ollie reacts to the dish (a reaction only, never a
 *  heart). Callers own their button state and their toast. */
export async function persistRecipeLog(recipe: Recipe, portion: Portion): Promise<void> {
  // Named fields, not a spread: the editor's aggregate carries more
  // (sugar, sodium) than a saved meal stores.
  const saved = (await api.saveMeal({
    name: recipe.name,
    weight_g: portion.weight_g,
    calories: portion.calories,
    protein: portion.protein,
    carbs: portion.carbs,
    fats: portion.fats,
    fiber: portion.fiber,
  })) as { id: string };
  await api.logSavedMeal(saved.id, recipe.id);
  PetHud.pulseRecipe(recipe.name);
  await afterLog?.();
}
