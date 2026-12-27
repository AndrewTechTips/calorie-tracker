// The milestones as the shelf and its detail sheet read them.
// index.ts publishes the stats from renderFromCache(); the
// store works out what changed since the last shelf. Account data:
// resetMilestones() at sign-out.
import { useSyncExternalStore } from "react";
import { evaluateMilestones, type MilestoneStats, shelfSignature } from "./milestonesMath";

export interface MilestonesState {
  stats: MilestoneStats | null;
  consistency: number | null;
  /** The first shelf since sign-in plays the entrance stagger, the first time
   *  it is on screen (shelfEntered). */
  entering: boolean;
  /** Earned on this shelf and not on the one before it. */
  justEarned: readonly string[];
  /** Bumped with each shelf that has something just earned, so the unlock
   *  moment (toast, confetti, haptic) fires once per unlock. */
  celebration: number;
  /** The badge whose sheet is open, kept while it closes. */
  detailKey: string | null;
  detailOpen: boolean;
}

const initial: MilestonesState = {
  stats: null,
  consistency: null,
  entering: false,
  justEarned: [],
  celebration: 0,
  detailKey: null,
  detailOpen: false,
};
let snapshot: MilestonesState = initial;
let lastSignature: string | null = null;
let previousEarned: Set<string> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<MilestonesState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getMilestones(): MilestonesState {
  return snapshot;
}

export function useMilestones(): MilestonesState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getMilestones,
  );
}

function sameStats(a: MilestoneStats | null, b: MilestoneStats): boolean {
  if (!a) return false;
  return (Object.keys(b) as (keyof MilestoneStats)[]).every((k) => a[k] === b[k]);
}

/** Called on every paint of the tab (cache, refetch, a live log, a language
 *  switch). The numbers are always the latest, for the detail sheet; the
 *  shelf only counts as new when what it draws changes. */
export function setMilestoneStats(stats: MilestoneStats, consistency: number): void {
  const states = evaluateMilestones(stats);
  const signature = shelfSignature(states);
  const patch: Partial<MilestonesState> = {};
  if (!sameStats(snapshot.stats, stats)) patch.stats = { ...stats };
  if (snapshot.consistency !== consistency) patch.consistency = consistency;
  if (signature !== lastSignature) {
    const earned = new Set(states.filter((s) => s.earned).map((s) => s.def.key));
    const first = previousEarned === null;
    const before = previousEarned;
    const justEarned = before ? states.filter((s) => s.earned && !before.has(s.def.key)).map((s) => s.def.key) : [];
    patch.entering = first;
    patch.justEarned = justEarned;
    if (justEarned.length) patch.celebration = snapshot.celebration + 1;
    previousEarned = earned;
    lastSignature = signature;
  }
  if (Object.keys(patch).length) set(patch);
}

/** The entrance has been seen. Left on, it would play again each time the tab
 *  is un-hidden. */
export function shelfEntered(): void {
  if (snapshot.entering) set({ entering: false });
}

export function openMilestone(key: string): void {
  if (!snapshot.stats) return;
  set({ detailKey: key, detailOpen: true });
}

export function closeMilestone(): void {
  if (snapshot.detailOpen) set({ detailOpen: false });
}

/** Sign-out. The next account's first shelf "newly earns" nothing: it is
 *  seeded silently and plays the entrance, as a first visit does. The
 *  celebration counter keeps counting so a stale one never re-fires. */
export function resetMilestones(): void {
  lastSignature = null;
  previousEarned = null;
  set({ ...initial, celebration: snapshot.celebration });
}
