// Which Progress detail sheet is open (UPGRADE_PLAN.md Phase 3.4f). A bento
// tile opens it on its domain (index.ts's openProgressDetail); DetailSheet.tsx
// renders it.
import { useSyncExternalStore } from "react";
import type { BentoTile } from "./bentoHooks";

export interface DetailState {
  open: boolean;
  /** The section shown. Kept after a close, so the sheet does not empty
   *  itself while it slides away. */
  key: BentoTile | null;
}

const initial: DetailState = { open: false, key: null };
let snapshot = initial;
const listeners = new Set<() => void>();
function set(next: DetailState) {
  snapshot = next;
  for (const fn of listeners) fn();
}

export function useDetail(): DetailState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}

export function getDetail(): DetailState {
  return snapshot;
}

export function openDetail(key: BentoTile): void {
  set({ open: true, key });
}

export function closeDetail(): void {
  if (snapshot.open) set({ ...snapshot, open: false });
}

/** Sign-out. */
export function resetDetail(): void {
  set(initial);
}

// index.ts measures the open section's charts once the sheet is laid out,
// and refreshes the analytics block it holds.
let openedHook: ((key: BentoTile) => void) | null = null;
export function setDetailOpenedHook(fn: (key: BentoTile) => void): void {
  openedHook = fn;
}
export function detailOpened(key: BentoTile): void {
  openedHook?.(key);
}
