// What the cardio sheet is doing (UPGRADE_PLAN.md Phase 3.2c): closed, logging
// a new effort, or correcting one stored row. `opens` changes on every open, so
// the form starts from `initial` each time rather than from the last draft.
import { useSyncExternalStore } from "react";
import { blankSegment, type FormSegment, segmentFromStored, type StoredCardio } from "./cardioModel";

interface CardioSheetState {
  open: boolean;
  opens: number;
  initial: FormSegment[];
  /** The row being corrected, or null for a new entry. */
  editingId: string | null;
}

let snapshot: CardioSheetState = { open: false, opens: 0, initial: [blankSegment()], editingId: null };
const listeners = new Set<() => void>();

function set(next: Partial<CardioSheetState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function openNewCardio(): void {
  set({ open: true, opens: snapshot.opens + 1, initial: [blankSegment("treadmill")], editingId: null });
}

export function openCardioEditor(entry: StoredCardio): void {
  if (!entry?.id) return;
  set({ open: true, opens: snapshot.opens + 1, initial: [segmentFromStored(entry)], editingId: entry.id });
}

export function closeCardioSheet(): void {
  set({ open: false });
}

export function useCardioSheet(): CardioSheetState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}
