// Which session the logger shows, and what it is showing about it
// (UPGRADE_PLAN.md Phase 3.2e). It replaced the logger half of
// js/workouts/workoutState.js (activeSessionId, activeExerciseName,
// pendingPrefill, the routine hand-off) and the open/close/start code of
// sessionView.js.
//
// No React import: the dashboard banner, the Train tab's Today card and the
// deep links from Discover and the suggestions all open the logger from the
// first-load bundle. The view itself (SessionLogger.tsx) is in the lazy Train
// chunk and mounts the first time a session is opened.
import { api, isConnectivityError } from "../../js/api.js";
import { enqueueWrite } from "../../js/db.js";
import { t } from "../../js/i18n.js";
import { lockAppScroll, showToast, unlockAppScroll, vibrate } from "../../js/ui.js";
import { renderCard } from "../../js/workouts/card.js";
import { cacheSessions, PENDING_FLAG, tempId } from "../../js/workouts/offline.js";
import { renderTrain } from "../../js/workouts/trainView.js";
import { findSession, replaceSession, sessionsForDate, state } from "../../js/workouts/workoutState.js";
import { isDiaryOpen } from "./diaryStore";
import { withTrain } from "./lazy";
import type { PlannedExercise } from "./sessionModel";
import { notifyTrainChanged } from "./sessionsSignal";

export interface Exercise {
  name: string;
  category: string | null;
}

export interface RestTimer {
  endAt: number;
  totalMs: number;
}

export interface LoggerState {
  /** The session on screen, or null when the logger is closed. */
  sessionId: string | null;
  /** The exercise being logged; null shows the exercise picker. */
  exercise: Exercise | null;
  /** The routine the session was started from, [] for a free session. */
  routine: PlannedExercise[];
  /** Counts exercise selections. The entry form is keyed by it, so a newly
   *  picked exercise (even the same one again) starts with empty fields. */
  selection: number;
  /** Counts picker openings. The search is keyed by it, so it starts empty. */
  pickerOpens: number;
  /** Reps from a deep link, put into the first form for that exercise. */
  prefillReps: number | null;
  rest: RestTimer | null;
}

const CLOSED: LoggerState = {
  sessionId: null,
  exercise: null,
  routine: [],
  selection: 0,
  pickerOpens: 0,
  prefillReps: null,
  rest: null,
};

let snapshot: LoggerState = CLOSED;
const listeners = new Set<() => void>();

function set(next: Partial<LoggerState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getLogger(): LoggerState {
  return snapshot;
}

export function subscribeLogger(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function activeSessionId(): string | null {
  return snapshot.sessionId;
}

export interface OpenOptions {
  /** Discover's "Log" and the suggestions card: straight to this exercise. */
  prefill?: { exerciseName: string; category?: string | null; reps?: number | null } | null;
  /** The weekly plan's Start: the routine's exercises as chips and on the rail. */
  routine?: PlannedExercise[] | null;
}

export function openSession(sessionId: string, { prefill = null, routine = null }: OpenOptions = {}): void {
  if (!findSession(sessionId)) return;
  set({
    sessionId,
    routine: routine ?? [],
    exercise: prefill ? { name: prefill.exerciseName, category: prefill.category || null } : null,
    selection: snapshot.selection + 1,
    pickerOpens: snapshot.pickerOpens + 1,
    prefillReps: prefill?.reps || null,
    rest: null,
  });
  lockAppScroll();
  withTrain(
    (m) => m.mountLogger(),
    () => {
      closeSession();
      showToast(t("common.openFailed"), "error");
    },
  );
}

export function closeSession(): void {
  if (!snapshot.sessionId) return;
  set({ ...CLOSED, selection: snapshot.selection, pickerOpens: snapshot.pickerOpens });
  // A session opened from the diary's day list leaves the calendar under it,
  // and that page must stay held until the diary itself closes.
  if (!isDiaryOpen()) unlockAppScroll();
}

/** A queued session came back from the server under its real id. */
export function renameOpenSession(fromId: string, toId: string): void {
  if (snapshot.sessionId === fromId) set({ sessionId: toId });
}

export function selectExercise(name: string, category: string | null): void {
  set({ exercise: { name, category }, selection: snapshot.selection + 1, prefillReps: null });
}

export function showPicker(): void {
  set({ exercise: null, pickerOpens: snapshot.pickerOpens + 1, prefillReps: null });
}

// ---------------------------------------------------------------------------
// Rest timer. An absolute end time, not a countdown, so a phone that locks
// mid-rest shows the right figure when it wakes. RestTimer.tsx ticks it.
// ---------------------------------------------------------------------------
export const REST_SECONDS = 90;

export function startRest(seconds = REST_SECONDS): void {
  set({ rest: { endAt: Date.now() + seconds * 1000, totalMs: seconds * 1000 } });
}

/** Ends the rest with a buzz once its time is up. Returns whether it ended. */
export function finishRestIfDue(now = Date.now()): boolean {
  if (!snapshot.rest || snapshot.rest.endAt - now > 0) return false;
  set({ rest: null });
  vibrate(20);
  return true;
}

export function adjustRest(deltaSeconds: number): void {
  if (!snapshot.rest) return;
  set({ rest: { ...snapshot.rest, endAt: snapshot.rest.endAt + deltaSeconds * 1000 } });
  finishRestIfDue();
}

export function skipRest(): void {
  set({ rest: null });
}

// ---------------------------------------------------------------------------
// Starting a session
// ---------------------------------------------------------------------------
function repaint() {
  notifyTrainChanged();
  renderCard();
  renderTrain();
}

/** Opens the session already on state.selectedDate, or creates one there.
 *  Offline, the session is stood up locally and queued, so a workout can be
 *  started in a basement gym; a real rejection is a toast. */
export async function startOrOpenSession(options: OpenOptions = {}): Promise<void> {
  const date = state.selectedDate;
  const existing = sessionsForDate(date)[0] as { id: string } | undefined;
  if (existing) {
    openSession(existing.id, options);
    return;
  }
  const payload = { session_date: date };
  try {
    const session = (await api.createWorkoutSession(payload)) as { id: string };
    replaceSession(session);
    repaint();
    cacheSessions();
    showToast(t("workoutDiary.toastSessionCreated"), "success");
    openSession(session.id, options);
  } catch (err) {
    if (!isConnectivityError(err)) {
      showToast((err instanceof Error && err.message) || t("workoutDiary.toastError"), "error");
      return;
    }
    const now = new Date().toISOString();
    const local = {
      id: tempId("session"),
      session_date: date,
      name: null,
      started_at: now,
      ended_at: null,
      notes: null,
      // The burn stays blank until the server prices it: a guess here would
      // silently disagree with the real figure.
      calories_burned: null,
      created_at: now,
      sets: [],
      cardio: [],
      [PENDING_FLAG]: true,
    };
    replaceSession(local);
    enqueueWrite({ type: "createWorkoutSession", payload, tempId: local.id });
    repaint();
    showToast(t("toast.queuedOffline"), "default");
    openSession(local.id, options);
  }
}
