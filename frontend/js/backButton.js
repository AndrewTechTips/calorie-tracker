// System back button / back gesture support (Phase 0.2, 2026-11-15).
//
// Before this module nothing in the app touched the History API, so the
// Android back gesture in the installed PWA left the app outright, whatever
// was on screen — an open sheet, a workout in progress, a half-typed entry.
// Users read that as "the app closed on me", and it is a hard requirement
// for the Play Store build, where back is the primary way to dismiss things.
//
// Behaviour, matching the platform convention for a bottom-nav app:
//   back with something open  -> closes the top-most sheet / fullscreen view
//   back on a non-home view   -> returns to the dashboard
//   back on the dashboard     -> leaves the app (the browser's own default)
//
// HOW — one history entry per layer, pushed when the layer OPENS.
// "Layers" are every open surface plus one for being off the dashboard. The
// number of history entries this module has pushed above the page's own
// (the DEPTH, stored in each entry's state so it survives async navigation
// and reloads) is kept equal to the number of layers.
//
// The rule that shapes everything: NEVER push from a back press. Chrome's
// history-manipulation intervention marks the page's entries as skippable
// when an entry is added without a user gesture, and back does not grant one
// — so re-adding an entry after a back press made the NEXT back skip the
// whole app and close it (measured in real Chrome 2026-11-15: a first design
// with a single re-armed guard entry closed the diary on the first back and
// left the app on the second). Entries are therefore pushed only while
// reacting to a layer opening, which happens inside the tap that opened it,
// and a back press only ever consumes an entry it does not replace.
//
// WHY A MUTATION OBSERVER rather than hooks in openSheet()/closeSheet().
// Surfaces are shown and hidden from many places that never go through
// those two functions: the fullscreen workout views, the photo lightbox,
// drag-to-dismiss, closeAllSheets(), Ollie's help modal, the views
// themselves. The `hidden` attribute is the one thing every one of them
// flips, so observing it covers a new sheet the day it is added. Observer
// callbacks run as a microtask of the same task as the tap, so a push made
// there still has the tap's user activation.
//
// Closing goes through each surface's OWN close control (a real click on its
// [data-close] / close button), never a bare `hidden = true`: several
// surfaces have teardown attached to that control — cook mode releases a
// screen wake lock and stops a timer, the scan sheet stops the camera, the
// manual sheet clears its draft — and back must not skip it.
//
// THE ADDRESS BAR (Phase 2.3). The view on screen is mirrored into the URL
// hash (src/router/routes.ts) by REPLACING the current entry after every
// reconcile, never by pushing one, so this module stays the only thing that
// adds history entries. Each entry therefore carries the URL of the screen
// it stands for, and a reload lands back on it.
//
// NO PUSH BEFORE THE FIRST GESTURE. A reload or a notification can now put
// the app on a non-home view, or a sheet can open by itself at boot, with no
// tap behind it. Pushing then is exactly the push the rule above forbids, so
// pushes wait until the page has had a user activation; the first tap or key
// press settles them. Until then a back press leaves the app, the browser's
// own behaviour, which is the least surprising thing it can do.

const OVERLAY_SELECTOR = ".sheet-overlay, .fullscreen-view, #photo-lightbox, #ollie-help-overlay";
// Close controls for surfaces that have no [data-close="<id>"] button.
const OWN_CLOSE_SELECTOR = ".fullscreen-view-close, .cook-close, .photo-lightbox-close, #ollie-help-close";
import { syncedUrl } from "../src/router/routes";

const DEPTH_KEY = "ironlogBackDepth";
const HOME_VIEW = "dashboard";

// Entries this module has pushed above the page's own, as of the current
// history entry. Re-read from history.state on every popstate.
let depth = 0;
// Set while our own history.go(-n) (dropping entries for layers that closed
// some other way) is in flight, so the popstate it causes is not mistaken
// for the user pressing back.
let trimming = false;
// Open surfaces in the order they opened; the last one is on top.
let openOrder = [];
let fallbackClose = () => {};
// After a back press the close it triggers may still be in flight (a view
// transition, a transitionend), and during that window the layer count can
// briefly read higher than the depth. Pushing then would be a push with no
// gesture behind it — the exact thing the header forbids — so pushes wait
// until the window has passed. A sheet opened by a tap inside the window is
// caught by the settle call at its end, still within that tap's activation.
const SETTLE_MS = 1000;
let noPushUntil = 0;
let observer = null;

function depthOf(state) {
  const value = state?.[DEPTH_KEY];
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function refreshOpenOrder() {
  const open = [...document.querySelectorAll(OVERLAY_SELECTOR)].filter((node) => !node.hidden);
  openOrder = openOrder.filter((node) => open.includes(node));
  open.forEach((node) => {
    if (!openOrder.includes(node)) openOrder.push(node);
  });
}

// The view on screen, read from the views themselves rather than only from
// the active nav button: the Pantry ("saved") is a full view with NO nav
// button, so while it shows no button is active. During a tab transition two
// views can be briefly visible; the nav button names the one being switched
// TO, so it wins whenever one is active.
function currentView() {
  const fromNav = document.querySelector(".nav-btn.active")?.dataset.view;
  if (fromNav) return fromNav;
  const visible = document.querySelector("main.view:not([hidden])");
  return visible?.id?.replace(/^view-/, "") || HOME_VIEW;
}

function appIsShowing() {
  const app = document.getElementById("app");
  return Boolean(app && !app.hidden);
}

function layerCount() {
  if (!appIsShowing()) return 0; // auth screen: back should just leave
  return openOrder.length + (currentView() !== HOME_VIEW ? 1 : 0);
}

// navigator.userActivation is missing in older Safari/Firefox and in jsdom;
// there the app behaves as it did before this check existed.
function hasUserActivation() {
  return navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
}

let awaitingGesture = false;
function settleOnFirstGesture() {
  if (awaitingGesture) return;
  awaitingGesture = true;
  const settle = () => {
    if (!hasUserActivation()) return;
    awaitingGesture = false;
    ["pointerup", "keydown", "click"].forEach((type) => window.removeEventListener(type, settle, true));
    // After the tap's own handlers, so a tap that closes the layer pushes nothing.
    setTimeout(reconcile, 0);
  };
  ["pointerup", "keydown", "click"].forEach((type) => window.addEventListener(type, settle, true));
}

function syncAddressBar() {
  const url = syncedUrl(location, appIsShowing() ? currentView() : HOME_VIEW);
  if (url !== null) history.replaceState(history.state, "", url);
}

function reconcile() {
  refreshOpenOrder();
  if (trimming) return; // settled by the popstate handler below
  const wanted = layerCount();
  if (depth < wanted && !hasUserActivation()) settleOnFirstGesture();
  while (depth < wanted && performance.now() >= noPushUntil && hasUserActivation()) {
    depth += 1;
    history.pushState({ ...(history.state || {}), [DEPTH_KEY]: depth }, "");
  }
  if (depth > wanted) {
    // Layers closed some other way (a close button, a backdrop tap, a
    // drag, a sheet that closes the one under it). Drop their entries so
    // the next back does not land on a step that no longer exists.
    trimming = true;
    history.go(wanted - depth);
    return; // the address bar is synced once the trim lands
  }
  syncAddressBar();
}

function closeTopSurface() {
  const top = openOrder[openOrder.length - 1];
  if (!top) return false;
  const control =
    document.querySelector(`[data-close="${top.id}"]`) || top.querySelector(OWN_CLOSE_SELECTOR);
  if (control) control.click();
  else fallbackClose(top.id);
  return true;
}

function onPopState(event) {
  const newDepth = depthOf(event.state);
  if (trimming) {
    trimming = false;
    depth = newDepth;
    // Something may have opened or closed while the trim was in flight.
    reconcile();
    return;
  }
  if (newDepth >= depth) {
    // Forward, or a jump we did not cause — just adopt where history is.
    depth = newDepth;
    return;
  }
  // The user pressed back: the browser has already consumed one of our
  // entries. Undo the top layer to match. Nothing is pushed here (see the
  // header for why), so after a successful close depth == layers again.
  depth = newDepth;
  noPushUntil = performance.now() + SETTLE_MS;
  refreshOpenOrder();
  // The first-run tour drives the app's real sheets itself and blocks every
  // other tap; back must not pull one out from under it.
  const tourRunning = document.getElementById("tutorial-overlay")?.hidden === false;
  if (!tourRunning && appIsShowing()) {
    if (!closeTopSurface() && currentView() !== HOME_VIEW) {
      document.querySelector(`.nav-btn[data-view="${HOME_VIEW}"]`)?.click();
    }
  }
  // Not every close is synchronous (Ollie's help modal hides on
  // transitionend; a tab switch can wait on a view transition). Settle once
  // the window is over: normally a no-op, a trim if the close took more than
  // one layer with it, a push for a sheet a tap opened meanwhile, and only in
  // the rare refused-close case (the tour) a push without a gesture — which
  // Chrome may skip, accepted for that case.
  setTimeout(reconcile, SETTLE_MS + 50);
}

/** Wire once at boot. `closeSheet` is the fallback for a sheet that has no
 *  close control of its own (same effect as tapping its backdrop). */
export function initBackButton({ closeSheet }) {
  fallbackClose = closeSheet;
  // A reload keeps the history entries and their depth; nothing is open on
  // a fresh boot, so the first reconcile trims back down to the page entry.
  depth = depthOf(history.state);

  observer = new MutationObserver(reconcile);
  const watchHidden = (node) => observer.observe(node, { attributes: true, attributeFilter: ["hidden"] });
  document.querySelectorAll(OVERLAY_SELECTOR).forEach(watchHidden);
  // Views and the active nav button decide whether "off the dashboard" is a
  // layer (the Pantry has no nav button); #app's own `hidden` is sign-in /
  // sign-out.
  document.querySelectorAll("main.view").forEach(watchHidden);
  document.querySelectorAll(".nav-btn").forEach((node) => {
    observer.observe(node, { attributes: true, attributeFilter: ["class"] });
  });
  const app = document.getElementById("app");
  if (app) watchHidden(app);

  window.addEventListener("popstate", onPopState);
  reconcile();
}

/** A surface added after boot (a React island's sheet, see
 *  src/components/Sheet.tsx) is not among the nodes observed above. Its
 *  open/close must reach reconcile() the same way, or opening it pushes no
 *  history entry and back leaves the app with it still open. */
export function watchLayer(node) {
  observer?.observe(node, { attributes: true, attributeFilter: ["hidden"] });
}
