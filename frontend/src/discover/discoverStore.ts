// What Discover's React parts show (UPGRADE_PLAN.md Phase 3.3a): which type
// tab is active, and which plan or exercise detail sheet is open. js/discover.js
// drives the tab through showPanel() until the tab itself moves (3.3e).
import { useSyncExternalStore } from "react";
import type { components } from "../api/schema";

export type WorkoutPlan = components["schemas"]["WorkoutPlanResult"];
export type Exercise = components["schemas"]["ExerciseResult"];
export type Product = components["schemas"]["ScanResult"];
export type DiscoverPanel = "recipes" | "workouts" | "products";

export interface DiscoverState {
  panel: DiscoverPanel;
  /** The plan whose detail sheet is open (kept while it closes, so the
   *  sheet does not empty during its exit). */
  plan: WorkoutPlan | null;
  planOpen: boolean;
  exercise: Exercise | null;
  exerciseOpen: boolean;
}

let snapshot: DiscoverState = { panel: "recipes", plan: null, planOpen: false, exercise: null, exerciseOpen: false };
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
