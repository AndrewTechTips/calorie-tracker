// Whether the screens are being dragged between tabs (tabSwipe.ts), for those
// who must not redraw one meanwhile. A drag lasts until the screens have
// settled, not until the finger lifts.
let active = false;
let waiting: (() => void)[] = [];
let finish: (() => void) | null = null;

export const isSwiping = (): boolean => active;

/** `settle` puts everything in place at once, for a switch that will not wait. */
export function beginSwipe(settle: () => void): void {
  active = true;
  finish = settle;
}
export function swipeEnded(): void {
  active = false;
  finish = null;
  const run = waiting;
  waiting = [];
  for (const fn of run) fn();
}
/** Ends a drag now, wherever it is. */
export function endSwipe(): void {
  finish?.();
}

/** Runs `fn` now, or once the drag is over: redrawing a screen as it slides
 *  flickers, and changes a height the drag has pinned. */
export function runOrDeferDuringSwipe(fn: () => void): void {
  if (active) waiting.push(fn);
  else fn();
}
