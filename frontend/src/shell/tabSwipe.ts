// Dragging from one tab to the next (UPGRADE_PLAN.md Phase 3.8g; was in
// js/app.js). Both screens follow the finger side by side; let go past a
// third of the way, or with a flick, and the next one is open.
//
// The screens' and the pill's inline styles are this file's alone while
// dragging, and gone after.
import type { View } from "../router/routes";
import { pill, pillOffset, tabButton } from "./navGeometry";
import { commits, follow, neighbour, settleMs, TAB_ORDER } from "./swipeMath";
import { beginSwipe, endSwipe, isSwiping, swipeEnded } from "./swipeState";
import { arriveBySwipe, forgetPendingSwitch, getView, preload, viewEl } from "./views";

const LOCK_PX = 10; // how far before a drag is taken for one or the other
const LOCK_RATIO = 1.5; // clearly more sideways than down
const GAP_PX = 16; // between the two screens
// What owns sideways drags itself: rows that scroll, the journal's cards.
const EXCLUDED =
  ".discover-recommended-strip, .discover-shelf-strip, .journal-card, .discover-filter-chips, .analytics-stat-row, .milestone-shelf, .past-weeks-list, .ready-now-strip, input[type=range]";

function ownsDrags(target: Element, view: Element): boolean {
  if (target.closest(EXCLUDED)) return true;
  // Between two cards too: a swipe meant for one often starts in the gap.
  if (target.closest("#log-list")?.querySelector(".journal-card")) return true;
  for (let node: Element | null = target; node && node !== view; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

interface Drag {
  out: HTMLElement;
  into: HTMLElement | null;
  next: View | null;
  direction: -1 | 1;
  width: number;
  /** From one screen to the other. */
  step: number;
  pillFrom: number;
  pillTo: number;
  /** Keeps #app as tall as it was: the screens leave the flow, and the
   *  browser would move a scroll position that no longer exists. */
  spacer: HTMLElement;
  offset: number;
}

const slide = (node: HTMLElement | null, x: number) => {
  if (node) node.style.transform = `translate3d(${x}px, 0, 0)`;
};

export function initTabSwipe(): void {
  const app = document.getElementById("app") as HTMLElement;
  /** The finger being followed, not yet known to be a swipe. */
  let finger: { id: number; view: View; x: number; y: number; at: number } | null = null;
  let drag: Drag | null = null;
  let frame = 0;
  let dx = 0;

  app.addEventListener("pointerdown", (e) => {
    const target = e.target as Element;
    if (!e.isPrimary || e.button !== 0) return; // the first finger only
    // A new first finger: whatever became of the last one, it is gone.
    if (finger) {
      letGo();
      endSwipe();
    }
    if (isSwiping()) return; // the last swipe still settles
    if (app.classList.contains("no-scroll")) return; // a sheet is open
    const view = getView();
    if (!TAB_ORDER.includes(view)) return;
    const screen = viewEl(view);
    if (!screen.contains(target) || ownsDrags(target, screen)) return;
    finger = { id: e.pointerId, view, x: e.clientX, y: e.clientY, at: performance.now() };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  });

  function letGo() {
    finger = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
  }

  function arm(from: View): Drag {
    const direction = dx < 0 ? -1 : 1;
    const next = neighbour(from, direction);
    const out = viewEl(from);
    const into = next ? viewEl(next) : null;
    // Everything measured first, then written: in one go either way, this is
    // the frame the gesture is judged by.
    const width = out.getBoundingClientRect().width || window.innerWidth;
    // offsetTop, not its place in the window: that one moves with the scroll.
    const top = out.offsetTop;
    const height = app.scrollHeight;
    const [fromBtn, toBtn] = [tabButton(from), next ? tabButton(next) : null];
    const pillFrom = fromBtn ? pillOffset(fromBtn) : 0;
    const pillTo = toBtn ? pillOffset(toBtn) : pillFrom;
    const step = width + GAP_PX;

    for (const node of [out, into]) {
      if (!node) continue;
      node.classList.add("view-dragging");
      node.style.transition = "none";
      node.style.width = `${width}px`;
      node.style.top = `${top}px`;
    }
    if (into) {
      into.hidden = false;
      slide(into, -direction * step);
    }
    const mark = pill();
    if (mark) mark.style.transition = "none";
    const spacer = document.createElement("div");
    spacer.setAttribute("aria-hidden", "true");
    spacer.style.cssText = `position:absolute; top:0; left:0; width:1px; visibility:hidden; pointer-events:none; height:${height}px;`;
    app.append(spacer);
    return { out, into, next, direction, width, step, pillFrom, pillTo, spacer, offset: 0 };
  }

  /** Once a frame at most: fingers report more often than screens draw. */
  function draw() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!drag) return;
    drag.offset = follow(dx, drag.direction, drag.into !== null);
    slide(drag.out, drag.offset);
    if (!drag.into) return;
    slide(drag.into, drag.offset - drag.direction * drag.step);
    const way = Math.min(Math.abs(drag.offset) / drag.width, 1);
    const mark = pill();
    if (mark) mark.style.transform = `translateX(${drag.pillFrom + (drag.pillTo - drag.pillFrom) * way}px)`;
  }

  function move(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.id) return;
    dx = e.clientX - finger.x;
    if (!drag) {
      const dy = e.clientY - finger.y;
      if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
      if (Math.abs(dx) <= Math.abs(dy) * LOCK_RATIO) {
        letGo(); // a scroll: the browser's
        return;
      }
      forgetPendingSwitch();
      drag = arm(finger.view);
      const mine = drag;
      beginSwipe(() => {
        letGo();
        finish(mine, false);
      });
      // Its whole way over is time to load in.
      if (drag.next) preload(drag.next);
    }
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function up(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.id) return;
    const ms = performance.now() - finger.at;
    letGo();
    if (!drag) return;
    swallowClick();
    const bounded = drag.direction === -1 ? Math.min(dx, 0) : Math.max(dx, 0);
    settle(drag, drag.into !== null && commits(bounded, ms, drag.width));
  }

  function cancel(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.id) return;
    letGo();
    if (drag) settle(drag, false);
  }

  /** A mouse let go over what it pressed would also click it. */
  function swallowClick() {
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, true), 0);
  }

  function settle(d: Drag, open: boolean) {
    // A quick flick can be over before its one frame was drawn, and the slide
    // has to start from where the finger left it.
    draw();
    void d.out.offsetHeight;
    const target = open ? d.direction * d.step : 0;
    const ms = settleMs(Math.abs(target - d.offset), d.width);
    const ease = `transform ${ms}ms var(--ease)`;
    d.out.style.transition = ease;
    slide(d.out, target);
    if (d.into) {
      d.into.style.transition = ease;
      slide(d.into, target - d.direction * d.step);
      const mark = pill();
      if (mark) {
        mark.style.transition = ease;
        mark.style.transform = `translateX(${open ? d.pillTo : d.pillFrom}px)`;
      }
    }
    const done = (e: TransitionEvent) => {
      // Not one of something inside it.
      if (e.target === d.out && e.propertyName === "transform") end();
    };
    const end = () => {
      d.out.removeEventListener("transitionend", done);
      clearTimeout(timer);
      finish(d, open);
    };
    d.out.addEventListener("transitionend", done);
    const timer = setTimeout(end, ms + 150); // should it never come
  }

  function finish(d: Drag, open: boolean) {
    if (drag !== d) return;
    drag = null;
    cancelAnimationFrame(frame);
    frame = 0;
    for (const node of [d.out, d.into]) {
      if (!node) continue;
      node.classList.remove("view-dragging");
      node.removeAttribute("style");
    }
    d.spacer.remove();
    const mark = pill();
    if (mark) mark.style.transition = "none"; // it is where it goes
    if (open && d.next) arriveBySwipe(d.next);
    else {
      if (d.into) d.into.hidden = true;
      if (mark) mark.style.transform = `translateX(${d.pillFrom}px)`;
    }
    if (mark) {
      void mark.offsetWidth;
      mark.style.transition = "";
    }
    // Last: what waited redraws the screens.
    swipeEnded();
  }
}
