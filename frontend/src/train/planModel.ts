// Pure helpers for the week strip and the routine editor (UPGRADE_PLAN.md
// Phase 3.2d), kept apart so they can be tested without a DOM.
import type { RoutineExercise } from "./weeklyPlan";

/** Monday-first weekday of a date: 0 = Monday … 6 = Sunday, the convention
 *  weekly_plan_days and the diary calendar both use. */
export function weekdayOf(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** Which weekdays of the CURRENT week (Monday-first) have a logged session.
 *  Derived from the sessions already cached, never from the plan: the strip
 *  shows what was planned AND what was actually trained. */
export function trainedWeekdays(sessions: { session_date: string }[], now: Date): Set<number> {
  const out = new Set<number>();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - weekdayOf(now));
  for (const session of sessions) {
    const [y, m, d] = session.session_date.split("-").map(Number);
    const date = new Date(y as number, (m as number) - 1, d);
    const delta = Math.round((date.getTime() - monday.getTime()) / 86_400_000);
    if (delta >= 0 && delta <= 6) out.add(delta);
  }
  return out;
}

/** A weekday's name. 2024-01-01 was a Monday, so it anchors every weekday
 *  to a real date to format. */
export function weekdayName(weekday: number, locale: string, style: "short" | "long"): string {
  return new Date(2024, 0, 1 + weekday).toLocaleDateString(locale, { weekday: style });
}

/** One row of the routine editor. The number fields keep what was typed
 *  (so a cleared field stays cleared while editing); `sets`/`reps` hold the
 *  last positive value, which is what is saved. */
export interface EditorRow {
  key: number;
  exercise_name: string;
  category: string | null;
  sets: number;
  reps: number;
  setsText: string;
  repsText: string;
}

export const DEFAULT_SETS = 3;
export const DEFAULT_REPS = 10;

export function editorRow(ex: RoutineExercise, key: number): EditorRow {
  const sets = ex.target_sets && ex.target_sets > 0 ? ex.target_sets : DEFAULT_SETS;
  const reps = ex.target_reps && ex.target_reps > 0 ? ex.target_reps : DEFAULT_REPS;
  return { key, exercise_name: ex.exercise_name, category: ex.category ?? null, sets, reps, setsText: String(sets), repsText: String(reps) };
}

/** A typed value: the text as typed, and the saved number only if positive. */
export function withTarget(row: EditorRow, field: "sets" | "reps", text: string): EditorRow {
  const value = Number(text);
  const next = field === "sets" ? { ...row, setsText: text } : { ...row, repsText: text };
  if (text.trim() !== "" && Number.isFinite(value) && value > 0) next[field] = value;
  return next;
}

/** What POST/PATCH /routines receives. */
export function routinePayload(name: string, rows: EditorRow[]) {
  return {
    name: name.trim(),
    exercises: rows.map((r) => ({ exercise_name: r.exercise_name, category: r.category, target_sets: r.sets, target_reps: r.reps })),
  };
}
