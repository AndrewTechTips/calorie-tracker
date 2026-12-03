// Which of the weekly plan's sheets are open (UPGRADE_PLAN.md Phase 3.2d),
// and the week strip's selected day. Lives in the lazily loaded Train chunk.
//
// The editor's `assignTo` replaces routines.js's module-level
// pendingAssignWeekday: a routine created from the picker's "+ New routine" is
// assigned to that picker's day as soon as it is saved, and one created from
// "My routines" is assigned nowhere. Carrying the day with the editor (rather
// than in a variable the picker leaves behind) means a picker dismissed
// without a choice can never make a later routine land on that day.
import { useSyncExternalStore } from "react";
import { type Routine, todayWeekday } from "./weeklyPlan";

interface RoutineSheetsState {
  /** The week strip's highlighted day, and the day the day sheet shows. */
  selected: number;
  dayOpen: boolean;
  routinesOpen: boolean;
  /** The weekday the picker assigns to, or null while it is closed. */
  pickerFor: number | null;
  editor: { open: boolean; opens: number; routine: Routine | null; assignTo: number | null };
}

let snapshot: RoutineSheetsState = {
  selected: todayWeekday(),
  dayOpen: false,
  routinesOpen: false,
  pickerFor: null,
  editor: { open: false, opens: 0, routine: null, assignTo: null },
};
const listeners = new Set<() => void>();

function set(next: Partial<RoutineSheetsState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getRoutineSheets(): RoutineSheetsState {
  return snapshot;
}

export function useRoutineSheets(): RoutineSheetsState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}

export function openDay(weekday: number): void {
  set({ selected: weekday, dayOpen: true });
}
export function closeDay(): void {
  set({ dayOpen: false });
}

export function openRoutinesSheet(): void {
  set({ routinesOpen: true });
}
export function closeRoutinesSheet(): void {
  set({ routinesOpen: false });
}

export function openPicker(weekday: number): void {
  set({ pickerFor: weekday });
}
export function closePicker(): void {
  set({ pickerFor: null });
}

/** `routine` null = a new routine. `assignTo` = the weekday a NEW routine is
 *  assigned to once saved (only the picker passes one). */
export function openEditor(routine: Routine | null, assignTo: number | null = null): void {
  set({ editor: { open: true, opens: snapshot.editor.opens + 1, routine, assignTo: routine ? null : assignTo } });
}
export function closeEditor(): void {
  set({ editor: { ...snapshot.editor, open: false } });
}
