// The on-device PDF archive as Settings sees it (UPGRADE_PLAN.md Phase
// 3.1c-3): the row's count badge, the sheet's list and its usage line. The
// files themselves stay in js/pdfArchiveStore.js (OPFS, IndexedDB fallback).
//
// The list is local state while the sheet is open, refreshed on each open.
// A delete removes the row at once and only reaches storage after the undo
// window, so during that window the count comes from the list, not from
// storage (which would still show the report).
import { useSyncExternalStore } from "react";
import { getArchiveUsageSummary, listArchivedReports } from "../../js/pdfArchiveStore.js";

export interface ArchiveEntry {
  id: string;
  filename: string;
  createdAt: string | number;
  days: number;
  sizeBytes?: number;
}

export interface ArchiveState {
  entries: ArchiveEntry[];
  /** False until the sheet's first read finishes. */
  listed: boolean;
  count: number;
  totalBytes: number;
  maxCount: number;
}

let state: ArchiveState = { entries: [], listed: false, count: 0, totalBytes: 0, maxCount: 20 };
const listeners = new Set<() => void>();

function set(patch: Partial<ArchiveState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function usageOf(entries: ArchiveEntry[]) {
  return { count: entries.length, totalBytes: entries.reduce((sum, e) => sum + (e.sizeBytes || 0), 0) };
}

/** Storage truth for the badge: on mount and after each export. */
export async function refreshArchiveUsage(): Promise<void> {
  const usage = await getArchiveUsageSummary();
  set({ count: usage.count, totalBytes: usage.totalBytes, maxCount: usage.maxCount });
}

/** The sheet's list, read fresh on each open. */
export async function loadArchive(): Promise<void> {
  // Until storage answers, the last list may be stale: never call it empty.
  set({ listed: false });
  const entries = (await listArchivedReports()) as ArchiveEntry[];
  set({ entries, listed: true, ...usageOf(entries) });
}

/** Replaces the list locally (a delete, or its undo) and the count with it. */
export function setArchiveEntries(entries: ArchiveEntry[]): void {
  set({ entries, ...usageOf(entries) });
}

export const getArchiveState = (): ArchiveState => state;

export function useArchive(): ArchiveState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getArchiveState,
    getArchiveState,
  );
}
