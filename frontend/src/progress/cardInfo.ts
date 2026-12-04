// Which "About this card" explainer is open (UPGRADE_PLAN.md Phase 3.4b; was
// progress.js's openCardInfo). One shared sheet, filled per metric, so a new
// explainer is a content-only change: an entry in CARD_INFO_KEYS, its icon in
// CardInfoSheet.tsx and its copy under cardInfo.<key> in the progress chunk.
import { useSyncExternalStore } from "react";
import { vibrate } from "../../js/ui.js";

export const CARD_INFO_KEYS = [
  "streak",
  "calories",
  "macros",
  "history",
  "adaptive",
  "foods",
  "workout",
  "forecast",
  "weight",
  "measurements",
  "achievements",
] as const;
export type CardInfoKey = (typeof CARD_INFO_KEYS)[number];

export function isCardInfoKey(key: unknown): key is CardInfoKey {
  return typeof key === "string" && (CARD_INFO_KEYS as readonly string[]).includes(key);
}

interface CardInfoState {
  /** Kept while the sheet closes, so its copy does not blank mid-exit. */
  key: CardInfoKey | null;
  open: boolean;
}

let snapshot: CardInfoState = { key: null, open: false };
const listeners = new Set<() => void>();

function set(next: CardInfoState) {
  snapshot = next;
  for (const fn of listeners) fn();
}

export function getCardInfo(): CardInfoState {
  return snapshot;
}

export function useCardInfo(): CardInfoState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getCardInfo,
  );
}

/** An unknown key (a button whose data-info-key has no explainer) opens
 *  nothing, as before. */
export function openCardInfo(key: unknown): void {
  if (!isCardInfoKey(key)) return;
  set({ key, open: true });
  vibrate(8);
}

export function closeCardInfo(): void {
  if (snapshot.open) set({ ...snapshot, open: false });
}
