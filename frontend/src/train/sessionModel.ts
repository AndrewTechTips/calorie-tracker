// The session logger's arithmetic, kept pure so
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

/** An open workout is under way for half a day; after that it was forgotten,
 *  and is shown as what was done. */
const UNDER_WAY_MS = 12 * 3_600_000;
export function underWay(session: Pick<LoggerSession, "started_at" | "ended_at">, now = Date.now()): boolean {
  return !session.ended_at && now - Date.parse(session.started_at) < UNDER_WAY_MS;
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

// ---------------------------------------------------------------------------
// Dates. Plain local-clock dates (YYYY-MM-DD), matching the plain `date` column
// workout_sessions.session_date is (sql/schema.sql). Deliberately simpler than the
// app's backend-timezone-aware "local today" (routers/day.py): a calendar's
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
