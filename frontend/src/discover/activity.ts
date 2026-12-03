// Discover's activity and weekly challenge, as React reads them
// (UPGRADE_PLAN.md Phase 3.3d; was renderActivity/renderChallenge's caches
// in js/discover.js). Both are best-effort ornaments: a failure never toasts
// and never empties what is already shown, and the next visit asks again.
//
//   activity   GET /discover/activity: "X of N cooked" and the rotation, a
//              read-time rollup of daily_logs.discover_recipe_id over the
//              retained window. Not localized.
//   challenge  GET /discover/challenge: this ISO week's challenge, scored
//              live from daily_logs. Its title and description come back in
//              the request's language, so it is kept with the language it
//              was asked in, and a different language asks again. The heal
//              it pays out is applied server-side by the pet sweep; this is a
//              read-only view.
//
// One request per kind at a time; a refresh (after a recipe log) always asks
// anew, and only the newest answer is kept.
import { useSyncExternalStore } from "react";
import { api } from "../../js/api.js";
import { getLanguage } from "../../js/i18n.js";
import type { components } from "../api/schema";

export type Activity = components["schemas"]["DiscoverActivityResponse"];
export type Challenge = components["schemas"]["DiscoverChallengeResponse"];

export interface ActivityState {
  activity: Activity | null;
  challenge: Challenge | null;
  /** The language `challenge` was asked for in. */
  challengeLanguage: string | null;
}

let snapshot: ActivityState = { activity: null, challenge: null, challengeLanguage: null };
const listeners = new Set<() => void>();

function set(next: Partial<ActivityState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getActivityState(): ActivityState {
  return snapshot;
}

export function useActivity(): ActivityState {
  return useSyncExternalStore(subscribe, getActivityState);
}

let activityRequest: Promise<void> | null = null;
let activityGeneration = 0;

/** Asks for the activity unless it is already here (or on its way);
 *  `force` asks again regardless. Never rejects. */
export function loadActivity({ force = false } = {}): Promise<void> {
  if (!force && (snapshot.activity || activityRequest)) return activityRequest ?? Promise.resolve();
  const generation = ++activityGeneration;
  const request = (api.getDiscoverActivity() as Promise<Activity>).then(
    (activity) => {
      if (generation === activityGeneration) set({ activity });
    },
    () => {},
  );
  activityRequest = request.finally(() => {
    if (generation === activityGeneration) activityRequest = null;
  });
  return activityRequest;
}

let challengeRequest: { language: string; promise: Promise<void> } | null = null;
let challengeGeneration = 0;

/** Asks for this week's challenge unless it is already here in the current
 *  language (or on its way in it); `force` asks again regardless. Never
 *  rejects. */
export function loadChallenge({ force = false } = {}): Promise<void> {
  const language = getLanguage();
  if (!force) {
    if (snapshot.challenge && snapshot.challengeLanguage === language) return Promise.resolve();
    if (challengeRequest?.language === language) return challengeRequest.promise;
  }
  const generation = ++challengeGeneration;
  const promise = (api.getDiscoverChallenge() as Promise<Challenge>)
    .then(
      (challenge) => {
        if (generation === challengeGeneration) set({ challenge, challengeLanguage: language });
      },
      () => {},
    )
    .finally(() => {
      if (generation === challengeGeneration) challengeRequest = null;
    });
  challengeRequest = { language, promise };
  return promise;
}

/** After a recipe log: the cook may have moved the counter, the rotation
 *  and the challenge (the server recomputes both live). */
export function refreshActivity(): Promise<void> {
  return Promise.all([loadActivity({ force: true }), loadChallenge({ force: true })]).then(() => {});
}

/** At sign-out: what was shown belongs to the account that left, and an
 *  answer still on its way for it is dropped. */
export function resetActivity(): void {
  snapshot = { activity: null, challenge: null, challengeLanguage: null };
  activityRequest = null;
  challengeRequest = null;
  activityGeneration++;
  challengeGeneration++;
  for (const fn of listeners) fn();
}
