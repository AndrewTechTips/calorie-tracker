// Pulling the dashboard down to load it again (UPGRADE_PLAN.md Phase 3.8g;
// was js/ui.js's). Nothing is prevented: the browser scrolls as it would, and
// this only shows a spinner while the page is at its top.
//
// Touch events, not pointer events. The browser answers a downward drag by
// scrolling, even at the top with nowhere to go, and takes the pointer over
// (pointercancel) as it does; the touches keep coming.
import { isSwiping } from "./swipeState";

const COMMIT_PX = 70;
const MAX_PX = 90;
const DAMPING = 0.5;
const LOCK_PX = 10;

/** How far the spinner comes for a finger `dy` down. */
export const pulledBy = (dy: number): number => Math.min(Math.max(dy, 0) * DAMPING, MAX_PX);
export const pulledEnough = (dy: number): boolean => pulledBy(dy) >= COMMIT_PX * 0.9;

export function initPullToRefresh(view: HTMLElement, refresh: () => Promise<unknown>): void {
  const app = document.getElementById("app") as HTMLElement;
  const indicator = document.getElementById("pull-refresh-indicator") as HTMLElement;
  const spinner = indicator.querySelector(".pull-refresh-spinner") as HTMLElement;
  let start: { id: number; x: number; y: number } | null = null;
  let pulling = false; // it is a pull, not a tap or a swipe
  let dy = 0;
  let refreshing = false;

  function show(px: number, opacity: number, spinnerTransform: string) {
    indicator.style.transform = px ? `translateY(${px}px)` : "";
    spinner.style.opacity = String(opacity);
    spinner.style.transform = spinnerTransform;
  }
  function stop() {
    start = null;
    pulling = false;
    dy = 0;
    if (!refreshing) show(0, 0, "");
  }

  view.addEventListener(
    "touchstart",
    (e) => {
      const touch = e.touches[0];
      if (e.touches.length !== 1 || !touch) return stop(); // a pinch
      if (refreshing || app.scrollTop > 0) return;
      // A list inside that is scrolled goes back up first.
      for (let node = e.target as Element | null; node && node !== view; node = node.parentElement) if (node.scrollTop > 0) return;
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
    },
    { passive: true },
  );
  view.addEventListener(
    "touchmove",
    (e) => {
      const touch = [...e.touches].find((one) => one.identifier === start?.id);
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      dy = touch.clientY - start.y;
      if (!pulling) {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        if (dy <= Math.abs(dx)) return stop();
        pulling = true;
      }
      if (dy <= 0 || app.scrollTop > 0 || isSwiping()) return stop();
      const px = pulledBy(dy);
      const part = Math.min(px / COMMIT_PX, 1);
      show(px, part, `scale(${0.6 + 0.4 * part}) rotate(${px * 3}deg)`);
    },
    { passive: true },
  );
  view.addEventListener("touchend", async () => {
    const enough = pulling && pulledEnough(dy);
    stop();
    if (!enough || refreshing) return;
    refreshing = true;
    spinner.classList.add("spinning");
    show(COMMIT_PX, 1, "");
    try {
      await refresh();
    } catch {
      /* it says so itself */
    } finally {
      refreshing = false;
      spinner.classList.remove("spinning");
      stop();
    }
  });
  view.addEventListener("touchcancel", stop);
}
