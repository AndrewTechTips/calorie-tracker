// Which workout is on screen, and starting one.
//
// No React import: the dashboard banner and the ways in from Discover and the
// suggestions open a workout from the first-load bundle. What is in it, the
// exercises and the rows to fill in, is workout.ts, which comes with the
// screens (lazy.ts).
import { api, isConnectivityError } from "../api/api";
import { showToast } from "../components/toast";
import { readAccountItem, writeAccountItem } from "../data/accountStorage";
import { currentQueueOwner, enqueueWrite } from "../data/db";
import { t } from "../i18n/runtime";
import { lockAppScroll, unlockAppScroll } from "../shell/scrollLock";
import { selectedDate } from "./diaryStore";
import { withTrain } from "./lazy";
import { type PlannedExercise, underWay } from "./sessionModel";
import { findSession, PENDING_FLAG, replaceSession, sessionsForDate, type StoredSession, tempId } from "./sessionsStore";

let openId: string | null = null;
const listeners = new Set<() => void>();

function show(id: string | null) {
  openId = id;
  for (const fn of listeners) fn();
}

/** The workout on screen, or null. */
export const activeSessionId = (): string | null => openId;

export function subscribeLogger(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export interface OpenOptions {
  /** Straight to this exercise: Discover's "Log" and the suggestions card. */
  prefill?: { exerciseName: string; category?: string | null; reps?: number | null } | null;
  /** What to do, in order: chosen by hand, a routine, or an earlier workout. */
  plan?: PlannedExercise[] | null;
  /** The plan is a routine, or one of the week's days. */
  routine?: boolean;
  /** What a new workout is called; one without a name goes by its muscles. */
  name?: string | null;
}

export function openSession(sessionId: string, options: OpenOptions = {}): void {
  if (!findSession(sessionId)) return;
  show(sessionId);
  lockAppScroll("logger");
  withTrain(
    (m) => m.mountLogger(options),
    () => {
      closeSession();
      showToast(t("common.openFailed"), "error");
    },
  );
}

export function closeSession(): void {
  if (!openId) return;
  show(null);
  // A workout opened from the diary's day list leaves the calendar under it;
  // the diary holds the page under its own name until it closes.
  unlockAppScroll("logger");
}

/** What the workout under way is made of, kept on the device (workout.ts). */
export const PLAN_ITEM = "workout-plan";

/** A workout begun offline came back from the server under its real id. */
export function renameOpenSession(fromId: string, toId: string): void {
  const plan = readAccountItem(PLAN_ITEM);
  if (plan?.includes(fromId)) writeAccountItem(PLAN_ITEM, plan.replaceAll(fromId, toId));
  if (openId === fromId) show(toId);
}

let starting = false;

/** Opens the workout under way on the diary's selected day (today unless the
 *  calendar picked another), or begins one there. One that is finished, or was
 *  left open in the morning, stays as it is: this is a new one. Offline it stands on the device and is queued,
 *  so a workout can begin in a basement. Resolves to whether one is open. */
export async function startOrOpenSession(options: OpenOptions = {}): Promise<boolean> {
  const date = selectedDate();
  const existing = sessionsForDate(date).find((s) => underWay(s));
  if (existing) {
    openSession(existing.id, options);
    return true;
  }
  if (starting) return false; // two taps are one workout
  starting = true;
  const payload = { session_date: date, ...(options.name ? { name: options.name } : {}) };
  const ownerId = currentQueueOwner();
  try {
    const session = (await api.createWorkoutSession(payload)) as StoredSession;
    if (ownerId !== currentQueueOwner()) return false; // signed out meanwhile
    replaceSession(session);
    openSession(session.id, options);
    return true;
  } catch (err) {
    if (!isConnectivityError(err)) {
      showToast((err instanceof Error && err.message) || t("workoutDiary.toastError"), "error");
      return false;
    }
    if (ownerId !== currentQueueOwner()) return false;
    const now = new Date().toISOString();
    const local: StoredSession = {
      id: tempId("session"),
      session_date: date,
      name: options.name ?? null,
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
    showToast(t("toast.queuedOffline"), "default");
    openSession(local.id, options);
    return true;
  } finally {
    starting = false;
  }
}
