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
//   back on a non-home tab    -> returns to the dashboard
//   back on the dashboard     -> leaves the app (the browser's own default)
//
// HOW — one guard entry, not one entry per sheet.
// While there is anything for back to do, exactly ONE extra history entry
// (the guard) sits on top of the page's own. A back press pops it, we do the
// one thing back should do, and if there is still more to do we push it
// again. A stack that mirrored every open sheet would need history.go(-n)
// bookkeeping every time something closed out of order (a sheet closing the
// one under it, closeAllSheets() at sign-out), and each of those calls is
// asynchronous — that is where implementations of this drift out of sync.
// With a single guard the only asynchronous call is the one that removes it
// once nothing is left open.
//
// WHY A MUTATION OBSERVER rather than hooks in openSheet()/closeSheet().
// Surfaces are shown and hidden from many places that never go through
// those two functions: the fullscreen workout views, the photo lightbox,
// drag-to-dismiss, closeAllSheets(), Ollie's help modal. The `hidden`
// attribute is the one thing every one of them flips, so observing it means
// a new sheet is covered the day it is added, with nothing to remember.
//
// Closing goes through each surface's OWN close control (a real click on its
// [data-close] / close button), never a bare `hidden = true`: several
// surfaces have teardown attached to that control — cook mode releases a
// screen wake lock and stops a timer, the scan sheet stops the camera, the
// manual sheet clears its draft — and back must not skip it.

const OVERLAY_SELECTOR = ".sheet-overlay, .fullscreen-view, #photo-lightbox, #ollie-help-overlay";
// Close controls for surfaces that have no [data-close="<id>"] button.
const OWN_CLOSE_SELECTOR = ".fullscreen-view-close, .cook-close, .photo-lightbox-close, #ollie-help-close";
const GUARD_STATE = { ironlogBackGuard: true };
const HOME_VIEW = "dashboard";

let guardArmed = false;
// True between our own history.back() (removing a guard nothing needs any
// more) and the popstate it produces, so that event is not mistaken for the
// user pressing back.
let removingGuard = false;
// Open surfaces in the order they opened; the last one is on top.
let openOrder = [];
let fallbackClose = () => {};

function isGuardState(state) {
  return Boolean(state && state.ironlogBackGuard);
}

function refreshOpenOrder() {
  const open = [...document.querySelectorAll(OVERLAY_SELECTOR)].filter((node) => !node.hidden);
  openOrder = openOrder.filter((node) => open.includes(node));
  open.forEach((node) => {
    if (!openOrder.includes(node)) openOrder.push(node);
  });
}

function currentView() {
  return document.querySelector(".nav-btn.active")?.dataset.view || HOME_VIEW;
}

function appIsShowing() {
  const app = document.getElementById("app");
  return Boolean(app && !app.hidden);
}

function backHasWorkToDo() {
  if (!appIsShowing()) return false; // auth screen: back should just leave
  return openOrder.length > 0 || currentView() !== HOME_VIEW;
}

function sync() {
  refreshOpenOrder();
  if (removingGuard) return; // settled by the popstate handler below
  const needed = backHasWorkToDo();
  if (needed && !guardArmed) {
    history.pushState(GUARD_STATE, "");
    guardArmed = true;
  } else if (!needed && guardArmed) {
    guardArmed = false;
    removingGuard = true;
    history.back();
  }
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

function onPopState() {
  if (removingGuard) {
    removingGuard = false;
    // Something may have opened in the few milliseconds the removal took.
    sync();
    return;
  }
  if (!guardArmed) return; // not our entry — leave the browser's default alone
  guardArmed = false; // the guard entry is the one that was just popped

  refreshOpenOrder();
  // The first-run tour drives the app's real sheets itself and blocks every
  // other tap; back must not pull one out from under it. Re-arming below
  // makes the press a no-op instead.
  const tourRunning = document.getElementById("tutorial-overlay")?.hidden === false;
  if (!tourRunning && appIsShowing()) {
    if (!closeTopSurface() && currentView() !== HOME_VIEW) {
      document.querySelector(`.nav-btn[data-view="${HOME_VIEW}"]`)?.click();
    }
  }
  // Not every close is synchronous (Ollie's help modal hides on
  // transitionend) and a surface may refuse to close. Re-check once this
  // task is done rather than trusting the observer to have fired: if there
  // is still work for back, the guard has to be there for the next press.
  setTimeout(sync, 0);
}

/** Wire once at boot. `closeSheet` is the fallback for a sheet that has no
 *  close control of its own (same effect as tapping its backdrop). */
export function initBackButton({ closeSheet }) {
  fallbackClose = closeSheet;

  // A reload while the guard was on top leaves it as the current entry with
  // nothing behind it to guard. Adopt it instead of stacking a second one;
  // sync() below removes it straight away if nothing needs it.
  guardArmed = isGuardState(history.state);

  const observer = new MutationObserver(sync);
  document.querySelectorAll(OVERLAY_SELECTOR).forEach((node) => {
    observer.observe(node, { attributes: true, attributeFilter: ["hidden"] });
  });
  // Tab changes (the active nav button) and sign-in/sign-out (#app's own
  // `hidden`) both change what back should do.
  document.querySelectorAll(".nav-btn").forEach((node) => {
    observer.observe(node, { attributes: true, attributeFilter: ["class"] });
  });
  const app = document.getElementById("app");
  if (app) observer.observe(app, { attributes: true, attributeFilter: ["hidden"] });

  window.addEventListener("popstate", onPopState);
  sync();
}
