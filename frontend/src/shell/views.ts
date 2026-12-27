// Which screen is showing, and getting from one to another. No React: the
// screens are static <main class="view"> elements with an island in each, shown
// and hidden here; the bottom bar (BottomNav.tsx) reads getView().
//
// src/main.ts knows what each screen needs before it can be shown, and gives
// it through initViews.
import { showToast } from "../components/toast";
import { t } from "../i18n";
import type { View } from "../router/routes";
import { endSwipe } from "./swipeState";

interface Host {
  /** Loads what `view` needs. What it returns is waited for; a screen that
   *  needs nothing returns undefined and is shown at once. */
  load(view: View): Promise<unknown> | undefined;
  /** About to be shown, however it was reached. */
  opening(view: View): void;
  /** Now on screen. */
  shown(view: View): void;
}
let host: Host;

let current: View = "dashboard";
const listeners = new Set<() => void>();
export const getView = (): View => current;
export function subscribeView(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const el = (id: string) => document.getElementById(id) as HTMLElement;
export const viewEl = (view: View): HTMLElement => el(`view-${view}`);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------- a screen's entrance
// Its cards' flourish plays the first time it is shown and never again: the
// class that selects those animations is added then and taken off when they
// are over. Left on, they would replay each time the screen is un-hidden. A
// timer, because several animations run under it and none ends in a
// backgrounded tab.
const ENTRANCE_MS = 1000; // the longest (0.5 s) + the deepest stagger (0.2 s), and some
const entered = new Set<View>();
function playEntrance(view: View): void {
  if (entered.has(view)) return;
  entered.add(view);
  const node = viewEl(view);
  node.classList.add("view-entrance");
  setTimeout(() => node.classList.remove("view-entrance"), ENTRANCE_MS);
}

// ------------------------------------------------------------- the cross-fade
/** Runs `change` under a view transition where the browser has them. */
export function runWithViewTransition(change: () => void): ViewTransition | null {
  if (!document.startViewTransition || reducedMotion()) {
    change();
    return null;
  }
  const transition = document.startViewTransition(change);
  // Each of the three rejects when a newer transition takes over or the page
  // is hidden. The change itself is made either way.
  for (const done of [transition.ready, transition.updateCallbackDone, transition.finished]) done.catch(() => {});
  return transition;
}

/** How tall a screen will be, found without it being seen. */
function heightOf(node: HTMLElement): number {
  const wasHidden = node.hidden;
  if (wasHidden) {
    node.style.visibility = "hidden";
    node.hidden = false;
  }
  const { height } = node.getBoundingClientRect();
  if (wasHidden) {
    node.hidden = true;
    node.style.visibility = "";
  }
  return height;
}

// ------------------------------------------------------------------ switching
/** Goes up with each time a screen is asked for: only the last one counts. */
let asked = 0;

function apply(view: View, scroll: boolean): void {
  for (const node of document.querySelectorAll<HTMLElement>("main.view")) node.hidden = true;
  // Before it is un-hidden: the animations fill backwards, and armed on a
  // screen already displayed they would show it settled for a frame first.
  playEntrance(view);
  viewEl(view).hidden = false;
  current = view;
  if (scroll) el("app").scrollTop = 0;
  for (const fn of listeners) fn();
  host.shown(view);
}

export async function switchView(view: View): Promise<void> {
  // First: a swipe about to open its screen asks for that one.
  endSwipe();
  const mine = ++asked;
  try {
    const loading = host.load(view);
    if (loading) await loading;
  } catch {
    if (mine === asked) showToast(t("common.openFailed"), "error");
    return;
  }
  // Another was asked for while this one loaded.
  if (mine !== asked) return;
  host.opening(view);

  const outgoing = viewEl(current);
  const incoming = viewEl(view);
  if (current === view && !incoming.hidden) {
    // Already there: back to its top.
    apply(view, false);
    el("app").scrollTo({ top: 0, behavior: reducedMotion() ? "instant" : "smooth" });
    return;
  }
  // The transition captures the page. Two screens of different heights would
  // also be stretched into each other, so the page is as tall as the taller
  // one until it is over.
  const height = Math.max(heightOf(incoming), heightOf(outgoing));
  const before = document.body.style.minHeight;
  document.body.style.minHeight = `${height}px`;
  const release = () => {
    document.body.style.minHeight = before;
  };
  const transition = runWithViewTransition(() => apply(view, true));
  if (transition) transition.finished.then(release, release);
  else release();
}

/** A swipe brought `view` on screen itself. */
export function arriveBySwipe(view: View): void {
  asked += 1;
  host.opening(view);
  // It was seen all the way over: its cards would vanish and come in again.
  entered.add(view);
  apply(view, false);
}
/** A swipe began: a tap still waiting for its screen is forgotten. */
export function forgetPendingSwitch(): void {
  asked += 1;
}
/** Starts loading the screen a swipe is heading for, saying so if it fails. */
export function preload(view: View): void {
  Promise.resolve(host.load(view)).catch(() => showToast(t("common.openFailed"), "error"));
}

export function initViews(h: Host): void {
  host = h;
  // The dashboard's own entrance at launch, once: taken off when it ends so
  // that un-hiding it mid-swipe can never replay it.
  const dashboard = viewEl("dashboard");
  dashboard.addEventListener("animationend", (e) => {
    if (e.animationName === "view-in") dashboard.classList.remove("view-boot-in");
  });
}
