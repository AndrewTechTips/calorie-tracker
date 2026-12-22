// The session logger's writes (UPGRADE_PLAN.md Phase 3.2e; was
// js/workouts/setEntry.js): log a set, delete a set, finish a session,
// delete a session.
//
// Logging a set is OPTIMISTIC, like food and water (CLAUDE.md, "Optimistic
// updates"). It is the most rapid-fire action in the app, between two working
// sets on gym wifi, so the row, the haptic, the rest timer and a PR all happen
// on the user's own numbers before the request is sent; the answer then
// reconciles or rolls back. Do not "simplify" it back to await-then-render.
import { api, isConnectivityError } from "../api/api";
import { currentQueueOwner, enqueueWrite, listQueuedWrites, removeQueuedWrite } from "../data/db";
import { t } from "../../js/i18n.js";
import { bestOneRepMax, estimateOneRepMax } from "./oneRepMax";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { celebrateFinishedSession, celebratePr, type JudgedSession } from "./celebrations";
import { closeSession, getLogger, startRest } from "./logger";
import { type LoggedSet, type LoggerSession, nextSetNumber } from "./sessionModel";
import {
  allSetsFlat,
  findSession,
  getSessions,
  isTempId,
  PENDING_FLAG,
  removeSession,
  replaceSession,
  type StoredSession,
  tempId,
} from "./sessionsStore";

type CachedSet = LoggedSet & { session_id: string; created_at: string; [PENDING_FLAG]?: boolean };
type CachedSession = Omit<LoggerSession, "sets"> & { sets?: CachedSet[] };

const put = (s: CachedSession) => replaceSession(s as StoredSession);

function errorText(err: unknown): string {
  return (err instanceof Error && err.message) || t("workoutDiary.toastError");
}

const session = (id: string | null) => (id ? (findSession(id) as CachedSession | null) : null);

/** Folds the server's session back in WITHOUT dropping sets logged while the
 *  request was in flight. Two straight sets a second apart: the first answer
 *  was built before the second arrived, and replacing the list with it would
 *  make the second row vanish until its own answer landed. `confirmedTempId`
 *  is the row this answer stands for; the server's copy replaces it. */
function reconcile(saved: CachedSession, confirmedTempId: string | null) {
  const current = session(saved.id);
  const stillPending = (current?.sets || []).filter((s) => s[PENDING_FLAG] && s.id !== confirmedTempId);
  put(stillPending.length ? { ...saved, sets: [...(saved.sets || []), ...stillPending] } : saved);
}

function dropSet(sessionId: string, setId: string) {
  const current = session(sessionId);
  if (!current) return;
  put({ ...current, sets: (current.sets || []).filter((s) => s.id !== setId) });
}

function queueSet(target: CachedSession, payload: object, localSetId: string, ownerId: string | null) {
  enqueueWrite({
    type: "addWorkoutSet",
    payload,
    sessionId: isTempId(target.id) ? null : target.id,
    sessionTempId: isTempId(target.id) ? target.id : null,
    tempId: localSetId,
    ownerId,
  });
  if (ownerId !== currentQueueOwner()) return; // signed out meanwhile
  showToast(t("toast.queuedOffline"), "default");
}

export interface SetEntry {
  weightKg: number;
  reps: number;
  rpe: number | null;
}

/** Logs a set of the exercise on screen. Resolves once the server has
 *  answered (or the set is queued); everything visible happens before. */
export async function submitSet({ weightKg, reps, rpe }: SetEntry): Promise<void> {
  const { sessionId, exercise } = getLogger();
  const target = session(sessionId);
  if (!target || !exercise || !reps) return;

  const ownerId = currentQueueOwner();
  // "Was there already a record to beat": history only, before this set.
  const priorBest = bestOneRepMax(allSetsFlat().filter((s) => s.exercise_name.toLowerCase() === exercise.name.toLowerCase()));
  const payload = { exercise_name: exercise.name, category: exercise.category, reps, weight_kg: weightKg, rpe };

  const now = new Date().toISOString();
  const local: CachedSet = {
    id: tempId("set"),
    session_id: target.id,
    exercise_name: payload.exercise_name,
    category: payload.category,
    set_number: nextSetNumber(target, payload.exercise_name),
    reps,
    weight_kg: weightKg,
    rpe,
    logged_at: now,
    created_at: now,
    [PENDING_FLAG]: true,
  };
  put({ ...target, sets: [...(target.sets || []), local] });
  vibrate(12);
  startRest();
  // On the user's own numbers: the lift happened whether or not the request does.
  const newEst = estimateOneRepMax(weightKg, reps);
  if (newEst != null && priorBest != null && newEst > priorBest) celebratePr(newEst, exercise.name);

  // A session the server has not seen yet has no id to POST against.
  if (isTempId(target.id)) {
    queueSet(target, payload, local.id, ownerId);
    return;
  }
  try {
    const saved = (await api.addWorkoutSet(target.id, payload)) as CachedSession;
    if (ownerId === currentQueueOwner()) reconcile(saved, local.id);
  } catch (err) {
    if (isConnectivityError(err)) {
      queueSet(target, payload, local.id, ownerId);
      return;
    }
    dropSet(target.id, local.id);
    showToast(errorText(err), "error");
  }
}

/** Not optimistic: a deletion is a rare, deliberate correction, so the row
 *  leaves once the server agrees. A set the server has never seen (in flight
 *  or queued) is removed locally, and its queued write with it, or the next
 *  drain would re-create it. */
export async function deleteSet(setId: string): Promise<void> {
  const target = session(getLogger().sessionId);
  if (!target) return;
  if (isTempId(setId)) {
    const queued = (await listQueuedWrites()) as { id: number; type: string; tempId?: string }[];
    const entry = queued.find((q) => q.type === "addWorkoutSet" && q.tempId === setId);
    if (entry) await removeQueuedWrite(entry.id);
    dropSet(target.id, setId);
    showToast(t("workoutDiary.toastSetDeleted"), "success");
    return;
  }
  try {
    const saved = (await api.deleteWorkoutSet(setId)) as CachedSession;
    reconcile(saved, null);
    showToast(t("workoutDiary.toastSetDeleted"), "success");
  } catch (err) {
    showToast(errorText(err), "error");
  }
}

let finishing = false;

/** Finishes the session on screen, celebrates what it earned and closes. */
export async function finishSession(): Promise<void> {
  const { sessionId, routine } = getLogger();
  if (!sessionId || finishing) return;
  finishing = true;
  try {
    const saved = (await api.finishWorkoutSession(sessionId)) as CachedSession;
    put(saved);
    showToast(t("workoutDiary.toastSessionFinished"), "success");
    // Judged on the SERVER's session: the sets it counts are the ones kept.
    celebrateFinishedSession(saved as JudgedSession, getSessions() as JudgedSession[], routine);
    if (getLogger().sessionId === sessionId) closeSession();
  } catch (err) {
    showToast(errorText(err), "error");
  } finally {
    finishing = false;
  }
}

/** Gone at once, with the shared undo toast; the DELETE waits for its window. */
export function deleteSession(id: string): void {
  const removed = findSession(id);
  if (!removed) return;
  deleteWithUndo({
    removeNow: () => {
      removeSession(id);
      if (getLogger().sessionId === id) closeSession();
    },
    // Only this session comes back: putting the whole earlier list back
    // would also undo anything logged elsewhere during the undo window.
    restore: () => {
      if (!findSession(id)) replaceSession(removed);
    },
    callDelete: () => api.deleteWorkoutSession(id),
    removedToastKey: "workoutDiary.toastSessionDeleted",
    revertToastKey: "workoutDiary.toastError",
  });
}
