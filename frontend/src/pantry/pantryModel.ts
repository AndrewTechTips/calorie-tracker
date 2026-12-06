// What the Pantry list shows, in what order (UPGRADE_PLAN.md Phase 3.5a; was
// js/app.js's pantryItems, withBands and pantryEmptyTextKey). Pure: the use
// tally it reads (js/savedMealStats.js) is passed in.
//
// The list is one mixed, ordered array: saved meals (grouped into time-of-day
// bands once the library has earned them), then My Foods, then last month's
// rotation note. Saved meals and My Foods are grouped rather than
// interleaved because they tap differently: a meal logs, a custom food opens
// its editor. Interleaving two behaviours through one list breeds mis-taps.
import type { components } from "../api/schema";

export type SavedMeal = components["schemas"]["SavedMealResponse"];
export type CustomFood = components["schemas"]["CustomFoodResponse"];
export type PantryFilter = "meal" | "product" | "custom";
export type Band = "morning" | "midday" | "evening" | "anytime";

export interface Rotation {
  monthKey: string;
  year: number;
  monthIndex: number;
  mealCount: number;
  topMealId: string;
  topCount: number;
}

/** The use tally's read side (js/savedMealStats.js). */
export interface PantryStats {
  logCountFor(mealId: string): number;
  wearTier(count: number): number;
  bandFor(mealId: string): Band;
  shouldGroupIntoBands(mealIds: readonly string[]): boolean;
  monthlyRotation(liveMealIds: readonly string[]): Rotation | null;
}

export interface LogLike {
  source?: string | null;
  food_name: string;
}

/** The order the screen is showing, held while the user stays on it.
 *  Logging a meal changes its own rank (and can earn it a band), so ranking
 *  live would move the card out from under the finger that just tapped it:
 *  measured on a 9-meal library, the bottom card jumped 460px and seven
 *  others moved. The order is taken once per entry to the screen, when the
 *  user is looking at a fresh paint anyway. Counts and wear still update
 *  live, on the card where it is. */
export interface OrderSnapshot {
  ids: string[];
  bands: Map<string, Band>;
  grouped: boolean;
}

export type PantryItem =
  | { kind: "meal"; id: string; data: SavedMeal; count: number; wear: number }
  | { kind: "custom"; id: string; data: CustomFood }
  | { kind: "band"; id: string; band: Band; size: number }
  | { kind: "rotation"; id: string; rotation: Rotation; topMeal: SavedMeal };

/** How often each saved meal's name appears among the logs in the
 *  retention window: the tie-break under the tally (which starts empty for
 *  everyone the first time it ships). */
export function logFrequency(logs: readonly LogLike[]): Map<string, number> {
  const frequency = new Map<string, number>();
  for (const log of logs) {
    if (log.source !== "saved_meal") continue;
    frequency.set(log.food_name, (frequency.get(log.food_name) || 0) + 1);
  }
  return frequency;
}

/** Most logged first (the tally), then most frequent in the log window.
 *  Ties keep insertion order: Array.prototype.sort is stable. */
export function takeSnapshot(savedMeals: readonly SavedMeal[], logs: readonly LogLike[], stats: PantryStats): OrderSnapshot {
  const frequency = logFrequency(logs);
  const ids = [...savedMeals]
    .sort((a, b) => stats.logCountFor(b.id) - stats.logCountFor(a.id) || (frequency.get(b.name) || 0) - (frequency.get(a.name) || 0))
    .map((m) => m.id);
  return { ids, bands: new Map(ids.map((id) => [id, stats.bandFor(id)])), grouped: stats.shouldGroupIntoBands(ids) };
}

const BAND_ORDER: readonly Band[] = ["morning", "midday", "evening", "anytime"];

/** Band headers between runs of meals, once the library has earned them
 *  (with little history everything is "anytime", and one header over the
 *  same flat list says nothing). Anytime goes last: it is the remainder,
 *  not a fourth time of day. A meal saved since the snapshot falls back to
 *  its live band. */
function withBands(meals: Extract<PantryItem, { kind: "meal" }>[], snapshot: OrderSnapshot, stats: PantryStats): PantryItem[] {
  if (!snapshot.grouped) return meals;
  const buckets = new Map<Band, Extract<PantryItem, { kind: "meal" }>[]>(BAND_ORDER.map((band) => [band, []]));
  for (const item of meals) buckets.get(snapshot.bands.get(item.id) ?? stats.bandFor(item.id))?.push(item);
  const out: PantryItem[] = [];
  for (const band of BAND_ORDER) {
    const group = buckets.get(band) ?? [];
    if (!group.length) continue;
    out.push({ kind: "band", id: `band:${band}`, band, size: group.length });
    out.push(...group);
  }
  return out;
}

/** An empty filter set is everything. */
export function pantryItems({
  savedMeals,
  customFoods,
  filters,
  snapshot,
  stats,
}: {
  savedMeals: readonly SavedMeal[];
  customFoods: readonly CustomFood[];
  filters: ReadonlySet<PantryFilter>;
  snapshot: OrderSnapshot;
  stats: PantryStats;
}): PantryItem[] {
  const showAll = filters.size === 0;
  const rankOf = new Map(snapshot.ids.map((id, i) => [id, i]));
  const meals = savedMeals
    .filter((m) => showAll || filters.has((m.type as PantryFilter) || "meal"))
    // A meal saved since the snapshot has no rank yet, and the top is where a
    // just-created item belongs.
    .sort((a, b) => (rankOf.get(a.id) ?? -1) - (rankOf.get(b.id) ?? -1))
    .map((m) => {
      const count = stats.logCountFor(m.id);
      return { kind: "meal" as const, id: m.id, data: m, count, wear: stats.wearTier(count) };
    });
  const customs: PantryItem[] = showAll || filters.has("custom") ? customFoods.map((f) => ({ kind: "custom" as const, id: f.id, data: f })) : [];
  // Last month's rotation closes the list, and only the whole library: under
  // a Products-only filter it would describe something that is not on screen.
  // Only live meals count, so it can never name a deleted one.
  const rotation = showAll ? stats.monthlyRotation(savedMeals.map((m) => m.id)) : null;
  const topMeal = rotation ? savedMeals.find((m) => m.id === rotation.topMealId) : undefined;
  const closing: PantryItem[] = rotation && topMeal ? [{ kind: "rotation", id: `rotation:${rotation.monthKey}`, rotation, topMeal }] : [];
  return [...withBands(meals, snapshot, stats), ...customs, ...closing];
}

/** Which "nothing here" line applies. Saying the wrong one is worse than
 *  saying nothing: "save a meal as a favorite" to someone with 14 saved
 *  meals filtered to Products reads as the app having lost their data. */
export function emptyTextKey(filters: ReadonlySet<PantryFilter>): "saved.customEmpty" | "saved.emptyFiltered" | "saved.empty" {
  const active = [...filters];
  if (active.length === 1 && active[0] === "custom") return "saved.customEmpty";
  if (active.length > 0) return "saved.emptyFiltered";
  return "saved.empty";
}

/** What "+ New" creates: a product only when Products is the one filter on;
 *  everything else (none, several, My Foods, which it cannot create) is a meal. */
export function newSavedType(filters: ReadonlySet<PantryFilter>): "meal" | "product" {
  const only = [...filters];
  return only.length === 1 && only[0] === "product" ? "product" : "meal";
}

