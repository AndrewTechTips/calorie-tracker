// The workout sessions, in the shared query cache (UPGRADE_PLAN.md Phase
// 3.2f). They replaced js/workouts/workoutState.js's `state.sessions`, its
// in-place array, and js/workouts/offline.js's device-wide IndexedDB copy.
//
// Living in the query cache buys three things the old array did not have:
//   - Per-account persistence. The cache is written to disk under the signed-
//     in user's id and deleted at sign-out (src/data/persist.ts). The old copy
//     had ONE key for the whole device and was never cleared, so a second
//     account opening the app offline was shown the first one's workouts.
//   - A sign-out that forgets. endCacheSession() clears the cache; the old
//     array survived sign-out in memory and showed the previous account's
//     sessions to the next until a fetch replaced them.
//   - Change by reference. Every write is a NEW array, so React reads it with
//     useSyncExternalStore and nothing has to be told to re-render.
//
// Offline rows (a temp id, PENDING_FLAG) are persisted with the rest, the same
// as the dashboard's offline food logs: a workout logged in a basement gym
// stays on screen after a reload, and the queued write that stands behind it
// replaces it on reconnect (src/data/writeQueue.ts -> applySyncedSession).
//
// No React import: the first-load bundle (the dashboard banner, the Progress
// card, the offline drain) reads and writes this.
import { api } from "../api/api";
import { queryClient, sessionsKey } from "../data/queryClient";
import type { LoggerSession } from "./sessionModel";

/** Marks a session or set that exists locally but not yet on the server. */
export const PENDING_FLAG = "_pending";

export type StoredSession = LoggerSession & { cardio?: unknown[]; notes?: string | null; created_at?: string; [PENDING_FLAG]?: boolean };

/** A client-side id for a row the server has not seen. Prefixed and plainly
 *  not a UUID, so one that leaks into a request URL 404s loudly instead of
 *  acting on someone else's row. */
export function tempId(kind: string): string {
  return `temp-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isTempId(id: unknown): boolean {
  return typeof id === "string" && id.startsWith("temp-");
}

const EMPTY: StoredSession[] = [];
const HASH = JSON.stringify(sessionsKey);

/** Newest first, as the API returns them. Stable between writes. */
export function getSessions(): StoredSession[] {
  return (queryClient.getQueryData(sessionsKey) as StoredSession[] | undefined) ?? EMPTY;
}

function setSessions(next: StoredSession[]): void {
  queryClient.setQueryData(sessionsKey, next);
}

/** Calls `fn` when the list changes: a write, a restore from disk at sign-in,
 *  or the cache being emptied at sign-out. */
export function subscribeSessions(fn: () => void): () => void {
  let last = getSessions();
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryHash !== HASH) return;
    const now = getSessions();
    if (now === last) return;
    last = now;
    fn();
  });
}

export function findSession(id: string | null | undefined): StoredSession | null {
  return id ? (getSessions().find((s) => s.id === id) ?? null) : null;
}

export function sessionsForDate(dateIso: string): StoredSession[] {
  return getSessions().filter((s) => s.session_date === dateIso);
}

export function allSetsFlat(): NonNullable<StoredSession["sets"]> {
  return getSessions().flatMap((s) => s.sets || []);
}

/** Puts the server's (or an optimistic) copy of a session in place, or at the
 *  front when it is new. */
export function replaceSession(updated: StoredSession): void {
  const list = getSessions();
  const idx = list.findIndex((s) => s.id === updated.id);
  setSessions(idx >= 0 ? list.map((s, i) => (i === idx ? updated : s)) : [updated, ...list]);
}

export function removeSession(id: string): void {
  const list = getSessions();
  if (list.some((s) => s.id === id)) setSessions(list.filter((s) => s.id !== id));
}

// Bumped at sign-out, so a fetch the previous account started cannot land in
// the next account's cache.
let generation = 0;

export function forgetSessionLoads(): void {
  generation += 1;
}

/** Fetches every session in the retained window. On failure (offline) the
 *  list keeps what this account's cache restored from disk, which is the
 *  real history instead of an empty diary. */
export async function loadSessions(): Promise<StoredSession[]> {
  const started = generation;
  try {
    const list = (await api.listWorkoutSessions()) as StoredSession[];
    if (started === generation) setSessions(list);
  } catch {
    /* offline: the restored copy stands */
  }
  return getSessions();
}
