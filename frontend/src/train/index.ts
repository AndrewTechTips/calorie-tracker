// The Train tab's public surface. This is what the rest of the app imports:
// src/app/ (boot, the offline drain, sign-out, the tab switch), src/progress/
// (the sessions for its training tile) and src/discover/ (the "Log" deep links).
// Nothing outside src/train/ reaches past it.
//
// No React import: it is in the first-load bundle. The tab itself
// (TrainTab.tsx) and every sheet are in the lazy Train chunk, loaded through
// lazy.ts.
import { t } from "../i18n/runtime";
import { showToast } from "../components/toast";
import { unlockAppScroll } from "../shell/scrollLock";
import { resetDiary, setDiary } from "./diaryStore";
import type { Group } from "./exercises/catalogue";
import { withTrain } from "./lazy";
import { activeSessionId, closeSession, renameOpenSession, startOrOpenSession } from "./logger";
import { type LoggerSession, todayIso } from "./sessionModel";
import { findSession, forgetSessionLoads, getSessions, loadSessions, PENDING_FLAG, removeSession, replaceSession, type StoredSession } from "./sessionsStore";
import { initRoutineBanner, type PlanDay, resetWeeklyPlan } from "./weeklyPlan";

function openFailed() {
  showToast(t("common.openFailed"), "error");
}

/** Every entry point that means "today" starts there, whatever day the
 *  calendar was last left on. */
function selectToday() {
  setDiary({ selected: todayIso() });
}

/** The month calendar, on today. With an exercise (Discover's "Log", the
 *  suggestions card) it goes STRAIGHT to the logger on that exercise instead:
 *  a calendar first would be a screen nobody asked for between the user and
 *  the set they came to log. */
export function openWorkoutDiary(prefillExerciseName: string | null = null, prefillReps: number | null = null, prefillCategory: string | null = null): void {
  selectToday();
  if (prefillExerciseName) {
    void startOrOpenSession({ prefill: { exerciseName: prefillExerciseName, reps: prefillReps, category: prefillCategory } });
    return;
  }
  withTrain((m) => m.openWorkoutDiaryView(), openFailed);
}

/** Today's planned routine, or a routine picked by hand: straight in, with
 *  its exercises laid out. */
export function startRoutineToday(routine: Pick<PlanDay, "exercises">, name: string): void {
  selectToday();
  void startOrOpenSession({ plan: routine.exercises, routine: true, name });
}

/** An earlier workout again, today. What to lift comes from the last time. */
export function startAgain(session: Pick<LoggerSession, "sets" | "name">): void {
  const inOrder = [...(session.sets ?? [])].sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at));
  const plan = new Map(inOrder.map((s) => [s.exercise_name.trim().toLowerCase(), { exercise_name: s.exercise_name, category: s.category ?? null }]));
  closeSession();
  selectToday();
  void startOrOpenSession({ plan: [...plan.values()], name: session.name ?? null });
}

/** Choosing what to do today, from these muscle groups or from everything. */
export function chooseExercises(groups: Group[] = []): void {
  selectToday();
  withTrain((m) => m.openPickerToStart(groups), openFailed);
}

// ---------------------------------------------------------------------------
// The tab
// ---------------------------------------------------------------------------
// Counts tab opens. TrainTab re-renders on each, which is what moves its
// Today card past midnight: nothing else about "today" changes by itself.
let opens = 0;
const openListeners = new Set<() => void>();

export function trainOpens(): number {
  return opens;
}

export function subscribeTrainOpens(fn: () => void): () => void {
  openListeners.add(fn);
  return () => openListeners.delete(fn);
}

/** The tab became visible. The first time, this loads and mounts it. */
export function onTrainTabOpened(): void {
  opens += 1;
  for (const fn of openListeners) fn();
  withTrain((m) => m.mountTrain(), openFailed);
}

/** Mounts the tab ahead of the first visit, from the boot warm-up, so the
 *  first open shows a filled card instead of an empty one while the chunk
 *  loads. A failure here is silent: the visit itself retries and says so. */
export function prewarmTrain(): void {
  withTrain((m) => m.mountTrain());
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------
/** Every session in the retained window; offline, the account's cached copy. */
export function loadWorkoutSessions(): Promise<StoredSession[]> {
  return loadSessions();
}

export function getCachedSessions(): StoredSession[] {
  return getSessions();
}

// ---------------------------------------------------------------------------
// Offline replay, called by src/data/writeQueue.ts as each
// queued workout write reaches the server. src/data/writeQueue.ts decides WHEN; this decides
// what it means to the sessions.
// ---------------------------------------------------------------------------
/** A queued create or set came back. `tempSessionId` is passed only for a
 *  replayed session creation, whose local stand-in has a different id from
 *  the row the server just made and is dropped rather than updated;
 *  `tempSetId` for a replayed set, which the answer now has. */
export function applySyncedWorkoutSession(saved: StoredSession, tempSessionId: string | null = null, tempSetId: string | null = null): void {
  // Sets queued behind this one stay on screen until their own turn.
  const waiting = (findSession(tempSessionId ?? saved.id)?.sets ?? []).filter((s) => (s as { [PENDING_FLAG]?: boolean })[PENDING_FLAG] && s.id !== tempSetId);
  if (tempSessionId) {
    removeSession(tempSessionId);
  }
  replaceSession(waiting.length ? { ...saved, sets: [...(saved.sets ?? []), ...waiting] } : saved);
  // Whoever was mid-workout stays on the same session, under its real id.
  if (tempSessionId) renameOpenSession(tempSessionId, saved.id);
}

/** A queued set the server rejected: it leaves the workout it was put in. */
export function dropUnsyncableSet(tempSetId: string): void {
  const session = getSessions().find((s) => s.sets?.some((x) => x.id === tempSetId));
  if (session) replaceSession({ ...session, sets: (session.sets ?? []).filter((x) => x.id !== tempSetId) });
}

/** A queued session the server rejected (not a connectivity failure): drop
 *  the stand-in rather than keep a row that will never sync. */
export function dropUnsyncableWorkoutSession(tempSessionId: string): void {
  removeSession(tempSessionId);
  if (activeSessionId() === tempSessionId) closeSession();
}

// ---------------------------------------------------------------------------
// Boot and sign-out
// ---------------------------------------------------------------------------
let openTrainTab: (() => void) | null = null;

/** src/main.ts gives the way to the tab; this module must not import it. */
export function setOpenTrainTab(fn: () => void): void {
  openTrainTab = fn;
}

/** Switches to the Train tab (the Progress training card's button). */
export function goToTrainTab(): void {
  openTrainTab?.();
}

export function initTrain(): void {
  // The dashboard's "Today is Push" banner follows the plan.
  initRoutineBanner((plan) => startRoutineToday(plan, plan.routine_name));
}

/** Sign-out: nothing of this account may stay on screen, and a fetch it
 *  started must not land in the next account's cache. The sessions
 *  themselves go with the query cache (endCacheSession). */
export function resetTrain(): void {
  forgetSessionLoads();
  closeSession();
  unlockAppScroll("diary");
  resetDiary();
  resetWeeklyPlan();
}
