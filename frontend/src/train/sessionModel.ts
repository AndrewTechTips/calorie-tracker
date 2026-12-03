// The session logger's arithmetic (UPGRADE_PLAN.md Phase 3.2e), kept pure so
// it can be tested without a DOM. Everything here was inline in
// js/workouts/sessionView.js, ghostValues.js and restTimer.js.
import type { components } from "../api/schema";

export type WorkoutSession = components["schemas"]["WorkoutSessionResponse"];
export type WorkoutSet = components["schemas"]["WorkoutSetResponse"];

/** The fields of a set the logger reads. A set logged offline carries the
 *  same ones before the server has numbered it. */
export interface LoggedSet {
  id: string;
  exercise_name: string;
  category?: string | null;
  set_number: number;
  reps: number;
  weight_kg: number;
  rpe?: number | null;
  logged_at: string;
}

export interface LoggerSession {
  id: string;
  name?: string | null;
  started_at: string;
  ended_at?: string | null;
  calories_burned?: number | null;
  session_date: string;
  sets?: LoggedSet[];
}

export interface PlannedExercise {
  exercise_name: string;
  category?: string | null;
  target_sets?: number | null;
  target_reps?: number | null;
}

/** Seconds as "m:ss", or "h:mm:ss" from an hour. */
export function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** How long the session has run. A finished one is frozen at its end. */
export function elapsedSeconds(session: Pick<LoggerSession, "started_at" | "ended_at">, now: Date): number {
  const end = session.ended_at ? new Date(session.ended_at) : now;
  return Math.max(0, Math.round((end.getTime() - new Date(session.started_at).getTime()) / 1000));
}

/** "m:ss", for the rest timer. */
export function formatRestClock(totalSeconds: number): string {
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

export function sessionVolume(session: { sets?: { weight_kg?: number | null; reps?: number | null }[] } | null | undefined): number {
  return (session?.sets || []).reduce((sum, s) => sum + (s.weight_kg || 0) * (s.reps || 0), 0);
}

/** Whole minutes from start to end, or null while the session is running. */
export function sessionMinutes(session: Pick<LoggerSession, "started_at" | "ended_at">): number | null {
  if (!session.ended_at) return null;
  return Math.round((new Date(session.ended_at).getTime() - new Date(session.started_at).getTime()) / 60000);
}

const key = (name: string | null | undefined) => (name || "").trim().toLowerCase();

export function sameExercise(a: string | null | undefined, b: string | null | undefined): boolean {
  return key(a) === key(b);
}

/** This exercise's sets in the session, in the order they were logged. */
export function setsFor(session: LoggerSession | null | undefined, exerciseName: string): LoggedSet[] {
  return (session?.sets || []).filter((s) => s.exercise_name.toLowerCase() === exerciseName.toLowerCase());
}

/** The most recently logged set of this exercise in any session: the "last
 *  time" the entry form offers as placeholders. */
export function lastSetFor<S extends { exercise_name: string; logged_at: string }>(sets: S[], exerciseName: string): S | null {
  const name = exerciseName.toLowerCase();
  let best: S | null = null;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const s of sets) {
    if (s.exercise_name.toLowerCase() !== name) continue;
    const time = new Date(s.logged_at).getTime();
    if (time > bestTime) {
      bestTime = time;
      best = s;
    }
  }
  return best;
}

export interface RailEntry {
  name: string;
  category: string | null;
  sets: number;
}

/** Every exercise the session touches, for the rail under the header: the
 *  ones already logged (in the order first logged, with their set count),
 *  then the routine's still to come, then the one on screen if it is neither
 *  (an exercise just picked from the search has no sets yet, and without it
 *  the rail would hide the thing being logged). */
export function railEntries(
  session: LoggerSession | null | undefined,
  routine: PlannedExercise[],
  current: { name: string; category: string | null } | null,
): RailEntry[] {
  const logged: RailEntry[] = [];
  const byKey = new Map<string, RailEntry>();
  for (const s of session?.sets || []) {
    const k = key(s.exercise_name);
    let entry = byKey.get(k);
    if (!entry) {
      entry = { name: s.exercise_name, category: s.category || null, sets: 0 };
      byKey.set(k, entry);
      logged.push(entry);
    }
    entry.sets += 1;
  }
  const seen = new Set(byKey.keys());
  const planned: RailEntry[] = [];
  for (const ex of routine) {
    const k = key(ex.exercise_name);
    if (seen.has(k)) continue;
    seen.add(k);
    planned.push({ name: ex.exercise_name, category: ex.category || null, sets: 0 });
  }
  const extra = current && key(current.name) && !seen.has(key(current.name)) ? [{ name: current.name, category: current.category, sets: 0 }] : [];
  return [...logged, ...planned, ...extra];
}

/** A routine exercise's "· 4×8", or nothing when either target is missing. */
export function schemeSuffix(ex: PlannedExercise): string {
  return ex.target_sets && ex.target_reps ? ` · ${ex.target_sets}×${ex.target_reps}` : "";
}

/** Trailing-zero-free: 82.5 stays 82.5, 80.0 becomes 80. */
export function formatStep(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export interface StepBounds {
  min: number;
  max: number;
}

/** One tap of a ± stepper. An empty field with a "last time" placeholder
 *  takes that number as it is (the common intent is "same again"); after that
 *  each tap moves by `step` inside the bounds. Returns null when nothing
 *  changes, which is the cue for no haptic at a bound. */
export function stepValue(raw: string, placeholder: string, step: number, direction: 1 | -1, bounds: StepBounds): string | null {
  const clamp = (v: number) => Math.min(bounds.max, Math.max(bounds.min, v));
  const text = raw.trim();
  if (text === "" && placeholder !== "") {
    const ghost = Number(placeholder);
    if (Number.isFinite(ghost)) return formatStep(clamp(ghost));
  }
  const current = text === "" ? 0 : Number(text);
  if (!Number.isFinite(current)) return null;
  const next = clamp(current + step * direction);
  if (formatStep(next) === formatStep(current) && text !== "") return null;
  return formatStep(next);
}
