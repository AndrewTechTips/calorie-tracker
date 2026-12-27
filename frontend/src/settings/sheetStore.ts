// Which of the account sheets is open. A tiny
// external store rather than React state, because what opens them (Settings
// rows, the sign-up consent links) lives in other islands.
import { useSyncExternalStore } from "react";

export type LegalDocId = "privacy" | "terms" | "disclaimers";
export const LEGAL_DOCS: readonly LegalDocId[] = ["privacy", "terms", "disclaimers"];

export interface AccountSheetsState {
  /** The legal document on screen, or null. Kept while it closes. */
  legal: LegalDocId | null;
  legalOpen: boolean;
  /** Bumped on every open, so the sheet starts at the top each time. */
  legalOpens: number;
  reset: boolean;
  remove: boolean;
  feedback: boolean;
}

let state: AccountSheetsState = { legal: null, legalOpen: false, legalOpens: 0, reset: false, remove: false, feedback: false };
const listeners = new Set<() => void>();

function set(patch: Partial<AccountSheetsState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function openLegal(doc: string): void {
  if (!(LEGAL_DOCS as readonly string[]).includes(doc)) return;
  set({ legal: doc as LegalDocId, legalOpen: true, legalOpens: state.legalOpens + 1 });
}
export const closeLegal = () => set({ legalOpen: false });
export const openResetProgress = () => set({ reset: true });
export const closeResetProgress = () => set({ reset: false });
export const openDeleteAccount = () => set({ remove: true });
export const closeDeleteAccount = () => set({ remove: false });
export const openFeedback = () => set({ feedback: true });
export const closeFeedback = () => set({ feedback: false });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => state;

export function useAccountSheets(): AccountSheetsState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The typed word matches the confirm word: case, spacing and diacritics
 *  ignored, so "sterge" confirms "ȘTERGE" on a keyboard without them. */
export function confirmWordMatches(typed: string, word: string): boolean {
  const fold = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .trim()
      .toUpperCase();
  const expected = fold(word);
  return expected.length > 0 && fold(typed) === expected;
}
