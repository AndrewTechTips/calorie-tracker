// The small endless motions — the + button's glow, a running fast's dot, Ollie
// and today on Progress — play for a while and then rest (UPGRADE_PLAN.md 6.7).
// One thing moving anywhere makes the phone draw the whole screen on every
// frame, and the glow sits in the blurred bottom bar: measured, it alone was
// three quarters of the drawing on a page nobody was touching. They wake when
// there is someone to see it: another screen, back from a sheet, back in the
// app.
//
// The water is not one of these: it moves for as long as it is on screen, and
// is only held under a sheet, in style.css.

/** By @keyframes name. Each begins and ends looking like the thing at rest, so
 *  stopping one between two rounds cannot be seen. */
const RESTS = new Set([
  "fab-breathe-glow",
  "fasting-dot-breathe",
  "pulse-ollie-bob",
  "momentum-today-pulse",
  "damage-control-breathe",
]);
export const LIVELY_MS = 8000;

let wokenAt = 0;
const onWake = new Set<() => void>();
/** Someone may be looking again: another screen, a sheet gone, the app back. */
export function subscribeWake(fn: () => void): void {
  onWake.add(fn);
}

export function wake(): void {
  wokenAt = performance.now();
  for (const el of document.querySelectorAll("[data-rest]")) el.removeAttribute("data-rest");
  for (const fn of onWake) fn();
}

function onRoundOver(e: AnimationEvent): void {
  if (!RESTS.has(e.animationName) || performance.now() - wokenAt < LIVELY_MS) return;
  (e.target as Element).setAttribute("data-rest", "");
}

export function initRest(subscribeView: (fn: () => void) => () => void): void {
  wokenAt = performance.now();
  document.addEventListener("animationiteration", onRoundOver);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) wake();
  });
  subscribeView(wake);
}
