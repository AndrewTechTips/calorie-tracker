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

// ---------------------------------------------------------------------------
// Dates (UPGRADE_PLAN.md Phase 3.2f; were js/workouts/workoutState.js).
// Plain local-clock dates (YYYY-MM-DD), matching the plain `date` column
// workout_sessions.session_date is (sql/schema.sql). Deliberately simpler than
// the app's backend-timezone-aware "local today" (routers/day.py): a calendar's
// "today" does not need to flip at the same instant as the dashboard's.
// ---------------------------------------------------------------------------
export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIso(now: Date = new Date()): string {
  return isoDate(now);
}

export function parseIsoDate(iso: string): Date {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** The number the server will give the next set of this exercise. Mirrors
 *  backend/routers/workouts.py: per EXERCISE within the session,
 *  case-insensitively, not per session. Kept in sync by hand; a wrong guess is
 *  cosmetic and corrected by the server's answer. */
export function nextSetNumber(session: { sets?: { exercise_name?: string | null }[] } | null | undefined, exerciseName: string): number {
  const name = (exerciseName || "").trim().toLowerCase();
  return 1 + (session?.sets || []).filter((s) => (s.exercise_name || "").trim().toLowerCase() === name).length;
}

// ---------------------------------------------------------------------------
// The Train tab and the Progress tab's training card
// ---------------------------------------------------------------------------
type Dated = { session_date: string };

/** Consecutive days with a session, ending today, or yesterday when today has
 *  none yet: today not trained yet does not zero an intact streak (the same
 *  "today isn't over" rule backend/services/trends_service.py applies). */
export function streakDays(sessions: Dated[], now: Date = new Date()): number {
  const dates = new Set(sessions.map((s) => s.session_date));
  const cursor = parseIsoDate(todayIso(now));
  if (!dates.has(isoDate(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (dates.has(isoDate(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export interface TrainingSummary {
  sessionsThisWeek: number;
  streak: number;
  /** Display only: burned calories never offset the daily budget (see
   *  analytics_service.calculate_tdee_with_logged_activity). */
  burnedToday: number;
  lastExercise: string | null;
}

/** The Progress tab's one-line training card, or null with no sessions. */
export function trainingSummary(
  sessions: (Dated & { calories_burned?: number | null; sets?: { exercise_name: string }[] })[],
  now: Date = new Date(),
): TrainingSummary | null {
  if (!sessions.length) return null;
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const weekAgoIso = isoDate(weekAgo);
  const today = todayIso(now);
  const newest = newestFirst(sessions)[0];
  return {
    sessionsThisWeek: sessions.filter((s) => s.session_date >= weekAgoIso).length,
    streak: streakDays(sessions, now),
    burnedToday: sessions.filter((s) => s.session_date === today).reduce((sum, s) => sum + (s.calories_burned || 0), 0),
    lastExercise: newest?.sets?.[newest.sets.length - 1]?.exercise_name || null,
  };
}

/** Newest date first. The API returns them so, but an offline session is
 *  added at the front and a same-day pair can tie, so the order shown never
 *  depends on how a row arrived. Stable for ties. */
export function newestFirst<S extends Dated>(sessions: S[]): S[] {
  return [...sessions].sort((a, b) => (a.session_date < b.session_date ? 1 : a.session_date > b.session_date ? -1 : 0));
}

export type TodayState =
  | { kind: "progress"; session: LoggerSession }
  | { kind: "done"; session: LoggerSession }
  | { kind: "planned" }
  | { kind: "rest" };

/** The Today card's four states, in priority order. An OPEN session (no
 *  ended_at, the same test the backend's duration estimate uses) outranks
 *  everything: mid-workout, the only thing to offer is the way back in. */
export function todayState(todays: LoggerSession[], hasPlan: boolean): TodayState {
  const open = todays.find((s) => !s.ended_at);
  if (open) return { kind: "progress", session: open };
  const finished = todays.find((s) => s.ended_at);
  if (finished) return { kind: "done", session: finished };
  return hasPlan ? { kind: "planned" } : { kind: "rest" };
}
