// The meal suggester's state (UPGRADE_PLAN.md Phase 3.6b; was the module
// state of js/mealSuggester.js). src/app/render.ts pushes what is left of today's
// budget and the End Day lock; logging a suggestion is src/log/logging.ts's.
import { useSyncExternalStore } from "react";
import { api } from "../api/api";
import { t as legacyT } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import { type Ingredient, normalizeIngredients, type Suggestion } from "./suggesterMath";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

export const FILTERS = ["high_protein", "low_fat", "budget", "fast_prep"] as const;
export type Filter = (typeof FILTERS)[number];
/** After a result the button waits a moment, so a second tap does not
 *  re-roll the ideas the user is still reading. A failure has none. */
export const RESULT_COOLDOWN_MS = 2500;

export interface Remaining {
  remainingCalories: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFats: number;
}

export interface Card {
  suggestion: Suggestion;
  ingredients: Ingredient[];
  /** What the user typed per ingredient (null: untouched, the suggested
   *  weight applies exactly; the field shows it rounded). A string, so a
   *  field can be empty while it is edited. */
  edits: (string | null)[];
  logged: boolean;
}

export interface SuggesterState {
  open: boolean;
  remaining: Remaining;
  dayLocked: boolean;
  filters: ReadonlySet<Filter>;
  status: "idle" | "loading" | "ready" | "error";
  cards: Card[];
  error: string;
  coolingDown: boolean;
}

const initial: SuggesterState = {
  open: false,
  remaining: { remainingCalories: 0, remainingProtein: 0, remainingCarbs: 0, remainingFats: 0 },
  dayLocked: false,
  filters: new Set(),
  status: "idle",
  cards: [],
  error: "",
  coolingDown: false,
};
let snapshot = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<SuggesterState>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function useSuggester(): SuggesterState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}
export function getSuggester(): SuggesterState {
  return snapshot;
}

let logHook: (suggestion: Suggestion & { ingredients: Ingredient[] }) => void = () => {};
export function setLogHook(fn: typeof logHook): void {
  logHook = fn;
}
export function logSuggestion(suggestion: Suggestion & { ingredients: Ingredient[] }): void {
  logHook(suggestion);
}

export function setRemaining(next: Partial<Remaining>): void {
  set({ remaining: { ...snapshot.remaining, ...next } });
}
export function setDayLocked(ended: boolean): void {
  set({ dayLocked: Boolean(ended) });
}

/** The day is closed: no AI call, and the toast says why. */
export function blockedByDayLock(): boolean {
  if (!snapshot.dayLocked) return false;
  showToast(translate("day.addBlockedToast"), "error");
  return true;
}

export function openSuggester(): boolean {
  if (blockedByDayLock()) return false;
  set({ open: true, error: "", status: snapshot.status === "error" ? "idle" : snapshot.status });
  return true;
}
export function closeSuggester(): void {
  if (snapshot.open) set({ open: false });
}

export function toggleFilter(filter: Filter): void {
  const filters = new Set(snapshot.filters);
  if (filters.has(filter)) filters.delete(filter);
  else filters.add(filter);
  set({ filters });
}

export function setWeight(card: number, ingredient: number, value: string): void {
  set({
    cards: snapshot.cards.map((c, i) => (i === card ? { ...c, edits: c.edits.map((w, j) => (j === ingredient ? value : w)) } : c)),
  });
}

/** The weight each ingredient is priced at. */
export const weightsOf = (card: Card): number[] => card.ingredients.map((ing, i) => (card.edits[i] === null ? ing.weight_g : Number(card.edits[i]) || 0));

export function markLogged(card: number): void {
  set({ cards: snapshot.cards.map((c, i) => (i === card ? { ...c, logged: true } : c)) });
}

let epoch = 0;
let cooldown: ReturnType<typeof setTimeout> | undefined;

export async function fetchSuggestions(): Promise<void> {
  if (snapshot.status === "loading" || snapshot.coolingDown) return;
  if (blockedByDayLock()) return;
  const at = epoch;
  clearTimeout(cooldown);
  set({ status: "loading", error: "", cards: [] });
  try {
    const { suggestions } = (await api.suggestMeals(FILTERS.filter((f) => snapshot.filters.has(f)))) as { suggestions?: Suggestion[] };
    if (at !== epoch) return;
    const cards = (suggestions || []).map((suggestion) => {
      const ingredients = normalizeIngredients(suggestion);
      return { suggestion, ingredients, edits: ingredients.map(() => null), logged: false };
    });
    set({ status: "ready", cards, coolingDown: true });
    cooldown = setTimeout(() => {
      if (at === epoch) set({ coolingDown: false });
    }, RESULT_COOLDOWN_MS);
  } catch (err) {
    if (at !== epoch) return;
    const e = err as { status?: number; message?: string };
    set({ status: "error", error: e?.status === 503 ? translate("quota.atCapacity") : e?.message || translate("mealSuggester.errorGeneric") });
  }
}

/** Sign-out: no ideas, filters or budget of this account stay behind, and a
 *  request in flight lands nowhere. */
export function resetSuggester(): void {
  epoch++;
  clearTimeout(cooldown);
  set({ ...initial, open: snapshot.open });
}
