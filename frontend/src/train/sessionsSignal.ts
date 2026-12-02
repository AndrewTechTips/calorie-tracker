// "The Train tab's data changed" as a subscribable signal (UPGRADE_PLAN.md
// Phase 3.2). Workout sessions still live in js/workouts/workoutState.js and
// are updated in place, so React cannot see a change by reference; the legacy
// code calls notifyTrainChanged() at the moments it used to re-render
// (trainView.js::renderTrain), and a React part re-reads the sets then.
//
// No React import here: trainView.js is in the first-load bundle. The hook
// lives in useTrainVersion.ts, which only lazy chunks import.
let version = 0;
const listeners = new Set<() => void>();

export function notifyTrainChanged(): void {
  version += 1;
  for (const fn of listeners) fn();
}

export function subscribeTrain(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function trainVersion(): number {
  return version;
}
