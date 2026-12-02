// Whether the Workout Diary (the month calendar and the selected day) is on
// screen, and which month it shows (UPGRADE_PLAN.md Phase 3.2b). No React
// import: js/workouts/sessionView.js reads isDiaryOpen() from the first-load
// bundle. The selected DATE stays in js/workouts/workoutState.js's
// state.selectedDate, because starting a session reads it there.
export interface DiaryState {
  open: boolean;
  /** First day of the month on screen. */
  cursor: Date;
}

let snapshot: DiaryState = { open: false, cursor: firstOfMonth(new Date()) };
const listeners = new Set<() => void>();

export function firstOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function setDiary(next: Partial<DiaryState>): void {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getDiary(): DiaryState {
  return snapshot;
}

export function subscribeDiary(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isDiaryOpen(): boolean {
  return snapshot.open;
}
