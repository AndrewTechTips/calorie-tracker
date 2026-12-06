// The "Your week" recap sheet's state (UPGRADE_PLAN.md Phase 3.4f; was the
// module state of js/weeklyRecap.js): whether it is open, and the week it
// shows. GET /coach/weekly-recap is fetched on every open, as before.
import { useSyncExternalStore } from "react";
import { api } from "../../js/api.js";
import type { components } from "../api/schema";

export type Recap = components["schemas"]["WeeklyRecapResponse"];

export interface RecapState {
  open: boolean;
  status: "loading" | "ready" | "error";
  recap: Recap | null;
}

const initial: RecapState = { open: false, status: "loading", recap: null };
let snapshot = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<RecapState>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeRecap(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useRecap(): RecapState {
  return useSyncExternalStore(subscribeRecap, () => snapshot);
}

export function getRecap(): RecapState {
  return snapshot;
}

let fetchToken = 0;

/** (Re)loads the week. A newer load (another open, Try again) supersedes an
 *  older one still in flight. */
export async function loadRecap(): Promise<void> {
  const token = ++fetchToken;
  set({ status: "loading" });
  try {
    const recap = (await api.getWeeklyRecap()) as Recap;
    if (token === fetchToken) set({ status: "ready", recap });
  } catch {
    if (token === fetchToken) set({ status: "error" });
  }
}

/** Loading first, then open: the sheet never shows a week from before this
 *  open (another account's, after a sign-out) for even one frame. */
export function openRecap(): void {
  loadRecap();
  set({ open: true });
}

export function closeRecap(): void {
  if (snapshot.open) set({ open: false });
}

