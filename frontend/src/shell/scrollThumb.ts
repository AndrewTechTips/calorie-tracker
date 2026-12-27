// The scroll bar: a small capsule at the edge that says where you are.
//
// The browser's own is hidden (style.css says why: an installed app on some
// phones drew a second, grey one). This one follows whichever tall thing is
// being scrolled — the page, a sheet, a full screen — comes with the finger
// and leaves shortly after it.
//
// It is moved in the scroll event itself, one transform a frame, so it never
// trails behind the finger and costs nothing when nobody scrolls. Stretching
// it with the speed was tried once and trembled on a hard fling; the only
// thing it does of its own accord is give a little when it runs into an end.
//
// With a mouse it can be held and dragged. Not with a finger: a phone's "back"
// gesture begins at that same edge.
import { isAppScrollLocked } from "./scrollLock";

/** What it is shown for. Short lists inside a page do without. */
const SCROLLERS = "#app, .sheet, .fullscreen-view-body, .ws-body, .cook-stage, .auth-screen, .ollie-help-modal";
const LINGER_MS = 900;
/** A page this little longer than the screen needs no bar. */
const WORTH_IT_PX = 24;
const SHORTEST = 44;
/** The pages here are short: at its full share of the edge the capsule would
 *  be half the screen tall. It is this much of that share. */
const SHARE = 0.3;
/** A scroll this long after a finger, wheel or key moved is still theirs. */
const THEIRS_MS = 250;
/** With a mouse, how near the edge brings it out. */
const NEAR_PX = 28;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** How long the capsule is and how far down, along `track` px of the edge;
 *  null when there is nothing worth showing. */
export function capsule(view: number, content: number, scrolled: number, track: number) {
  const max = content - view;
  if (max < WORTH_IT_PX || track < SHORTEST * 2) return null;
  const length = Math.round(Math.max(SHORTEST, track * SHARE * (view / content)));
  // A phone may report a place past either end while it bounces.
  const at = Math.min(1, Math.max(0, scrolled / max));
  return { length, offset: at * (track - length), at };
}

let bar: HTMLElement;
let body: HTMLElement;
let scroller: HTMLElement | null = null;
let top = 0; // from where the bar itself lies, under the phone's own bar
let track = 0;
let length = 0;
let lastAt = 0;
let lastScrolled = 0;
let movedAt = Number.NEGATIVE_INFINITY;
let leaving: ReturnType<typeof setTimeout> | undefined;
let near = false;
let held: { y: number; scrolled: number } | null = null;

const page = () => document.getElementById("app") as HTMLElement;
const stillPlease = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function hide(): void {
  clearTimeout(leaving);
  bar.classList.remove("is-on");
}

function stay(): void {
  clearTimeout(leaving);
  if (!near && !held) leaving = setTimeout(hide, LINGER_MS);
}

/** Where its edge begins and ends. Read each time it comes out, not every
 *  frame; and not only once, for a sheet is still on its way up when it opens. */
function measure(): void {
  if (!scroller) return;
  const app = scroller.id === "app";
  const box = scroller.getBoundingClientRect();
  // Clear of round corners, of the bottom bar and of the phone's own bar
  // (`.scroll-thumb`'s `top` in style.css).
  const corner = Math.max(10, Number.parseFloat(getComputedStyle(scroller).borderTopRightRadius) || 0);
  const start = bar.offsetTop;
  top = Math.max(box.top - start, 0) + corner;
  const nav = app ? document.querySelector(".bottom-nav")?.getBoundingClientRect() : null;
  const bottom = nav?.height ? nav.top - 10 : box.bottom - corner;
  track = bottom - start - top;
  // The page is narrower than a wide window; its bar is where one looks for it.
  bar.style.right = `${app ? 0 : Math.max(0, window.innerWidth - box.right)}px`;
}

let watcher: ResizeObserver | undefined;

function follow(el: HTMLElement): void {
  if (el === scroller) return;
  watcher?.disconnect();
  scroller = el;
  length = 0;
  lastScrolled = el.scrollTop;
  watcher?.observe(el);
}

function place(): boolean {
  if (!scroller) return false;
  const c = capsule(scroller.clientHeight, scroller.scrollHeight, scroller.scrollTop, track);
  if (!c) {
    hide();
    return false;
  }
  if (Math.abs(c.length - length) > 1) {
    length = c.length;
    bar.style.height = `${length}px`;
  }
  bar.style.transform = `translateY(${(top + c.offset).toFixed(1)}px)`;
  const speed = Math.abs(scroller.scrollTop - lastScrolled);
  if ((c.at === 0 || c.at === 1) && lastAt !== c.at && speed > 3 && !held) give(c.at);
  lastAt = c.at;
  lastScrolled = scroller.scrollTop;
  return true;
}

/** It ran into an end. */
function give(end: 0 | 1): void {
  if (stillPlease()) return;
  body.style.transformOrigin = end ? "50% 100%" : "50% 0%";
  body.animate([{ transform: "none" }, { transform: "scale(1.3, 0.78)", offset: 0.35 }, { transform: "none" }], {
    duration: 380,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
}

function show(): void {
  if (!bar.classList.contains("is-on")) measure();
  if (!place()) return;
  bar.classList.add("is-on");
  stay();
}

function onScroll(e: Event): void {
  const el = e.target;
  if (!(el instanceof HTMLElement) || !el.matches(SCROLLERS)) return;
  // The app puts the page back at the top by itself: another screen, a food
  // logged above. That is not somebody scrolling.
  const theirs = held || performance.now() - movedAt < THEIRS_MS || (el === scroller && bar.classList.contains("is-on"));
  if (!theirs) return;
  movedAt = Number.NEGATIVE_INFINITY;
  if (el !== scroller) hide(); // on to another one: measured anew
  follow(el);
  show();
}

// ------------------------------------------------------------------ the mouse

/** What the wheel would move here. Beside the page, in a wide window: the page. */
function under(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target.closest<HTMLElement>(SCROLLERS) : null;
  if (el && el !== page()) return el;
  return isAppScrollLocked() ? null : page();
}

function onMouse(e: PointerEvent): void {
  if (e.pointerType !== "mouse" || held) return;
  const over = bar.contains(e.target as Node);
  const el = over ? scroller : under(e.target);
  const edge = !el || el === page() ? window.innerWidth : el.getBoundingClientRect().right;
  const was = near;
  near = over || (!!el && e.clientX <= edge && e.clientX > edge - NEAR_PX);
  if (near && el && (!was || el !== scroller)) {
    if (el !== scroller) hide();
    follow(el);
    show();
  } else if (was && !near) stay();
}

function onHold(e: PointerEvent): void {
  if (e.button !== 0 || !scroller) return;
  e.preventDefault(); // no text selected on the way, no focus lost
  bar.setPointerCapture(e.pointerId);
  held = { y: e.clientY, scrolled: scroller.scrollTop };
  bar.classList.add("is-held");
  clearTimeout(leaving);
}

function onDrag(e: PointerEvent): void {
  if (!held || !scroller || track <= length) return;
  const max = scroller.scrollHeight - scroller.clientHeight;
  scroller.scrollTop = held.scrolled + ((e.clientY - held.y) * max) / (track - length);
}

function onLetGo(): void {
  held = null;
  bar.classList.remove("is-held");
  stay();
}

export function initScrollThumb(subscribeView: (fn: () => void) => () => void): void {
  bar = document.createElement("div");
  bar.className = "scroll-thumb";
  bar.setAttribute("aria-hidden", "true");
  body = document.createElement("div");
  body.className = "scroll-thumb-body";
  bar.appendChild(body);
  document.body.appendChild(bar);

  watcher = new ResizeObserver(() => {
    if (!scroller?.clientHeight) hide(); // closed with the bar still out
    else {
      measure();
      if (bar.classList.contains("is-on")) place();
    }
  });

  const quietly = { capture: true, passive: true };
  const theyMove = () => {
    movedAt = performance.now();
  };
  document.addEventListener("scroll", onScroll, quietly);
  document.addEventListener("touchmove", theyMove, quietly);
  document.addEventListener("wheel", theyMove, quietly);
  document.addEventListener("keydown", (e) => SCROLL_KEYS.has(e.key) && theyMove(), quietly);
  // A tap may open or close something over the page: do not hang on above it.
  document.addEventListener("click", (e) => !bar.contains(e.target as Node) && hide(), quietly);
  window.addEventListener("resize", measure, { passive: true });
  subscribeView(() => {
    movedAt = Number.NEGATIVE_INFINITY;
    hide();
  });

  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  document.addEventListener("pointermove", onMouse, quietly);
  document.documentElement.addEventListener("pointerleave", () => {
    near = false;
    stay();
  });
  bar.addEventListener("pointerdown", onHold);
  bar.addEventListener("pointermove", onDrag);
  bar.addEventListener("pointerup", onLetGo);
  bar.addEventListener("pointercancel", onLetGo);
  // The page is narrower than a wide window, and beside it the wheel did nothing.
  document.addEventListener(
    "wheel",
    (e) => {
      const beside = e.target === document.body || e.target === document.documentElement || bar.contains(e.target as Node);
      if (!beside || e.ctrlKey) return;
      const el = bar.contains(e.target as Node) ? scroller : under(null);
      el?.scrollBy(0, e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 32 : e.deltaY);
    },
    { passive: true },
  );
}
