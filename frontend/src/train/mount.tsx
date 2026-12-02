// The Train tab's React parts (UPGRADE_PLAN.md Phase 3.2), loaded with a
// dynamic import the first time they are needed. Never imports js/app.js.
import { mountIsland } from "../react/island";
import { MuscleMap } from "./MuscleMap";
import { openDiary, WorkoutDiary } from "./WorkoutDiary";

const mounted = new Set<string>();

function mountOnce(rootId: string, mount: (root: HTMLElement) => void): void {
  if (mounted.has(rootId)) return;
  const root = document.getElementById(rootId);
  if (!root) return;
  mounted.add(rootId);
  mount(root);
}

export function mountTrain(): void {
  mountOnce("muscle-map-root", (root) => mountIsland(root, MuscleMap, {}));
}

/** Opens the Workout Diary on the month of state.selectedDate. */
export function openWorkoutDiaryView(): void {
  mountOnce("workout-diary-root", (root) => mountIsland(root, WorkoutDiary, {}));
  openDiary();
}
