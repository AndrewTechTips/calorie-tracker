// What Discover's React parts show (UPGRADE_PLAN.md Phase 3.3a-c): which type
// tab is active, whether the Discover tab has been opened yet, what is left
// of the user's day (the fit context src/app/render.ts pushes on every render), and
// which plan, exercise or recipe sheet is open, and cook mode.
import { useSyncExternalStore } from "react";
import type { components } from "../api/schema";
import type { FitContext } from "./fit";
import type { Recipe } from "./recipes";

export type WorkoutPlan = components["schemas"]["WorkoutPlanResult"];
export type Exercise = components["schemas"]["ExerciseResult"];
export type Product = components["schemas"]["ScanResult"];
export type DiscoverPanel = "recipes" | "workouts" | "products";

export interface DiscoverState {
  panel: DiscoverPanel;
  /** How many times the Discover tab has been opened: the recipes load on
   *  the first, not when the module is warmed at boot. */
  visits: number;
  /** The goal phase, which picks the shelf that leads. */
  goalType: string;
  /** What Tonight's pick and the rail rank against. */
  fit: FitContext;
  /** The plan whose detail sheet is open (kept while it closes, so the
   *  sheet does not empty during its exit). */
  plan: WorkoutPlan | null;
  planOpen: boolean;
  exercise: Exercise | null;
  exerciseOpen: boolean;
  recipe: Recipe | null;
  recipeOpen: boolean;
  /** The recipe cook mode is guiding, and which opening this is: every
   *  opening starts again from the ingredients, one serving, no timer. */
  cook: Recipe | null;
  cookOpen: boolean;
  cookSession: number;
}

let snapshot: DiscoverState = {
  panel: "recipes",
  visits: 0,
  goalType: "maintain",
  fit: { remaining: null, goalType: "maintain", trainedToday: false, loggedToday: false },
  plan: null,
  planOpen: false,
  exercise: null,
  exerciseOpen: false,
  recipe: null,
  recipeOpen: false,
  cook: null,
  cookOpen: false,
  cookSession: 0,
};
const listeners = new Set<() => void>();

function set(next: Partial<DiscoverState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getDiscover(): DiscoverState {
  return snapshot;
}

export function subscribeDiscover(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useDiscover(): DiscoverState {
  return useSyncExternalStore(subscribeDiscover, getDiscover);
}

export function showPanel(panel: DiscoverPanel): void {
  if (snapshot.panel !== panel) set({ panel });
}

export function openPlan(plan: WorkoutPlan): void {
  set({ plan, planOpen: true });
}

export function closePlan(): void {
  set({ planOpen: false });
}

export function openExercise(exercise: Exercise): void {
  set({ exercise, exerciseOpen: true });
}

export function closeExercise(): void {
  set({ exerciseOpen: false });
}

export function noteTabOpened(): void {
  set({ visits: snapshot.visits + 1 });
}

const sameRemaining = (a: FitContext["remaining"], b: FitContext["remaining"]) =>
  a === b || (a !== null && b !== null && a.calories === b.calories && a.protein === b.protein && a.carbs === b.carbs && a.fats === b.fats);

/** src/app/render.ts's context, merged into the last one (a partial push keeps the
 *  rest). It arrives on every dashboard render, so an unchanged one
 *  notifies nobody. */
export function setFitContext(next: Partial<FitContext>): void {
  const merged: FitContext = { ...snapshot.fit, ...next };
  merged.goalType = merged.goalType || "maintain";
  const prev = snapshot.fit;
  if (
    sameRemaining(prev.remaining, merged.remaining) &&
    prev.goalType === merged.goalType &&
    prev.trainedToday === merged.trainedToday &&
    prev.loggedToday === merged.loggedToday
  )
    return;
  set({ fit: merged, goalType: merged.goalType });
}

export function openRecipe(recipe: Recipe): void {
  set({ recipe, recipeOpen: true });
}

export function closeRecipe(): void {
  set({ recipeOpen: false });
}

/** "Start cooking": the recipe sheet closes in the same update, so there is
 *  no moment with neither sheet open (and the page scroll unlocked). */
export function openCook(recipe: Recipe): void {
  set({ cook: recipe, cookOpen: true, cookSession: snapshot.cookSession + 1, recipeOpen: false });
}

export function closeCook(): void {
  if (snapshot.cookOpen) set({ cookOpen: false });
}
