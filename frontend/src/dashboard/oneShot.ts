// Plays a one-shot CSS animation class on an element, restarting it if it is
// already on, and takes the class off again once everything it animated is
// done. Left on, the class keeps its animation armed: any later style change
// that re-evaluates it can replay the effect out of nowhere.

/** Where the browser cannot report its animations: longer than any of them. */
const FALLBACK_MS = 1500;
// The newest play on each element, so an older one cannot end it early.
const plays = new WeakMap<Element, number>();

export function playOneShot(target: Element, className: string): void {
  const play = (plays.get(target) ?? 0) + 1;
  plays.set(target, play);
  const end = () => {
    if (plays.get(target) === play) target.classList.remove(className);
  };
  target.classList.remove(className);
  void (target as HTMLElement).offsetWidth;
  target.classList.add(className);
  if (typeof target.getAnimations !== "function") {
    setTimeout(end, FALLBACK_MS);
    return;
  }
  // Animations exist only once the browser has drawn a frame with the class.
  requestAnimationFrame(() => {
    // Not the endless ones (the bubbles rising in the glass): waiting for
    // those is what used to leave the class on for good.
    const finite = target
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY);
    void Promise.all(finite.map((a) => a.finished.catch(() => {}))).then(end);
  });
}
