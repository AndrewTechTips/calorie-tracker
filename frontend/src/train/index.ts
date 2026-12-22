// The Train tab's public surface (UPGRADE_PLAN.md Phase 3.2f; was
// js/workouts/index.js). This is what the rest of the app imports: src/app/
// (boot, the offline drain, sign-out, the tab switch), src/progress/ (the
// sessions for its training tile) and src/discover/ (the "Log" deep links).
// Nothing outside src/train/ reaches past it.
//
// No React import: it is in the first-load bundle. The tab itself
// (TrainTab.tsx) and every sheet are in the lazy Train chunk, loaded through
// lazy.ts.
import { t } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import { unlockAppScroll } from "../shell/scrollLock";
import { resetDiary, setDiary } from "./diaryStore";
import { withTrain } from "./lazy";
import { activeSessionId, closeSession, renameOpenSession, startOrOpenSession } from "./logger";
import { todayIso } from "./sessionModel";
import { allSetsFlat, forgetSessionLoads, getSessions, loadSessions, removeSession, replaceSession, type StoredSession } from "./sessionsStore";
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

/** "Start" on today's planned routine: straight into the logger with the
 *  routine's exercises as chips. */
export function startRoutineToday(routine: Pick<PlanDay, "exercises"> | null): void {
  selectToday();
  void startOrOpenSession({ routine: routine?.exercises || [] });
}

/** "Free session" / "Start workout": today, unplanned (or the session
 *  already there). */
export function startFreeSession(): void {
  selectToday();
  void startOrOpenSession();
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

export function getCachedSets() {
  return allSetsFlat();
}

// ---------------------------------------------------------------------------
// Offline replay (Phase 0.4), called by src/data/writeQueue.ts as each
// queued workout write reaches the server. src/data/writeQueue.ts decides WHEN; this decides
// what it means to the sessions.
// ---------------------------------------------------------------------------
/** A queued create or set came back. `tempSessionId` is passed only for a
 *  replayed session creation, whose local stand-in has a different id from
 *  the row the server just made and is dropped rather than updated. */
export function applySyncedWorkoutSession(saved: StoredSession, tempSessionId: string | null = null): void {
  if (tempSessionId) {
    removeSession(tempSessionId);
    // Whoever was mid-workout stays on the same session, under its real id.
    renameOpenSession(tempSessionId, saved.id);
  }
  replaceSession(saved);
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
  initRoutineBanner((plan) => startRoutineToday(plan));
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
