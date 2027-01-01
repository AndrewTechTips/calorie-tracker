// The Settings sheet's own state: whether it
// is open, how many times it has been opened (sections reset what they reset
// on every visit off this count), and which accordion sections are expanded.
//
// An external store rather than component state, because the opener is the
// gear button (src/main.ts). Opening collapses every section in the same
// update that opens the sheet, so the sheet is already collapsed on its
// first frame rather than collapsing on top of its own entrance.
import { useSyncExternalStore } from "react";
import { refreshAiUsage } from "./aiUsageStore";

export interface SettingsSessionState {
  open: boolean;
  opens: number;
  expanded: readonly string[];
  /** AI Limits fetches on its first expand per visit, not on every one. */
  aiUsageLoaded: boolean;
}

let state: SettingsSessionState = { open: false, opens: 0, expanded: [], aiUsageLoaded: false };
const listeners = new Set<() => void>();

function set(patch: Partial<SettingsSessionState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** With every section folded, or all but `section`. */
export function openSettings(section?: string): void {
  const limits = section === "ai-limits";
  set({ open: true, opens: state.opens + 1, expanded: section ? [section] : [], aiUsageLoaded: limits });
  if (limits) void refreshAiUsage();
}

export function closeSettings(): void {
  if (state.open) set({ open: false });
}

export function toggleSection(id: string): void {
  const expanding = !state.expanded.includes(id);
  const expanded = expanding ? [...state.expanded, id] : state.expanded.filter((x) => x !== id);
  if (expanding && id === "ai-limits" && !state.aiUsageLoaded) {
    set({ expanded, aiUsageLoaded: true });
    void refreshAiUsage();
    return;
  }
  set({ expanded });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => state;

export function useSettingsSession(): SettingsSessionState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Bumped on every open: a section resets its per-visit state off this. */
export function useSettingsOpens(): number {
  return useSettingsSession().opens;
}
