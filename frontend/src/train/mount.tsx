// The Train tab's React parts, loaded through
// lazy.ts the first time one is needed. Never imports src/main.ts.
import type { ComponentType } from "react";
import { mountIsland } from "../react/island";
import { CardioSheet } from "./CardioSheet";
import { ensureBodyweight } from "./bodyweight";
import type { StoredCardio } from "./cardioModel";
import { openCardioEditor, openNewCardio } from "./cardioSheetStore";
import { openRoutinesSheet } from "./routineSheetsStore";
import { ExerciseInfo } from "./ExerciseInfo";
import { ExercisePicker } from "./ExercisePicker";
import type { Group } from "./exercises/catalogue";
import type { OpenOptions } from "./logger";
import { pickToAdd, pickToStart } from "./pickerStore";
import { RoutineSheets } from "./RoutineSheets";
import { SessionLogger } from "./SessionLogger";
import { TrainTab } from "./TrainTab";
import { openDiary, WorkoutDiary } from "./WorkoutDiary";
import { loadRoutines } from "./weeklyPlan";
import { openWorkout } from "./workout";

const mounted = new Set<string>();

/** Mounts `Component` into the element `rootId`, once. A root that is not
 *  in index.html is created at the end of <body> (sheets portal anyway). */
function mountOnce(rootId: string, Component: ComponentType<object>): void {
  if (mounted.has(rootId)) return;
  let root = document.getElementById(rootId);
  if (!root) {
    root = document.createElement("div");
    root.id = rootId;
    document.body.append(root);
  }
  mounted.add(rootId);
  mountIsland(root, Component, {});
}

/** The tab itself (TrainTab.tsx), and the routine sheets its week strip
 *  opens. */
export function mountTrain(): void {
  mountOnce("train-root", TrainTab);
  mountOnce("routine-sheets-root", RoutineSheets);
}

/** "Routines" in the Train tab header: whatever is cached at once, refreshed
 *  behind it. */
export function openRoutines(): void {
  mountOnce("routine-sheets-root", RoutineSheets);
  openRoutinesSheet();
  loadRoutines();
}

/** Opens the Workout Diary on the month of the selected day. */
export function openWorkoutDiaryView(): void {
  mountOnce("workout-diary-root", WorkoutDiary);
  openDiary();
}

/** What the screens open over themselves. */
function mountHelpers(): void {
  mountOnce("exercise-picker-root", ExercisePicker);
  mountOnce("exercise-info-root", ExerciseInfo);
}

/** The workout logger.ts has on screen. */
export function mountLogger(options: OpenOptions): void {
  mountHelpers();
  mountOnce("workout-session-root", SessionLogger);
  openWorkout(options);
}

/** Choosing exercises for a new workout, on the diary's selected day. */
export function openPickerToStart(groups: Group[]): void {
  mountHelpers();
  pickToStart(groups);
}

/** Choosing exercises for a routine. */
export function openPickerToAdd(...args: Parameters<typeof pickToAdd>): void {
  mountHelpers();
  pickToAdd(...args);
}

export function openCardio(entry?: StoredCardio): void {
  mountOnce("cardio-sheet-root", CardioSheet);
  if (entry) openCardioEditor(entry);
  else openNewCardio();
  ensureBodyweight();
}
