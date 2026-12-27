// What a workout does to the server: log a set, take one back, say how it
// felt, finish, delete.
//
// Logging and taking back are OPTIMISTIC, like food and water: it is the most
// rapid-fire action in the app, between two sets on gym wifi, so everything
// visible happens on the person's own numbers and the answer reconciles or
// rolls back. Do not turn one into await-then-render.
import { api, isConnectivityError } from "../api/api";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { currentQueueOwner, enqueueWrite, listQueuedWrites, removeQueuedWrite } from "../data/db";
import { t } from "../i18n/runtime";
import { type CelebrationEvent, celebrateFinishedSession, celebratePr, type JudgedSession } from "./celebrations";
import { keyOf } from "./exercises/find";
import { strengthOf } from "./history";
import { gt } from "./i18n";
import { activeSessionId, closeSession } from "./logger";
import { type LoggedSet, type LoggerSession, nextSetNumber, type PlannedExercise } from "./sessionModel";
import { allSetsFlat, findSession, getSessions, isTempId, PENDING_FLAG, removeSession, replaceSession, type StoredSession } from "./sessionsStore";

type CachedSet = LoggedSet & { session_id?: string; created_at?: string; [PENDING_FLAG]?: boolean };
type CachedSession = Omit<LoggerSession, "sets"> & { sets?: CachedSet[] };

const put = (s: CachedSession) => replaceSession(s as StoredSession);
const session = (id: string | null) => findSession(id) as CachedSession | null;

function errorText(err: unknown): string {
  return (err instanceof Error && err.message) || t("workoutDiary.toastError");
}

/** Sets on their way to the server, under the id they were given here. */
const onTheWay = new Map<string, Promise<void>>();
/** The server's id for a set logged in this visit. */
const real = new Map<string, string>();
/** Taken back before the server had answered. */
const unwanted = new Set<string>();

export const realId = (id: string): string | null => real.get(id) ?? null;

/** Being deleted: an answer from before that must not bring one back. */
const going = new Set<string>();

const alike = (a: LoggedSet, b: LoggedSet) => a.exercise_name === b.exercise_name && a.reps === b.reps && (a.weight_kg || 0) === (b.weight_kg || 0);

/** Folds the server's workout back in, keeping the sets still on their way.
 *  The answer may have been built before they arrived, or just after: then it
 *  has them already, and each is there once. */
function reconcile(saved: CachedSession, confirmed: string | null) {
  const now = session(saved.id)?.sets ?? [];
  const waiting = now.filter((s) => s[PENDING_FLAG] && s.id !== confirmed);
  const known = new Set([...now.map((s) => s.id), ...real.values()]);
  const unclaimed = [...waiting];
  const kept = (saved.sets ?? []).filter((s) => {
    if (going.has(s.id)) return false;
    if (known.has(s.id)) return true;
    const at = unclaimed.findIndex((w) => alike(w, s));
    if (at >= 0) unclaimed.splice(at, 1);
    return at < 0;
  });
  put({ ...saved, sets: [...kept, ...waiting] });
}

function dropSet(sessionId: string, setId: string) {
  const current = session(sessionId);
  if (current) put({ ...current, sets: (current.sets ?? []).filter((s) => s.id !== setId) });
}

export interface SetEntry {
  id: string;
  sessionId: string;
  name: string;
  category: string | null;
  weightKg: number;
  reps: number;
}

function queueSet(target: CachedSession, payload: object, setId: string, ownerId: string | null) {
  if (unwanted.delete(setId)) return;
  void enqueueWrite({
    type: "addWorkoutSet",
    payload,
    sessionId: isTempId(target.id) ? null : target.id,
    sessionTempId: isTempId(target.id) ? target.id : null,
    tempId: setId,
    ownerId,
  });
}

/** One record per exercise in a workout: the third heavier set in a row is
 *  not a third surprise. */
const recordsTold = new Set<string>();

/** Logs a set. Everything visible is done when this returns. */
export function logSet({ id, sessionId, name, category, weightKg, reps }: SetEntry, { quiet = false } = {}): void {
  const target = session(sessionId);
  if (!target) return;
  const ownerId = currentQueueOwner();
  const key = keyOf(name);
  const before = allSetsFlat()
    .filter((s) => keyOf(s.exercise_name) === key)
    .map((s) => strengthOf(s) ?? 0);
  const payload = { exercise_name: name, category, reps, weight_kg: weightKg, rpe: null };
  const now = new Date().toISOString();
  put({
    ...target,
    sets: [...(target.sets ?? []), { id, session_id: target.id, ...payload, set_number: nextSetNumber(target, name), logged_at: now, created_at: now, [PENDING_FLAG]: true }],
  });

  // There must have been something to beat, and it must be beaten.
  const strength = strengthOf({ exercise_name: name, weight_kg: weightKg, reps });
  const best = Math.max(0, ...before);
  const told = `${sessionId}:${key}`;
  if (!quiet && strength !== null && best > 0 && strength > best && !recordsTold.has(told)) {
    recordsTold.add(told);
    celebratePr({ name, weightKg, reps });
  }

  // One the server has not seen yet has no id to log against.
  if (isTempId(target.id)) {
    queueSet(target, payload, id, ownerId);
    return;
  }
  const known = new Set((target.sets ?? []).map((s) => s.id));
  const send = async () => {
    try {
      const saved = (await api.addWorkoutSet(target.id, payload)) as CachedSession;
      const taken = new Set(real.values());
      const mine = (saved.sets ?? []).filter((s) => !known.has(s.id) && !taken.has(s.id) && s.exercise_name === name && s.reps === reps && (s.weight_kg || 0) === weightKg).at(-1);
      if (mine) real.set(id, mine.id);
      if (unwanted.delete(id) && mine) {
        going.add(mine.id);
        await sendDelete(target.id, mine.id);
        return;
      }
      if (ownerId === currentQueueOwner()) reconcile(saved, id);
    } catch (err) {
      if (isConnectivityError(err)) {
        queueSet(target, payload, id, ownerId);
        if (ownerId === currentQueueOwner()) showToast(t("toast.queuedOffline"), "default");
        return;
      }
      if (ownerId !== currentQueueOwner()) return;
      unwanted.delete(id);
      dropSet(target.id, id);
      showToast(errorText(err), "error");
    } finally {
      onTheWay.delete(id);
    }
  };
  onTheWay.set(id, send());
}

async function sendDelete(sessionId: string, setId: string): Promise<void> {
  const ownerId = currentQueueOwner();
  try {
    const saved = (await api.deleteWorkoutSet(setId)) as CachedSession;
    if (ownerId === currentQueueOwner()) reconcile(saved, null);
    going.delete(setId);
  } catch (err) {
    going.delete(setId);
    if (ownerId !== currentQueueOwner()) return;
    // Still on the server: what it says stands.
    try {
      reconcile((await api.getWorkoutSession(sessionId)) as CachedSession, null);
    } catch {
      /* offline: the copy brought back below stands */
    }
    showToast(errorText(err), "error");
    throw err;
  }
}

/** Takes a set back. One the server has never seen goes with its queued
 *  write, or the next connection would log it again. */
export async function takeBackSet(sessionId: string, setId: string): Promise<void> {
  const id = real.get(setId) ?? setId;
  const removed = session(sessionId)?.sets?.find((s) => s.id === id || s.id === setId);
  dropSet(sessionId, removed?.id ?? id);
  if (isTempId(id)) {
    if (onTheWay.has(id)) {
      unwanted.add(id); // send() deletes it as soon as it has an id
      return;
    }
    const queued = (await listQueuedWrites()).find((q) => q.type === "addWorkoutSet" && q.tempId === id);
    if (queued) await removeQueuedWrite(queued.id);
    return;
  }
  going.add(id);
  await sendDelete(sessionId, id).catch(() => {
    const now = session(sessionId);
    if (removed && now && !now.sets?.some((s) => s.id === removed.id)) put({ ...now, sets: [...(now.sets ?? []), removed] });
  });
}

/** How an exercise felt, kept on its last set (`rpe`). Shown at once; a word
 *  that could not be saved is not worth an error in the middle of a workout. */
export async function rateSet(sessionId: string, setId: string, rpe: number | null): Promise<void> {
  const mark = (value: number | null) => {
    const now = session(sessionId);
    if (now) put({ ...now, sets: (now.sets ?? []).map((s) => (s.id === setId ? { ...s, rpe: value } : s)) });
  };
  const before = session(sessionId)?.sets?.find((s) => s.id === setId)?.rpe ?? null;
  mark(rpe);
  const ownerId = currentQueueOwner();
  try {
    const saved = (await api.updateWorkoutSet(setId, { rpe })) as CachedSession;
    if (ownerId === currentQueueOwner()) reconcile(saved, null);
  } catch {
    if (ownerId === currentQueueOwner()) mark(before);
  }
}

let finishing = false;

/** Finishes the workout and says what it was. Null when it could not. */
export async function finishSession(sessionId: string, planned: PlannedExercise[]): Promise<CelebrationEvent | null> {
  if (finishing) return null;
  finishing = true;
  const ownerId = currentQueueOwner();
  try {
    await Promise.allSettled([...onTheWay.values()]);
    if (isTempId(sessionId)) {
      showToast(gt("gym.finishOffline"), "default");
      return null;
    }
    const saved = (await api.finishWorkoutSession(sessionId)) as CachedSession;
    if (ownerId !== currentQueueOwner()) return null;
    reconcile(saved, null);
    // Judged on the SERVER's workout: the sets it counts are the ones kept.
    return celebrateFinishedSession(saved as JudgedSession, getSessions() as JudgedSession[], planned);
  } catch (err) {
    showToast(isConnectivityError(err) ? gt("gym.finishOffline") : errorText(err), isConnectivityError(err) ? "default" : "error");
    return null;
  } finally {
    finishing = false;
  }
}

/** A workout begun and left with nothing in it: gone, with nothing said. */
export async function discardEmpty(sessionId: string): Promise<void> {
  removeSession(sessionId);
  try {
    if (!isTempId(sessionId)) {
      await api.deleteWorkoutSession(sessionId);
      return;
    }
    const queued = (await listQueuedWrites()).find((q) => q.type === "createWorkoutSession" && q.tempId === sessionId);
    if (queued) await removeQueuedWrite(queued.id);
  } catch {
    // Still there the next time the workouts are read; nothing was lost.
  }
}

/** Gone at once, with the shared undo toast; the DELETE waits for its window. */
export function deleteSession(id: string): void {
  const removed = findSession(id);
  if (!removed) return;
  deleteWithUndo({
    removeNow: () => {
      removeSession(id);
      if (activeSessionId() === id) closeSession();
    },
    // Only this one comes back: putting the whole earlier list back would also
    // undo anything logged elsewhere during the undo window.
    restore: () => {
      if (!findSession(id)) replaceSession(removed);
    },
    callDelete: () => api.deleteWorkoutSession(id),
    removedToastKey: "workoutDiary.toastSessionDeleted",
    revertToastKey: "workoutDiary.toastError",
  });
}
