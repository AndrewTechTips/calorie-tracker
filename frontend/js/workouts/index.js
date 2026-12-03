// Workout Diary — the folder's public surface and its only wiring.
//
// This is what the rest of the app imports (app.js, progress.js, discover.js); nothing outside this folder reaches past it into an individual
// module. Everything here was the tail of the old single-file workoutDiary.js
// (Phase 0.3) — fullscreen open/close, the two deep-link entry points, the
// boot/cache exports, and initWorkoutDiary()'s listener wiring — moved as-is.
//
// The month calendar and day detail are React since Phase 3.2b
// (src/train/WorkoutDiary.tsx), the session logger since 3.2e
// (src/train/SessionLogger.tsx, opened through src/train/logger.ts).
import { api } from "../api.js";
import { onLanguageChange } from "../i18n.js";
import { getTodayPlan, initRoutineBanner, subscribePlan } from "../../src/train/weeklyPlan";
import { allSetsFlat, removeSessionFromCache, replaceSession, state, todayIso } from "./workoutState.js";
import { cacheSessions, hydrateSessionsFromCache } from "./offline.js";
import { notifyTrainChanged } from "../../src/train/sessionsSignal";
import { withTrain } from "../../src/train/lazy";
import { showToast } from "../ui.js";
import { t as tr } from "../i18n.js";
import { renderCard } from "./card.js";
import { activeSessionId, closeSession, openSession, renameOpenSession, startOrOpenSession } from "../../src/train/logger";
import { initTrainView, onTrainTabOpened, renderTrain, setTrainActions } from "./trainView.js";

// Re-exported rather than let app.js import trainView.js directly: this module
// is the folder's only public surface, and switchView() needs exactly this one
// function to catch the tab up when it becomes visible.
export { onTrainTabOpened };

const el = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Fullscreen open/close
// ---------------------------------------------------------------------------
// The diary is a React island (src/train/WorkoutDiary.tsx), loaded the first
// time it is opened; it closes itself.
function openView() {
  withTrain(
    (m) => m.openWorkoutDiaryView(),
    () => showToast(tr("common.openFailed"), "error"),
  );
}

// `prefillExerciseName`/`prefillReps`: from suggestions.js's "log this
// workout" card or discover.js's exercise-library/workout-plan "Log" action
// — jumps straight to today, ensures a session exists, and opens that
// exercise's set-entry panel directly rather than making the user pick it
// again from the search box.
export function openWorkoutDiary(prefillExerciseName = null, prefillReps = null, prefillCategory = null) {
  state.selectedDate = todayIso();
  // Phase 2.1: with the logger on its own surface, a deep link that names an
  // exercise goes STRAIGHT there. Opening the month calendar first and then
  // stacking the session on top of it was an artefact of the two living in one
  // view — it put a screen the user did not ask for between them and the set
  // they came to log, and left two overlapping surfaces to unwind afterwards.
  if (prefillExerciseName) {
    startOrOpenSession({ prefill: { exerciseName: prefillExerciseName, reps: prefillReps, category: prefillCategory } });
    return;
  }
  openView();
}

// Weekly Plan integration (src/train/weeklyPlan.ts) — "Start" on today's
// planned routine. Ensures/opens today's session exactly like the calendar's
// own "Start workout" button, but seeds the exercise picker with the whole
// routine as tap-to-select suggestion chips instead of leaving it on a blank
// search box.
export function startRoutineToday(routine) {
  state.selectedDate = todayIso();
  startOrOpenSession({ routine: routine?.exercises || [] }); // straight into the logger, not via the calendar
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
export async function loadWorkoutSessions() {
  try {
    state.sessions = await api.listWorkoutSessions();
    // The cache is only ever a picture of what the server last confirmed, so
    // it is written here and nowhere else on this path (Phase 0.4).
    cacheSessions();
  } catch {
    // Previously this set the list to [] — which on a cold OFFLINE open wiped
    // the calendar, the diary, the streak and the Progress-tab card, as if the
    // user had never trained. Falling back to the last cached list shows their
    // real history instead; [] stays the answer only when there is genuinely
    // nothing cached (a first run, or storage unavailable).
    state.sessions = (await hydrateSessionsFromCache()) || [];
  }
  renderCard();
  renderTrain();
  return state.sessions;
}

// ---------------------------------------------------------------------------
// Offline replay hooks (Phase 0.4) — called by app.js's drainWriteQueue() as
// each queued workout write finally reaches the server. Kept here rather than
// in app.js so the folder's state stays owned by the folder: app.js decides
// WHEN a replay happens, this decides what it means to the diary.
// ---------------------------------------------------------------------------
function rerenderAfterSync() {
  notifyTrainChanged(); // the diary's calendar dots and day list
  renderCard();
  renderTrain();
  cacheSessions();
}

/** A queued create/add came back. `tempSessionId` is passed only for a
 *  replayed session creation, where the local stand-in has a different id from
 *  the row the server just made and has to be dropped rather than updated. */
export function applySyncedWorkoutSession(saved, tempSessionId = null) {
  if (tempSessionId) {
    removeSessionFromCache(tempSessionId);
    // Keep whoever was mid-workout pointed at the same session they were
    // looking at a moment ago, now under its real id.
    renameOpenSession(tempSessionId, saved.id);
  }
  replaceSession(saved);
  rerenderAfterSync();
}

/** A queued write that can never succeed (a real rejection on replay, not a
 *  connectivity failure) — drop the local stand-in rather than leave a row
 *  that will never sync. Mirrors app.js's rollbackNewLog for food. */
export function dropUnsyncableWorkoutSession(tempSessionId) {
  removeSessionFromCache(tempSessionId);
  closeSessionIfOpen(tempSessionId);
  rerenderAfterSync();
}

function closeSessionIfOpen(id) {
  if (activeSessionId() === id) closeSession();
}

export function getCachedSets() {
  return allSetsFlat();
}
export function getCachedSessions() {
  return state.sessions;
}

// Set by app.js — switchView lives there, and this folder must not import it.
let onOpenTrainTab = null;
export function setOpenTrainTab(fn) {
  onOpenTrainTab = fn;
}

export function initWorkoutDiary() {
  initTrainView();
  // The Train tab composes this folder rather than reaching into it: every
  // action it offers is a function that already existed here, injected once.
  // Injected rather than imported: the
  // tab sits ABOVE these modules, so importing downward would close a cycle.
  setTrainActions({
    startPlanned: (plan) => startRoutineToday(plan),
    startFree: () => {
      // "Free session" and "Start workout" both mean today, unplanned. Reuses
      // startOrOpenSession's own "a session already exists on this date"
      // handling; the calendar is not involved.
      state.selectedDate = todayIso();
      startOrOpenSession();
    },
    openSession: (sessionId) => openSession(sessionId),
    openCalendar: () => openWorkoutDiary(),
    // The weekly plan is React (src/train/WeekStrip.tsx, RoutineSheets.tsx).
    openRoutines: () =>
      withTrain(
        (m) => m.openRoutines(),
        () => showToast(tr("common.openFailed"), "error"),
      ),
    planForToday: () => getTodayPlan(),
    // The cardio sheet is React (src/train/CardioSheet.tsx).
    openCardio: () =>
      withTrain(
        (m) => m.openCardio(),
        () => showToast(tr("common.openFailed"), "error"),
      ),
  });

  // The dashboard's "Today is Push" banner, and the Today card, follow the
  // plan: it arrives with the boot data, and changes in the routine sheets.
  initRoutineBanner((plan) => startRoutineToday(plan));
  subscribePlan(() => renderTrain());

  // Progress tab -> Train tab. It used to open the month-calendar diary
  // directly, which was the only door that existed; now that Train is a real
  // destination, sending a user there instead lands them on the Today card
  // rather than three zones deeper than they asked for.
  el("workout-diary-open-btn").addEventListener("click", () => onOpenTrainTab?.());
  // The diary and the logger follow the language by themselves (React).
  onLanguageChange(renderCard);
}
