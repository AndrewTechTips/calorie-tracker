// "Log again" (UPGRADE_PLAN.md 6.10): the user's own foods, one tap each. From
// the week of logs, the saved meals and this device's count of their uses; no
// AI, no request. No React; the view is LogAgainRow.tsx.
//
// The order is taken while nobody is reaching for it (another screen is up, or
// the app has just come back) and kept: ranked again after each log, a card
// would move away from under the next tap.
import { isDayLocked, type SavedMeal, state } from "../data/appState";
import { localDateStr } from "../lib/dates";
import type { FoodLog } from "../log/foodLogs";
import { oneServing } from "../log/servings";
import { getScanThumbnailUrl, onThumbnailsChanged } from "../log/scanThumbs";
import { savedMealPhotoUrl } from "../pantry/savedMealPhotos";
import { usesOf } from "../pantry/savedMealStats";
import { getView, subscribeView } from "../shell/views";

/** What a tap logs: a saved meal as it is now, or a past entry as it was. */
export type Food = { meal: SavedMeal; log?: undefined } | { log: FoodLog; meal?: undefined };
export type Again = Food & {
  key: string;
  name: string;
  calories: number;
  macros: { protein: number; carbs: number; fats: number };
  photo: string | undefined;
};

// ------------------------------------------------------------------- the order
const LIMIT = 8;
/** What any use is worth, whatever the time. One at this very hour adds 1. */
const EVER = 0.2;
const NEAR_HOURS = 3;
/** Kept on purpose, so worth offering before it was ever used: after the rest. */
const SAVED = 0.1;
/** Just eaten: behind everything else, however usual. */
const JUST_HAD_HOURS = 3;
const JUST_HAD = 0.01;

interface Uses {
  food: Food;
  logs: FoodLog[];
}
/** The saved meals and the foods of the week, each once. Entries are the same
 *  food if they share a name, whatever its capitals or accents. */
function foods(logs: readonly FoodLog[], meals: readonly SavedMeal[]): Map<string, Uses> {
  const all = new Map<string, Uses>();
  const savedAs = new Map<string, string>();
  for (const meal of meals) {
    const key = `meal:${meal.id}`;
    all.set(key, { food: { meal }, logs: [] });
    savedAs.set(meal.id, key);
    if (!savedAs.has(plain(meal.name))) savedAs.set(plain(meal.name), key);
  }
  for (const log of logs) {
    const name = plain(log.food_name);
    const key = savedAs.get(log.saved_meal_id ?? "") ?? savedAs.get(name) ?? `food:${name}`;
    const known = all.get(key);
    if (known) known.logs.push(log);
    else all.set(key, { food: { log }, logs: [log] }); // the newest: its portion is the one offered
  }
  return all;
}
const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** 1 at the same hour, 0 from three hours away on. */
function nearness(log: FoodLog, now: Date): number {
  const at = new Date(log.logged_at);
  // Added to a past day afterwards: when it was eaten is not known.
  if (localDateStr(at) !== log.log_date) return 0;
  const apart = Math.abs(at.getHours() + at.getMinutes() / 60 - (now.getHours() + now.getMinutes() / 60));
  return Math.max(0, 1 - Math.min(apart, 24 - apart) / NEAR_HOURS);
}

function score({ food, logs }: Uses, now: Date): number {
  const week = logs.reduce((sum, log) => sum + EVER + nearness(log, now), 0);
  let habit = 0;
  if (food.meal) {
    const { count, atThisTime } = usesOf(food.meal.id, now);
    // The week is part of the count, so the larger of the two, not both; and
    // a hundred uses in a year do not outweigh what is eaten now.
    habit = SAVED + (count ? Math.log2(1 + count) * (EVER + atThisTime / count) : 0);
  }
  const justHad = logs.some((log) => Math.abs(now.getTime() - new Date(log.logged_at).getTime()) < JUST_HAD_HOURS * 3_600_000);
  return Math.max(week, habit) * (justHad ? JUST_HAD : 1);
}

/** Which foods to offer, best first. One logged for the first time today is
 *  not a habit yet. */
export function rank(logs: readonly FoodLog[], meals: readonly SavedMeal[], today: string, now = new Date()): string[] {
  return [...foods(logs, meals)]
    .filter(([, uses]) => uses.food.meal || uses.logs.length > 1 || uses.logs[0]?.log_date !== today)
    .map(([key, uses]) => ({ key, score: score(uses, now) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, LIMIT)
    .map(({ key }) => key);
}

function shown(key: string, { food, logs }: Uses): Again {
  const entry = food.meal ? oneServing(food.meal) : food.log;
  let photo = food.meal && savedMealPhotoUrl(food.meal.id);
  for (const log of logs) photo ??= getScanThumbnailUrl(log.id);
  return {
    ...food,
    key,
    name: entry.food_name,
    calories: Math.round(entry.calories),
    macros: { protein: entry.protein, carbs: entry.carbs, fats: entry.fats },
    photo,
  };
}

// ------------------------------------------------------------------- the store
interface Host {
  /** Logs it, with an Undo. Whether the day took it. */
  log(food: Food): boolean;
}
export let logAgainHost: Host;

let order: string[] = [];
let items: readonly Again[] = [];
const listeners = new Set<() => void>();
export const getLogAgain = () => items;
export function subscribeLogAgain(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Draws the row from the state; `reorder` when it may move. */
export function paintLogAgain({ reorder = false } = {}): void {
  if (reorder || !order.length || getView() !== "dashboard") {
    order = rank(state.logs, state.savedMeals, state.dayState?.date ?? localDateStr());
  }
  const all = foods(state.logs, state.savedMeals);
  // An ended day takes nothing.
  items = isDayLocked()
    ? []
    : order.flatMap((key) => {
        const uses = all.get(key);
        return uses ? [shown(key, uses)] : [];
      });
  for (const fn of listeners) fn();
}

/** Sign-out. */
export function resetLogAgain(): void {
  order = [];
  items = [];
  for (const fn of listeners) fn();
}

export function initLogAgain(h: Host): void {
  logAgainHost = h;
  subscribeView(() => paintLogAgain());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.targets) paintLogAgain({ reorder: true });
  });
  // A refresh revokes every photo's old address.
  onThumbnailsChanged(() => paintLogAgain());
}
