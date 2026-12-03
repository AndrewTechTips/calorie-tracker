// Whether the Workout Diary (the month calendar and the selected day) is on
// screen, and which month it shows (UPGRADE_PLAN.md Phase 3.2b). No React
// import: src/train/logger.ts reads it from the first-load bundle, because
// starting a session starts it on the selected day.
import { todayIso } from "./sessionModel";

export interface DiaryState {
  open: boolean;
  /** First day of the month on screen. */
  cursor: Date;
  /** The day selected in the calendar (YYYY-MM-DD). The deep links and the
   *  Train tab reset it to today before starting a session. */
  selected: string;
}

let snapshot: DiaryState = { open: false, cursor: firstOfMonth(new Date()), selected: todayIso() };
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

export function selectedDate(): string {
  return snapshot.selected;
}

/** Back to today, closed: a sign-out, or a deep link straight to today. */
export function resetDiary(): void {
  setDiary({ open: false, cursor: firstOfMonth(new Date()), selected: todayIso() });
}
