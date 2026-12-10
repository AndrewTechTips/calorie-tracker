// The decisions of a swipe between tabs (tabSwipe.ts), as plain numbers.
import type { View } from "../router/routes";

/** Left to right, as in the bar. The Pantry is not in it: no tab, no
 *  neighbours. */
export const TAB_ORDER: readonly View[] = ["dashboard", "progress", "discover", "train"];

const COMMIT_FRACTION = 0.3;
const COMMIT_MAX_PX = 130; // on a wide screen
const FLICK_PX_PER_MS = 0.45;
const FLICK_MIN_PX = 28; // a mere twitch is fast too
const EDGE_RESIST = 0.35; // past the first or the last tab
// The end is as long as the way that is left: a flick that is nearly there
// does not linger, a whole width does not jump.
const SETTLE_MAX_MS = 280;
const SETTLE_MIN_MS = 140;

/** The neighbour a drag heads for: to the next tab leftwards (-1), to the
 *  previous one rightwards (1). */
export function neighbour(view: View, direction: -1 | 1): View | null {
  return TAB_ORDER[TAB_ORDER.indexOf(view) - direction] ?? null;
}

/** Whether letting go here opens the next tab. */
export function commits(dx: number, ms: number, width: number): boolean {
  const far = Math.abs(dx);
  return far > Math.min(width * COMMIT_FRACTION, COMMIT_MAX_PX) || (far > FLICK_MIN_PX && far / Math.max(ms, 1) > FLICK_PX_PER_MS);
}

/** The finger's way, no further than where it can lead: not past where it
 *  started, and only a little where there is no tab. */
export function follow(dx: number, direction: -1 | 1, hasNext: boolean): number {
  const bounded = direction === -1 ? Math.min(dx, 0) : Math.max(dx, 0);
  return hasNext ? bounded : bounded * EDGE_RESIST;
}

export function settleMs(left: number, width: number): number {
  return Math.max(SETTLE_MIN_MS, Math.min(SETTLE_MAX_MS, SETTLE_MAX_MS * (left / width)));
}
