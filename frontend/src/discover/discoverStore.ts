// What Discover's React parts show (UPGRADE_PLAN.md Phase 3.3a-b): which type
// tab is active, whether the Discover tab has been opened yet, the user's
// goal phase, and which plan, exercise or recipe sheet is open. js/discover.js
// drives the tab and the goal until the tab itself moves (3.3e).
import { useSyncExternalStore } from "react";
import type { components } from "../api/schema";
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
  /** The plan whose detail sheet is open (kept while it closes, so the
   *  sheet does not empty during its exit). */
  plan: WorkoutPlan | null;
  planOpen: boolean;
  exercise: Exercise | null;
  exerciseOpen: boolean;
  recipe: Recipe | null;
  recipeOpen: boolean;
}

let snapshot: DiscoverState = {
  panel: "recipes",
  visits: 0,
  goalType: "maintain",
  plan: null,
  planOpen: false,
  exercise: null,
  exerciseOpen: false,
  recipe: null,
  recipeOpen: false,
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

export function setGoalType(goalType: string | null | undefined): void {
  const next = goalType || "maintain";
  if (snapshot.goalType !== next) set({ goalType: next });
}

export function openRecipe(recipe: Recipe): void {
  set({ recipe, recipeOpen: true });
}

export function closeRecipe(): void {
  set({ recipeOpen: false });
}
