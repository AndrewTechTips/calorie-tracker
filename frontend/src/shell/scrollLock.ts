// The page behind an open surface holds still (UPGRADE_PLAN.md Phase 3.9c).
//
// #app is the app's own scroll container; `.no-scroll` on it freezes it at
// whatever scrollTop it had (no offset to save and restore, unlike locking
// the document). Several surfaces hold it at once — the sheets, the workout
// logger, the Workout Diary, the full-screen photo — so each one holds it
// under its own name and the page moves again only when the last lets go.
// It used to be one switch: closing a sheet opened over the logger turned it
// off, and the page scrolled underneath the logger that was still open.

import { wake } from "./rest";

export type ScrollHolder = "sheets" | "logger" | "diary" | "photo";

const holders = new Set<ScrollHolder>();

function apply(): void {
  const app = document.getElementById("app");
  const wasHeld = app?.classList.contains("no-scroll");
  app?.classList.toggle("no-scroll", holders.size > 0);
  if (wasHeld && holders.size === 0) wake(); // the page is in front again
}

export function lockAppScroll(holder: ScrollHolder): void {
  holders.add(holder);
  apply();
}

export function unlockAppScroll(holder: ScrollHolder): void {
  holders.delete(holder);
  apply();
}

/** Sign-out: whatever held the page is gone with the account. */
export function releaseAppScroll(): void {
  holders.clear();
  apply();
}

export function isAppScrollLocked(): boolean {
  return holders.size > 0;
}
