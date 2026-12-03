// The Train tab's React parts (UPGRADE_PLAN.md Phase 3.2), loaded through
// lazy.ts the first time one is needed. Never imports js/app.js.
import type { ComponentType } from "react";
import { mountIsland } from "../react/island";
import { CardioSheet } from "./CardioSheet";
import { ensureBodyweight } from "./bodyweight";
import type { StoredCardio } from "./cardioModel";
import { openCardioEditor, openNewCardio } from "./cardioSheetStore";
import { MuscleMap } from "./MuscleMap";
import { openRoutinesSheet } from "./routineSheetsStore";
import { RoutineSheets } from "./RoutineSheets";
import { SessionLogger } from "./SessionLogger";
import { openDiary, WorkoutDiary } from "./WorkoutDiary";
import { WeekStrip } from "./WeekStrip";
import { loadRoutines } from "./weeklyPlan";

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

export function mountTrain(): void {
  mountOnce("plan-week-strip", WeekStrip);
  mountOnce("routine-sheets-root", RoutineSheets);
  mountOnce("muscle-map-root", MuscleMap);
}

/** "Routines" in the Train tab header: whatever is cached at once, refreshed
 *  behind it. */
export function openRoutines(): void {
  mountOnce("routine-sheets-root", RoutineSheets);
  openRoutinesSheet();
  loadRoutines();
}

/** Opens the Workout Diary on the month of state.selectedDate. */
export function openWorkoutDiaryView(): void {
  mountOnce("workout-diary-root", WorkoutDiary);
  openDiary();
}

/** The session logger (src/train/logger.ts decides what it shows). */
export function mountLogger(): void {
  mountOnce("workout-session-root", SessionLogger);
}

export function openCardio(entry?: StoredCardio): void {
  mountOnce("cardio-sheet-root", CardioSheet);
  if (entry) openCardioEditor(entry);
  else openNewCardio();
  ensureBodyweight();
}
