import { getLocale, t } from "./i18n.js";
import { macroMarkSvg } from "./macroMark.js";
import { savedMealPhotoUrl } from "./savedMealPhotos.js";
import { getCalorieStatus } from "./coach.js";

const RING_CIRCUMFERENCE = 2 * Math.PI * 88; // matches r="88" in the SVG
const CAPSULE_HEIGHT = 112; // matches .water-capsule's fixed height in style.css

const el = (id) => document.getElementById(id);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// A short, silent-if-unsupported haptic tick on the interactions that matter
// most on a phone (this ships as a mobile app first) — cheap, native-feeling
// confirmation that costs nothing when the API isn't there (desktop/Safari).
// Lives here (not app.js) so progress.js can use it too, e.g. for the
// milestone-just-earned moment, without duplicating this one-liner.
export function vibrate(ms) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported — ignore */
  }
}

// Shared by any lazy-load render that app.js's initTabSwipe (the
// Dashboard<->Progress<->Discover<->Saved drag gesture) can trigger mid-drag
// (progress.js's renderProgress, discover.js's loadRecipes/renderRecommended)
// — an async fetch that resolves WHILE the user is still actively dragging a
// view around the screen must not mutate that view's DOM mid-transform: the
// view is positioned via .view-dragging (position: absolute + a live
// transform) for the whole gesture, and app.js has already pinned body's
// min-height to the height it measured at drag-start, so a re-render that
// changes the view's real content height at that exact moment is both a
// visible flicker (cards rebuilding while sliding) and a stale, now-wrong
// height pin. Lives here (not app.js) for the same reason vibrate() does —
// so the modules that actually own these renders can guard themselves
// directly instead of app.js reaching into their internals. Deferred
// callbacks flush in the order they were queued, immediately once the drag
// that's currently live settles (committed or cancelled) — see app.js's
// initTabSwipe/settleTabSwipe.
let swipeActive = false;
let deferredDuringSwipe = [];
export function setTabSwipeActive(active) {
  swipeActive = active;
  if (!active && deferredDuringSwipe.length) {
    const queued = deferredDuringSwipe;
    deferredDuringSwipe = [];
    queued.forEach((fn) => fn());
  }
}
// Read-only counterpart to setTabSwipeActive above — lets a gesture's own
// pointerdown entry point (initTabSwipe, app.js) refuse to arm a NEW drag
// while a previous one is still live (dragging OR settling; setTabSwipeActive
// isn't flipped back to false until the settle transition genuinely finishes,
// see finishSettle there). Without this gate, a fast lift-and-swipe-again
// could start a second drag while the first gesture's finishSettle is still
// pending on a transitionend/timeout — and that stale callback unconditionally
// hides every `.view` element once it does fire, including whatever the
// second, still-in-flight gesture is actively dragging. That's the exact
// "stuck mid-transition / overlapping panes / desynced active tab" glitch
// this exists to prevent.
export function isTabSwipeActive() {
  return swipeActive;
}
export function runOrDeferDuringSwipe(fn) {
  if (swipeActive) deferredDuringSwipe.push(fn);
  else fn();
}

// Global numeric-input guard rail. This app has no shared/central place that
// validates typed numbers before they're used (grammage in ingredientsList.js,
// targets in app.js, etc. each just do their own `Number(input.value) || 0`)
// — the actual bug this closes: a mistyped extra digit (e.g. "100000" into a
// weight field) both (a) sends an absurd value into the reactive macro math
// and eventual API payload, and (b) can visibly stretch a flex/grid cell
// sized to a normal 2-4 digit value. Delegated once at the document level
// (capture phase — 'blur' doesn't bubble at all, and capture also guarantees
// this clamp runs and settles input.value BEFORE any other listener attached
// closer to the input, e.g. ingredientsList.js's own reactive-math handler,
// reads it for the same event) so every input[type=number] is covered
// automatically, including ones ingredientsList.js/mealSuggester.js render
// well after this runs — no per-call-site wiring needed anywhere else.
const BLOCKED_NUMERIC_KEYS = new Set(["e", "E", "+", "-"]);

function isNumberInput(target) {
  return target instanceof HTMLInputElement && target.type === "number";
}

// Live upper-bound-only clamp while typing: never fights the user downward
// (e.g. snapping a lone leading "0" up to a min="1" field's floor mid-type),
// just refuses to let the value climb past whatever ceiling the field itself
// declares. Fields with no max attribute are left alone here — deliberately
// not defaulted to some arbitrary global ceiling, since a handful of fields
// (e.g. daily calorie targets) have real, legitimately wide ranges and this
// guard should never silently override a bound a field owner chose not to
// set.
function clampNumberInputMax(input) {
  if (input.value === "" || input.max === "") return;
  const max = Number(input.max);
  const value = Number(input.value);
  if (!Number.isNaN(value) && value > max) input.value = String(max);
}

// Full correction once the user leaves the field: same max ceiling, plus
// snaps back up to min if left below it (covers paste, autofill, and browser
// quirks the live keydown/input guards above don't reach).
function clampNumberInputFull(input) {
  if (input.value === "") return;
  let value = Number(input.value);
  if (Number.isNaN(value)) return;
  if (input.max !== "") value = Math.min(value, Number(input.max));
  if (input.min !== "") value = Math.max(value, Number(input.min));
  if (String(value) !== input.value) input.value = String(value);
}

export function initNumericInputGuards() {
  // 'e'/'E'/'+'/'-' are the only characters a native type="number" input
  // still accepts that this app never has a legitimate use for (scientific
  // notation, explicit sign) — everything else non-numeric is already
  // rejected natively by the input type itself.
  document.addEventListener(
    "keydown",
    (e) => {
      if (isNumberInput(e.target) && BLOCKED_NUMERIC_KEYS.has(e.key)) e.preventDefault();
    },
    true
  );
  document.addEventListener(
    "input",
    (e) => {
      if (isNumberInput(e.target)) clampNumberInputMax(e.target);
    },
    true
  );
  document.addEventListener(
    "blur",
    (e) => {
      if (isNumberInput(e.target)) clampNumberInputFull(e.target);
    },
    true
  );
}

// Shared by #dashboard-skeleton/#progress-skeleton's own first-real-render
// hide (app.js's render(), progress.js's renderFromCache) — a plain
// `el.hidden = true` cuts straight to `display: none`, an instant hard cut
// the instant real data is ready. On a tab that was mid-swipe when that
// data arrived (see runOrDeferDuringSwipe above), the skeleton had already
// slid fully into view before settling, so an instant cut right after is
// exactly what reads as "the page popped a beat after the slide finished."
// A brief opacity fade first — still ending in the same real `hidden = true`
// (so it's fully out of layout/the accessibility tree once done, not just
// invisible) — makes that handoff read as one continuous reveal instead of
// two separate steps, for every tab that has one of these, consistently.
export function fadeOutSkeleton(id) {
  const node = el(id);
  if (node.hidden || node.classList.contains("skeleton-hiding")) return; // already gone or already fading — never restart/double-fire
  node.classList.add("skeleton-hiding");
  setTimeout(() => {
    node.hidden = true;
    node.classList.remove("skeleton-hiding");
  }, 220);
}

// Static, non-user-derived SVG markup — safe to set via innerHTML since no
// dynamic data is ever interpolated into these strings.
//
// Plain line glyphs, stroked in currentColor, sitting on .toast-icon's soft
// accent disc. Deliberately not solid silhouettes with knocked-out marks: on
// a translucent glass capsule a saturated shape at full strength is the one
// thing that stops the surface reading as glass at all.
const TOAST_ICONS = {
  success: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  error: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5v5.5M12 16.3v.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  default: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5.5M12 7.7v.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  // "learned" — the app just kept something the user taught it (right now:
  // a corrected food saved to their own per-100g table). Deliberately its
  // own variant rather than reusing `success`: a checkmark says "your action
  // worked", which the optimistic "Updated!" toast already said a moment
  // earlier. This is a different claim — "and we'll remember it" — so it gets
  // the same bookmark mark the Your Label provenance chip uses, which is what
  // ties the toast to the badge the user will see on that food from now on.
  learned:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// Macros where going past the daily number is a good outcome, not something
// to flag — right now just fiber (more fiber than the target is still
// healthy; there's no "too much" ceiling the way there is for calories).
// setMacroBar() below swaps the shared warning-icon slot to this checkmark
// and skips the danger styling entirely for any macro in this set.
const BONUS_OVERAGE_MACROS = new Set(["fiber"]);
const BONUS_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// How long a toast carrying an undoable action stays on screen — and, since
// deleteWithUndo() below hands this same number to its own delayed DELETE,
// how long the undo actually remains possible. Those were two different
// numbers before (a 6s toast over a 5s window), which meant the last second
// of every delete toast showed a live, tappable Undo button for an operation
// that had already been sent: tapping it put the row back on screen while the
// server had genuinely deleted it, so it survived exactly until the next
// refetch. One constant now, and the countdown gauge draws from it, so what
// the gauge shows is the real deadline rather than an approximation of it.
// 6s, not 5s, because 6s is what the button was already visibly promising and
// because the window has to cover reading a message, recognising the mistake
// and hitting a target with a thumb — in Romanian, where the label is
// "Anulează ștergerea", not "Undo".
const UNDO_WINDOW_MS = 6000;

// A toast with no action is purely a receipt — nothing to decide, so it stays
// only long enough to be read.
const TOAST_PLAIN_MS = 2600;

// With reduced motion on, the rail is written in this many evenly timed
// decrements instead of swept — at the 6s undo window that is one step per
// 500ms, fine enough to read as "the bar is going down" and coarse enough
// that nothing is in flight. Purely a reduced-motion figure: the normal rail
// is one continuous animation and does not know this number exists.
const TOAST_TIMER_STEPS = 12;

// Read at show time rather than reusing the module-level prefersReducedMotion
// constant at the top of this file, which is sampled once at load: a toast is
// the one surface here that can be the very next thing a user sees after
// flipping the OS setting, and the two treatments below are different enough
// that landing on the stale one is worth one matchMedia call per toast.
const reducedMotionNow = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// The countdown rail under the message. One continuous fill, shrinking
// left-anchored from full width to nothing over the toast's own lifetime.
//
// Two implementations of the same picture, because the app's global
// prefers-reduced-motion rule collapses every animation to 0.01ms — which
// would empty the rail on the frame it appeared and silently delete the "how
// long do I have?" information along with the motion. Normally: one linear
// scaleX animation on the compositor. With reduced motion on: the same
// scaleX, written inline in evenly timed decrements, nothing in flight.
//
// Every DOM lookup here is guarded. The rail is decoration; showToast's job
// is to put a message on screen, and it must not be able to fail at that
// because the markup and the script disagree about what elements exist — a
// real possibility in this app, whose service worker serves same-origin GETs
// cache-first and can therefore hand a user a cached index.html from before a
// deploy alongside a fresher module. That exact mismatch used to throw
// `Cannot read properties of null (reading 'style')` out of showToast, AFTER
// the message had been written but BEFORE the auto-hide timer was armed — so
// the toast appeared, never left, and the exception propagated back into
// whatever called it (an error handler mid-rollback, typically). Missing rail
// now means no rail, and nothing else.
function startTimerCountdown(durationMs) {
  stopTimerCountdown();
  const fill = el("toast-timer-fill");
  if (!fill) return;
  if (reducedMotionNow()) {
    fill.style.animation = "none";
    const startedAt = Date.now();
    const step = () => {
      const elapsed = Math.min(1, (Date.now() - startedAt) / durationMs);
      // Snapped to the step grid so the rail lands on a predictable fraction
      // rather than wherever a late tick happened to fire, and computed from
      // real elapsed time rather than by decrementing, so a throttled tick
      // catches up instead of drifting.
      const stepsLeft = Math.ceil((1 - elapsed) * TOAST_TIMER_STEPS);
      fill.style.transform = `scaleX(${stepsLeft / TOAST_TIMER_STEPS})`;
      if (elapsed >= 1) stopTimerCountdown();
    };
    step();
    showToast._timer = setInterval(step, Math.max(200, Math.round(durationMs / TOAST_TIMER_STEPS)));
    return;
  }
  // Cleared explicitly: an inline transform left behind by a previous
  // reduced-motion toast would otherwise sit under the animation and be what
  // the rail falls back to the moment the animation finishes.
  fill.style.transform = "";
  // Restarting a CSS animation on an element that is already mid-animation
  // needs the animation genuinely removed and a reflow forced in between,
  // or a second toast arriving during the first one's countdown just keeps
  // the first one's clock running.
  fill.style.animation = "none";
  void fill.getBoundingClientRect();
  fill.style.animation = `toast-timer-drain ${durationMs}ms linear forwards`;
}

function stopTimerCountdown() {
  clearInterval(showToast._timer);
  showToast._timer = null;
}

function hideToast() {
  const toast = el("toast");
  stopTimerCountdown();
  if (!toast) return;
  // Cancelled here rather than only at the one call site that used to do it
  // by hand. This timer hides whatever toast is on screen WHEN IT FIRES, not
  // the one that armed it — so any toast that leaves early (tapped away, or
  // dismissed by its own Undo) while leaving its auto-hide armed means the
  // next toast to appear inside that leftover window gets cut short by a
  // timer belonging to a message that is already gone.
  clearTimeout(showToast._t);
  // Both handlers come off here rather than waiting for the next toast to
  // replace them. .toast.hiding is pointer-events: none, but that class is
  // only added on the line below, so a tap already in flight would otherwise
  // still land — and running the undo twice is harmless for a delete (it is
  // guarded) but not for the log/workout undos below, which are real
  // compensating writes.
  const actionBtn = el("toast-action");
  if (actionBtn) actionBtn.onclick = null;
  toast.onclick = null;
  toast.classList.remove("show");
  toast.classList.add("hiding");
  clearTimeout(showToast._hide);
  showToast._hide = setTimeout(() => {
    toast.hidden = true;
    toast.classList.remove("hiding");
  }, 300);
}

// `action` (optional): { label, onClick } — renders a tappable action inside
// the toast itself (Undo on delete/log toasts) and keeps the toast on screen
// for the full UNDO_WINDOW_MS above instead of the plain receipt duration, so
// there's actually enough time to tap it. Clicking it (or the toast
// auto-hiding) both clear any previous action handler first, so a fast second
// toast can never end up accidentally wired to a stale one.
// `options.durationMs` overrides how long the toast stays up. The defaults
// suit confirmations and undo; a failure that offers a way out (a retry)
// needs longer, or the only button that fixes the screen disappears before
// the user has read the message.
export function showToast(message, variant = "default", action = null, options = {}) {
  const toast = el("toast");
  const messageNode = el("toast-message");
  // Same defensiveness as startTimerCountdown's, and for the same reason: a
  // cache-first service worker can serve markup and script from either side
  // of a deploy. Without the container or the message node there is no toast
  // to show, so this returns quietly rather than throwing into a caller that
  // is usually mid-error-handling already.
  if (!toast || !messageNode) return;
  const actionBtn = el("toast-action");
  const iconNode = el("toast-icon");
  messageNode.textContent = message;
  if (iconNode) iconNode.innerHTML = TOAST_ICONS[variant] || TOAST_ICONS.default;
  // glass-strong restated, not appended: this assignment replaces the whole
  // class list, and the surface itself lives in that class (see index.html).
  toast.className = "toast glass-strong show" + (variant !== "default" ? ` ${variant}` : "");
  // Cancelled explicitly: a toast replacing one that is still fading out
  // would otherwise be hidden again by the outgoing one's pending timer.
  clearTimeout(showToast._hide);
  toast.hidden = false;

  if (actionBtn) {
    actionBtn.onclick = null;
    if (action) {
      actionBtn.textContent = action.label;
      actionBtn.hidden = false;
      actionBtn.onclick = () => {
        action.onClick();
        clearTimeout(showToast._t);
        hideToast();
      };
    } else {
      actionBtn.hidden = true;
    }
  }

  // Tap-to-dismiss: the countdown rail is a deadline, not a sentence, and a
  // reader who is already done with the message shouldn't have to wait it
  // out. Assigned (not addEventListener) so re-showing can never stack
  // handlers, exactly like the action button above; hideToast() clears it.
  //
  // A tap inside the action pill is NOT a dismiss — that button runs its own
  // onclick, which hides the toast itself anyway. Tested with contains()
  // rather than `=== actionBtn` because what a tap actually lands on is the
  // label inside the pill, not the button box.
  //
  // Dismissing a toast that carries an Undo gives up the undo and nothing
  // else: deleteWithUndo's commit timer below is entirely independent of the
  // toast, so the DELETE still lands at UNDO_WINDOW_MS exactly as it would
  // have, its `committed` guard is untouched, and there is no path here that
  // can leave a row gone from the screen but alive on the server or the
  // reverse. Nothing about the undo WINDOW changes — only whether its button
  // is still on screen to be pressed.
  //
  // No keyboard equivalent, deliberately: this is a role="status" container,
  // not a control, and making it focusable would put a stop on every screen
  // reader's path through the page for a gesture that is pure convenience —
  // the auto-hide timer already dismisses it for everyone.
  toast.onclick = (event) => {
    if (actionBtn?.contains(event.target)) return;
    vibrate(8);
    hideToast();
  };

  const duration = options.durationMs ?? (action ? UNDO_WINDOW_MS : TOAST_PLAIN_MS);
  startTimerCountdown(duration);
  clearTimeout(showToast._t);
  showToast._t = setTimeout(hideToast, duration);
}

// Shared by every delete flow in the app (food logs, saved meals, water,
// weight, measurements): removes the item from the UI immediately, but
// delays the actual DELETE request until the undo window passes, so tapping
// "Undo" on the toast can cancel it before it's ever sent — there's no
// undelete endpoint, so once the request actually goes out this can't be
// reversed anymore. `removeNow`/`restore` are the caller's own state+render
// mutation (each screen owns its own state shape); `callDelete` is the real
// API call, only ever invoked once the window has passed uncancelled.
export function deleteWithUndo({ removeNow, restore, callDelete, removedToastKey, revertToastKey }) {
  removeNow();
  let undone = false;
  // Flipped the instant the window closes, BEFORE the request is awaited.
  // The toast and this timer share one duration now, so they expire in the
  // same tick and a tap landing in that last millisecond would otherwise
  // restore a row the server is already deleting — which reads as a
  // successful undo right up until the next refetch quietly removes it
  // again. Past the deadline the button is a no-op instead of a lie.
  let committed = false;
  const timer = setTimeout(async () => {
    if (undone) return;
    committed = true;
    try {
      await callDelete();
    } catch (err) {
      restore();
      showToast(err.message || t(revertToastKey), "error");
    }
  }, UNDO_WINDOW_MS);

  showToast(t(removedToastKey), "success", {
    label: t("common.undo"),
    onClick: () => {
      if (committed) return;
      undone = true;
      clearTimeout(timer);
      restore();
    },
  });
}

// Smoothly counts a displayed number from its last-rendered value to a new
// one instead of snapping instantly — used for every stat that can change
// from a user action (calories left, macro grams, water ml).
function animateNumber(id, to, formatter = (n) => Math.round(n).toLocaleString()) {
  const node = el(id);
  const from = node.dataset.rawValue !== undefined ? Number(node.dataset.rawValue) : 0;
  node.dataset.rawValue = String(to);

  if (node._animRaf) cancelAnimationFrame(node._animRaf);
  if (Math.abs(to - from) < 0.5) {
    node.textContent = formatter(to);
    return;
  }

  const duration = 650;
  const start = performance.now();
  const change = to - from;
  const step = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    node.textContent = formatter(from + change * eased);
    if (progress < 1) {
      node._animRaf = requestAnimationFrame(step);
    } else {
      node.textContent = formatter(to);
    }
  };
  node._animRaf = requestAnimationFrame(step);
}

// `name` is optional and only known once targets have loaded — called
// without it at boot (before sign-in), then again with it once available.
export function setGreeting(name) {
  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < 12 ? t("header.greetingMorning") : hour < 18 ? t("header.greetingAfternoon") : t("header.greetingEvening");
  el("greeting-date").textContent = now.toLocaleDateString(getLocale(), {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  document.querySelector(".greeting").textContent = name ? `${greeting}, ${name}` : greeting;
}

// Shared by the dashboard render below and the End Day summary (app.js) —
// both need "today's totals" from the same list of logs.
export function computeDailyTotals(logs) {
  return logs.reduce(
    (acc, log) => {
      acc.calories += log.calories;
      acc.protein += log.protein;
      acc.carbs += log.carbs;
      acc.fats += log.fats;
      acc.fiber += log.fiber || 0;
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0 }
  );
}

// Which foods drove today's total for one specific macro — the tap-to-expand
// detail under a dashboard macro row (app.js). Ranked by that macro's own
// grams, not calories (contrast with progress.js's computeTopFoods, which
// ranks by calorie contribution across all macros for the Progress tab's
// "What's driving your calories" list) — a different question ("what gave me
// my protein today") deserves its own ranking, not a reuse of the calorie one.
export function computeMacroContributions(logs, macroKey) {
  const totals = new Map();
  let grandTotal = 0;
  logs.forEach((log) => {
    const value = log[macroKey] || 0;
    grandTotal += value;
    totals.set(log.food_name, (totals.get(log.food_name) || 0) + value);
  });
  return [...totals.entries()]
    .map(([name, value]) => ({ name, value, pct: grandTotal > 0 ? (value / grandTotal) * 100 : 0 }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
}

// ---------------------------------------------------------------------------
// Ring pace marker — see its call site in renderDashboard below for the full
// "why waking hours, not midnight-to-midnight" reasoning. Fixed constants
// rather than a per-user setting: the ask was a way to turn the marker off
// entirely (see RING_PACE_KEY below), not to fine-tune exactly when each
// individual user wakes/sleeps — these two numbers cover the large majority
// of real schedules well enough for an at-a-glance pace check.
// ---------------------------------------------------------------------------
const PACE_WAKE_HOUR = 7;
const PACE_SLEEP_HOUR = 23;
const RING_PACE_KEY = "ironlog_ring_pace_enabled";

export function isRingPaceEnabled() {
  return localStorage.getItem(RING_PACE_KEY) !== "0"; // on by default
}

export function setRingPaceEnabled(enabled) {
  localStorage.setItem(RING_PACE_KEY, enabled ? "1" : "0");
  renderPaceMarker();
}

// Split out from renderDashboard (which still calls this on every render) so
// the Settings toggle can also re-run just this piece instantly on change,
// without needing a full dashboard re-render.
export function renderPaceMarker() {
  const paceMarker = el("ring-pace-marker");
  // Plain `.hidden = true/false` (the IDL property) is what every other
  // toggle in this app relies on, but it doesn't reliably reflect to the
  // actual `hidden` content attribute on an SVG element the way it does on
  // a normal HTML element in every browser — the reflection is defined on
  // HTMLElement, and support for it on SVGElement is inconsistent. Since the
  // global `[hidden] { display: none !important; }` rule (see near the top
  // of style.css) matches the ATTRIBUTE, not the property, that mismatch
  // left this specific marker visibly stuck on-screen even though `.hidden`
  // itself correctly read back `true` — driving the attribute explicitly
  // sidesteps the inconsistency entirely.
  if (!isRingPaceEnabled()) {
    paceMarker.setAttribute("hidden", "");
    return;
  }
  paceMarker.removeAttribute("hidden");

  const now = new Date();
  const nowHour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const paceFraction = (nowHour - PACE_WAKE_HOUR) / (PACE_SLEEP_HOUR - PACE_WAKE_HOUR);
  const paceAngle = Math.min(Math.max(paceFraction, 0), 1) * 2 * Math.PI;
  const PACE_INNER_R = 75;
  const PACE_OUTER_R = 99;
  paceMarker.setAttribute("x1", (100 + PACE_INNER_R * Math.cos(paceAngle)).toFixed(2));
  paceMarker.setAttribute("y1", (100 + PACE_INNER_R * Math.sin(paceAngle)).toFixed(2));
  paceMarker.setAttribute("x2", (100 + PACE_OUTER_R * Math.cos(paceAngle)).toFixed(2));
  paceMarker.setAttribute("y2", (100 + PACE_OUTER_R * Math.sin(paceAngle)).toFixed(2));
}

// `logs` is today's log_date-scoped entries (see todaysLogs() in app.js) —
// it drives everything below: ring, macro bars, status banner, and the
// visible log list. `dayEnded` (true once the user has pressed "End day" for
// today — backend/routers/day.py) overrides the status banner with a locked
// notice instead of the usual calorie-status message; it does NOT clear the
// ring/macros/list, since ending a day no longer starts a fresh one — it
// just blocks further logging until real local midnight.
// Perf audit Sprint 4 (RND-1) — renderDashboard() split along the seam its two
// halves already had. The nutrition half reads logs + targets; the water half
// reads only `water`. They share nothing but the card they sit on, so a water
// quick-add had no reason to recompute the day's totals, re-animate the calorie
// ring and re-run the status banner, and a food log had no reason to touch the
// capsule geometry.
//
// renderDashboard() below is kept as the both-halves wrapper so callers that
// genuinely changed everything stay a single call. app.js's render() is what
// picks a half when it knows only one is dirty.
export function renderNutritionSummary(targets, logs, dayEnded) {
  const totals = computeDailyTotals(logs);

  // Calorie ring
  const calProgress = Math.min(totals.calories / (targets.daily_calories || 1), 1);
  const offset = RING_CIRCUMFERENCE * (1 - calProgress);
  const overTarget = totals.calories > targets.daily_calories;
  const ring = el("ring-calories");
  ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
  ring.style.strokeDashoffset = String(offset);
  ring.style.stroke = overTarget ? "var(--c-danger)" : "var(--c-calories)";
  el("ring-wrap").classList.toggle("over-target", overTarget);

  // Pace marker: a tick at "expected consumption by this point in your day"
  // if calories were spread evenly across your WAKING hours — lets the ring
  // answer "am I ahead or behind pace" at a glance, not just "how much so
  // far." Anchored to a waking-hours window rather than the full midnight-
  // to-midnight clock: spreading the day's target evenly across all 24 hours
  // put the marker meaningfully "behind" the moment you wake up (you're
  // asleep for a third of the denominator), which read as an odd, faintly
  // accusatory start to the day rather than a useful pace check. Before
  // PACE_WAKE_HOUR the marker sits at the very start (you haven't started
  // your eating day yet — no pace to be behind on); after PACE_SLEEP_HOUR it
  // sits at the very end (the day's over, judge the whole thing, not "pace").
  // The marker is a child of the same rotated <svg> as the ring itself (see
  // .ring's transform: rotate(-90deg) in style.css), so plain unrotated
  // circle math here still lands at the correct clock position.
  renderPaceMarker();

  // Once over target, show how much has been exceeded (not a clamped-at-zero
  // "0 left", which hid the actual overage) and swap the ring's label to say
  // so instead of leaving a now-misleading "kcal left".
  const diff = targets.daily_calories - totals.calories;
  animateNumber("cal-remaining", Math.abs(Math.round(diff)));
  el("ring-label").textContent = overTarget ? t("dashboard.kcalOver") : t("dashboard.kcalLeft");
  el("cal-consumed-of-target").textContent = `${Math.round(totals.calories)} / ${Math.round(targets.daily_calories)} kcal`;

  // Macro bars
  setMacroBar("protein", totals.protein, targets.daily_protein);
  setMacroBar("carbs", totals.carbs, targets.daily_carbs);
  setMacroBar("fats", totals.fats, targets.daily_fats);
  setMacroBar("fiber", totals.fiber, targets.daily_fiber);

  renderStatusBanner(totals, targets);
  if (dayEnded) {
    setStatusBannerTone(el("status-banner"), el("status-banner-icon"), el("status-banner-text"), "info", "info", t("day.endedBanner"));
  }

}

// The water half of the old renderDashboard (perf audit Sprint 4, RND-1).
// Reads nothing but `water` — every value below is derived from total_ml and
// target_ml — which is what makes it safe to run on its own for a quick-add.
export function renderWaterSummary(water) {
  const waterPct = Math.min((water.total_ml / (water.target_ml || 1)) * 100, 100);
  el("water-liquid").style.height = `${waterPct}%`;
  const capsule = el("water-capsule");
  capsule.classList.toggle("has-water", water.total_ml > 0);
  // --surface-y/--drop-fall-distance drive the splash/droplet CSS (see
  // style.css) so those effects always land at the real water line instead
  // of a fixed height that only looked right at one particular fill level.
  // CAPSULE_HEIGHT matches .water-capsule's fixed height in style.css.
  const surfaceY = CAPSULE_HEIGHT * (1 - waterPct / 100);
  capsule.style.setProperty("--surface-y", `${surfaceY}px`);
  capsule.style.setProperty("--drop-fall-distance", `${Math.max(surfaceY - 4, 4)}px`);
  // How far above the surface the wave crest (see .water-wave in style.css)
  // is allowed to reach, in px. A fixed reach used to be a bigger and bigger
  // fraction of the shrinking headroom as the glass filled up, until a
  // ~90%-full glass had the crest visually touching the rim and reading as
  // completely full well before it was. Scaling this down as the remaining
  // headroom (surfaceY) itself shrinks keeps a full-size, clearly-visible
  // wave whenever there's room for one (anything below ~80% full) while
  // still tapering smoothly to a flat, barely-cresting surface right at
  // 100% — which is also just physically correct (a genuinely full glass
  // can't show much crest above its own rim).
  const waveReach = Math.min(12, surfaceY * 0.5);
  capsule.style.setProperty("--wave-reach", `${waveReach}px`);
  // Steady glow while over the user's own daily target — see .at-target in
  // style.css. Distinct from the hard-cap .overflow state (app.js), which
  // only fires momentarily when an add is actually rejected.
  el("water-visual").classList.toggle("at-target", water.total_ml > water.target_ml);
  animateNumber("water-current", water.total_ml);
  el("water-target").textContent = water.target_ml.toLocaleString();
  renderWaterEntries(water.entries || []);
}

// Both halves, for a caller that changed both (or does not know). `highlightId`
// is accepted and ignored — it always was; the journal is what highlights a row
// (renderJournal), never this card. Kept in the signature rather than removed
// so this stays a drop-in for the existing call sites.
export function renderDashboard(targets, logs, water, _highlightId, dayEnded) {
  renderNutritionSummary(targets, logs, dayEnded);
  renderWaterSummary(water);
}

const STATUS_TONES = ["success", "info", "warning", "danger"];

// One icon per *kind* of thing coach.js is actually saying, not just one
// generic circle-i for every tone — a goal genuinely hit reads as a trophy,
// an early-day on-pace nudge as a flame, a perfectly balanced day as a leaf,
// routine logging as a plate, and an over-target caution as an alert
// triangle. Same safe static-SVG-map pattern as TOAST_ICONS above.
const STATUS_ICONS = {
  info: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/><path d="M12 8v5M12 15.9v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  trophy:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M8 4h8v4a4 4 0 01-8 0V4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 5H5a3 3 0 003 3M16 5h3a3 3 0 01-3 3M10 14v3M14 14v3M8 20h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  flame:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3s-5 5.5-5 9.5a5 5 0 0010 0c0-1.5-.7-2.8-1.5-3.8.2 1-.2 2-1 2.3C15 9 14 6.5 12 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  leaf: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 19c8 0 14-6 14-14-8 0-14 6-14 14z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5 19c3-3 6-6 9-11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  plate: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6"/></svg>',
  alert:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5L22 20H2L12 3.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

export function setStatusBannerTone(bannerEl, iconEl, textEl, tone, icon, text) {
  bannerEl.dataset.tone = tone;
  bannerEl.classList.remove(...STATUS_TONES.map((toneName) => `tone-${toneName}`));
  bannerEl.classList.add(`tone-${tone}`);
  iconEl.innerHTML = STATUS_ICONS[icon] || STATUS_ICONS.info;
  textEl.textContent = text;
}

function renderStatusBanner(totals, targets) {
  const { tone, icon, text } = getCalorieStatus(totals, targets);
  setStatusBannerTone(el("status-banner"), el("status-banner-icon"), el("status-banner-text"), tone, icon, text);
}

const WATER_DROP_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3s7 7.5 7 12a7 7 0 11-14 0c0-4.5 7-12 7-12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

// Replaces the old "first letter of the food name in a circle" avatar (S/M/R/
// whatever the name happened to start with) — a random letter carries no
// meaning and reads as an unfinished placeholder, not a real icon. A single
// consistent fork-and-knife glyph reads as "this is a food entry" at a glance
// regardless of what the item is named, matching the water drop's icon used
// for water entries in the same list.
const FOOD_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M3 2v7a2 2 0 002 2h4a2 2 0 002-2V2M7 2v20M21 15V2a5 5 0 00-5 5v6a2 2 0 002 2h3zm0 0v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Updates a <ul> in place to match a new item list, instead of wiping and
// rebuilding every <li> on every render. That used to replay each row's
// one-shot entrance animation on every render — even ones triggered by
// something unrelated (e.g. logging water re-rendering the food log too) —
// which is what made lists look like they were reloading constantly.
// Reused nodes only animate in once, when they're genuinely new.
// `flip` (opt-in, off by default — see renderJournal for the one caller that
// turns it on) applies the FLIP technique (First/Last/Invert/Play) to every
// row that survives this reconciliation: its on-screen position is recorded
// before the DOM is touched, and if reordering/removal above leaves it
// somewhere else afterward, it's snapped there invisibly via an inverted
// `transform` and then eased back to identity — reading as the row gliding
// to its new spot instead of the whole list snapping the instant a deleted
// row's gap closes. Skipped for brand-new rows (no prior position exists to
// glide from) — those already get their own entrance animation. `transform`
// is the only property touched, so this stays on the compositor thread
// (hardware-accelerated) instead of forcing layout on every frame the way
// animating `top`/`left` would.
export function reconcileList(listEl, items, { getId, buildHtml, extraClass, itemClass = "log-item", flip = false }) {
  const existing = new Map();
  listEl.querySelectorAll(`:scope > .${itemClass}`).forEach((li) => existing.set(li.dataset.id, li));

  const firstRects = flip ? new Map([...existing].map(([id, li]) => [id, li.getBoundingClientRect()])) : null;

  // How many of this pass's genuinely-new rows may play an entrance
  // animation. `.is-inserted` already stops the entrance replaying on every
  // reveal (see its own comment in style.css) — but it still stamps EVERY row
  // on the one pass that matters most: the first time a list is filled, when
  // every row is new by definition. Measured on the Progress → Weight detail
  // sheet with a 60-entry history: 60 concurrent `item-in` animations
  // (opacity + transform, 0.4s) starting on the exact frame `sheet-in` starts,
  // into a list updateCollapsibleList had just clipped to 230px — so 57 of
  // them played entirely behind that clip, inside a backdrop-filtered panel
  // that is itself translating. That is per-frame compositing work for the
  // whole entrance, which is why the Weight tile was the one that stuttered on
  // open and why trimming the JS around it changed nothing.
  //
  // The cap is the collapsed window this very list uses, not a new constant:
  // a row below that line is behind `overflow: hidden` and cannot be seen
  // animating, so animating it is work with no visible product. Normal use is
  // unaffected — every real insertion in this app is one row at a time (a
  // meal, a glass of water, a weigh-in), which is always under the cap. It
  // engages only on a bulk populate, which is exactly the case that has no
  // "these just arrived" story to tell in the first place.
  //
  // Deliberately not skipped while the list is `.expanded`: a bulk populate
  // into an already-expanded list does not happen (the list is filled before
  // the user can expand it), so that branch would be untested code guarding
  // nothing, and even expanded a phone shows well under a screenful of rows.
  let entranceBudget = collapsedCountFor(listEl.id);

  let prevNode = null;
  items.forEach((item) => {
    const id = String(getId(item));
    let li = existing.get(id);
    let inserted;
    if (li) {
      existing.delete(id);
      inserted = false;
    } else {
      li = document.createElement("li");
      li.dataset.id = id;
      inserted = true;
    }
    // `.is-inserted` is how an entrance animation tells a genuinely new row
    // apart from one that merely became visible again. Every entrance in this
    // app is opt-in now (see style.css's `.view-entrance` block): declared
    // unconditionally on `.log-item`/`.journal-card` they replayed for the
    // whole list every time its container went display:none -> displayed,
    // which is what every sheet open and every tab switch is. Insertion is the
    // real signal, and this is the one place in the app that knows it.
    //
    // Self-clearing on animationend, so a row that is later reordered,
    // re-rendered or simply revealed again does not animate a second time.
    // Not `{ once: true }`: animation events bubble, so a descendant (or a
    // pseudo-element) finishing its own animation would consume the listener
    // before this row's entrance ever ended — the same filter-then-detach
    // shape settleTabSwipe's transitionend handling uses, for the same reason.
    // A row inserted while its list is still display:none never starts the
    // animation and so keeps the class until it is genuinely first shown,
    // which is exactly the intended behaviour.
    //
    // `animates` narrows "is this row new?" to "is this row new AND somewhere
    // it can be watched arriving?" — see entranceBudget above. A row that
    // loses the budget is still genuinely inserted; it just appears instead of
    // animating, and never gets the class or the listener that would keep it
    // animating on a later reveal.
    const animates = inserted && entranceBudget > 0;
    if (animates) {
      entranceBudget--;
      const onEntranceEnd = (e) => {
        if (e.target !== li) return;
        li.removeEventListener("animationend", onEntranceEnd);
        li.classList.remove("is-inserted");
      };
      li.addEventListener("animationend", onEntranceEnd);
    }
    // `is-inserted` goes through this one className assignment rather than a
    // separate classList.add, since this line rewrites the row's whole class
    // list on every render and would otherwise drop it again immediately.
    // Carried forward while it is still set, not just on the render that
    // inserted the row: reconcileList runs for the WHOLE list on every render,
    // so an unrelated change landing within the entrance's 0.4s (logging water
    // while a new journal card is still animating in, say) would otherwise
    // strip the class mid-run and cut the animation off. animationend is the
    // only thing that clears it.
    const keepInserted = animates || li.classList.contains("is-inserted");
    li.className = [itemClass, extraClass?.(item), keepInserted ? "is-inserted" : null].filter(Boolean).join(" ");
    // Skip the innerHTML write entirely when this row's markup hasn't
    // actually changed since it was last built — comparing against the
    // browser's own re-serialized li.innerHTML is unreliable (attribute
    // order/quoting can differ from what was written even when nothing
    // meaningful changed), so the exact string this function last wrote is
    // cached on the node itself instead. Without this, deleting or
    // reordering ONE row rebuilt every other row's entire DOM subtree from
    // scratch on the very next render (reconcileList runs unconditionally
    // for the whole list, not just the changed row) — needless work, and the
    // very thing that read as "the whole list re-renders" on every deletion.
    const html = buildHtml(item);
    if (li._reconcileHtml !== html) {
      li.innerHTML = html;
      li._reconcileHtml = html;
    }

    // Keep DOM order in sync with `items`' order — insertBefore on a node
    // that's already exactly where it belongs is skipped, so an unchanged
    // list touches the DOM zero times here.
    const wantedNext = prevNode ? prevNode.nextSibling : listEl.firstChild;
    if (wantedNext !== li) listEl.insertBefore(li, wantedNext);
    prevNode = li;
  });

  existing.forEach((li) => li.remove());

  if (firstRects) {
    listEl.querySelectorAll(`:scope > .${itemClass}`).forEach((li) => {
      const first = firstRects.get(li.dataset.id);
      if (!first) return; // brand-new row — reconcileList's caller already animates its entrance
      const last = li.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return; // didn't actually move — nothing to animate
      li.style.transition = "none";
      li.style.transform = `translate(${dx}px, ${dy}px)`;
      li.offsetHeight; // force the Invert step above to commit before Play re-enables the transition below
      requestAnimationFrame(() => {
        li.style.transition = "transform 0.32s var(--ease)";
        li.style.transform = "";
        li.addEventListener("transitionend", function cleanup(e) {
          if (e.target !== li) return;
          li.style.transition = "";
          li.removeEventListener("transitionend", cleanup);
        });
      });
    });
  }
}

// ---------------------------------------------------------------------------
// Collapsible lists — today's log and the Progress tab's weight/measurement/
// workout history all default to showing only the first few entries, with a
// toggle below to reveal the rest, instead of every list running to full
// length on screen by default. Pure max-height (not display:none on the
// extra items) so the collapse/expand itself animates smoothly rather than
// snapping. Measured off real rendered item heights rather than one guessed
// pixel constant, since different lists use different row heights.
//
// Called at the end of whichever render function owns each list (see
// renderJournal below, and progress.js's own render functions) — cheap
// (just DOM measurement, no re-render of its own) and idempotent, so calling
// it after every data refresh is the simplest way to keep the toggle's
// visibility/label in sync with the current item count without a separate
// "did the count change" check.
// ---------------------------------------------------------------------------
const DEFAULT_COLLAPSED_COUNT = 3;
// Per-list override — everything else collapses to 3 (roughly "a glance's
// worth" for a single-column list), but Milestones is a multi-column grid
// (2/3/4 columns depending on viewport — see .milestones-list in style.css),
// where 3 raw items can be less than one full row. 6 reads as "about two
// rows" across that whole range instead of cutting off mid-row.
const COLLAPSED_COUNT_OVERRIDES = { "milestones-list": 6 };
const collapsedCountFor = (listId) => COLLAPSED_COUNT_OVERRIDES[listId] || DEFAULT_COLLAPSED_COUNT;

function collapsibleListItems(list) {
  return Array.from(list.children).filter((n) => n.tagName === "LI" && !n.classList.contains("empty-state"));
}

// Deliberately offsetHeight, NOT getBoundingClientRect(): this is what fixes
// the "Today's Journal collapses to nothing when a meal is added" bug.
// getBoundingClientRect() reports an item's position/size AFTER CSS
// transforms are applied, and every .journal-card plays a `journal-card-in`
// entrance animation (`transform: translateY(16px) scale(0.97)` settling to
// normal) on insert. Logging a meal inserts an optimistic temp-id card, then
// — usually within the same render burst, once the real API response lands —
// reconcileLog() in app.js swaps that temp id for the server's real id,
// which reconcileList (above) can't match against the existing <li>, so it
// throws the old node away and creates a genuinely NEW one, restarting the
// entrance animation from scratch. If updateCollapsibleList's synchronous
// measurement lands while that card (or the one after it — reconcileList's
// insertBefore reshuffles siblings too) is still mid-transform, the
// collapsed max-height gets computed from a shrunk, offset, not-yet-settled
// rect instead of the card's real resting geometry — compounding across
// every card still animating in a fast multi-item add. offsetHeight is the
// element's plain layout-box height: transform is a paint/compositing-only
// property that never touches layout, so this reads the correct, animation-
// immune size on every call regardless of what's mid-transition. Summing the
// first N items' own heights plus the real gaps between them (read from the
// list's own CSS, not a guessed constant — this function is shared by both
// .log-list's flex column, where `gap` acts as row-gap, and .milestones-list's
// CSS grid) sidesteps getBoundingClientRect() entirely, so it's also immune
// to the list's own position ever being mid-transform (e.g. mid tab-swipe).
function measureCollapsedHeight(list, items, collapsedCount) {
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
  let height = 0;
  for (let i = 0; i < collapsedCount; i++) {
    if (i > 0) height += gap;
    height += items[i].offsetHeight;
  }
  return Math.ceil(height);
}

// Sets the list's real, resting max-height for whatever state it's
// currently in — no animation lives here anymore (see `.collapsible`'s own
// comment in style.css for why `transition: max-height` was removed). This
// runs on every render (so a passively-arriving new entry keeps the
// toggle's label/visibility correct even if the user never taps it) AND,
// via beginListFlip below, as the one real synchronous layout jump a click
// makes — the animation is a separate, purely visual layer on top of
// whatever this function just set as the true resting state.
export function updateCollapsibleList(listId, toggleId) {
  const list = el(listId);
  const toggle = el(toggleId);
  const items = collapsibleListItems(list);
  const collapsedCount = collapsedCountFor(listId);

  if (items.length <= collapsedCount) {
    toggle.hidden = true;
    list.classList.remove("collapsible", "expanded");
    list.style.maxHeight = "";
    return;
  }

  toggle.hidden = false;
  list.classList.add("collapsible");
  const expanded = list.classList.contains("expanded");
  list.style.maxHeight = expanded ? `${list.scrollHeight}px` : `${measureCollapsedHeight(list, items, collapsedCount)}px`;
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.querySelector(".list-collapse-toggle-label").textContent = expanded
    ? t("common.showLess")
    : t("common.showMoreCount", { count: items.length - collapsedCount });
}

// Real duration matches progress.js's own PROGRESS_FLIP_MS — same feel,
// separate module/registry, since this animates a different set of
// elements than that one ever touches.
const LIST_FLIP_MS = 450;
// Live finish() callbacks for whichever list is currently mid-flip, keyed
// by list id — mirrors progress.js's own accordion registry (a Set/Map
// rather than one shared flag, and "settle any other one first" on a new
// tap) for the identical reason: two of these can only ever be a few DOM
// levels apart (both live inside the Progress tab today), so their mover
// sets could otherwise overlap and stomp each other's inline transform.
const activeListFlipFinishers = new Map();

// A real FLIP (First-Last-Invert-Play) for a "show more/less" list —
// architecturally identical to progress.js's own beginAccordionToggle (see
// that function's own comment for the full mechanism and why a naive
// animated max-height/height is a layout property no browser can make
// compositor-only), just re-derived here rather than sharing code with it:
// the two operate on different DOM shapes (a CSS-grid row track vs. a plain
// `<ul>`'s own max-height) and beginAccordionToggle is already
// live-verified working code, not worth the regression risk of bending it
// into a shared abstraction for one more call site.
//
// updateCollapsibleList (called synchronously, right in the middle of this
// function) is the one real, single layout jump; everything visibly
// animated around it is `transform` (every element this list's real size
// change pushes/pulls, found the same way as the accordion: walking up from
// `list` to its nearest `.view`, taking each level's following siblings)
// and `clip-path` (the list's own reveal/hide). Collapsing additionally
// pins the list's real height open at its pre-collapse size for the
// duration — same reason as the accordion's `cardClip`: without real space
// to shrink within, there's nothing left for clip-path to visibly mask —
// and, since the enclosing `.progress-card`'s own height is just this
// list's height plus a constant (nothing else in these panels grows), that
// same pin keeps the CARD's background/border open too, reproducing the
// exact "ghost frame" bug fixed for the accordion's own collapse unless its
// clip-path is synced the same way here.
function beginListFlip(list, toggle, expanding) {
  [...activeListFlipFinishers.values()].forEach((finish) => finish());

  const card = list.closest(".progress-card");
  const firstHeight = list.getBoundingClientRect().height;
  const firstMaxHeight = list.style.maxHeight;

  updateCollapsibleList(list.id, toggle.id);

  if (prefersReducedMotion) return; // the real state change above is the whole "animation"

  const lastHeight = list.getBoundingClientRect().height;
  const delta = lastHeight - firstHeight;
  if (Math.abs(delta) < 1) return;

  const finalMaxHeight = list.style.maxHeight;
  if (!expanding) list.style.maxHeight = firstMaxHeight || `${firstHeight}px`;

  const cardClip = !expanding && card ? (px) => `inset(0px 0px ${px}px 0px round var(--radius-lg))` : null;
  if (cardClip) card.classList.add("is-toggling"); // reuses .progress-card.is-toggling's own clip-path promotion in style.css

  const root = list.closest(".view") || document.body;
  const movers = [];
  for (let node = list; node && node !== root; node = node.parentElement) {
    for (let sib = node.nextElementSibling; sib; sib = sib.nextElementSibling) movers.push(sib);
  }

  const clipAmount = Math.abs(delta);
  movers.forEach((m) => {
    m.classList.add("progress-flip-moving"); // shared with progress.js's accordion — a plain will-change:transform hint, nothing accordion-specific about it
    m.style.transition = "none";
    m.style.transform = expanding ? `translateY(${-delta}px)` : "";
  });
  list.style.transition = "none";
  list.style.willChange = "clip-path";
  list.style.clipPath = expanding ? `inset(0px 0px ${clipAmount}px 0px)` : "inset(0px 0px 0px 0px)";
  if (cardClip) {
    card.style.transition = "none";
    card.style.clipPath = cardClip(0);
  }
  void list.offsetHeight; // commits the un-animated snapshot above before Play flips transitions back on

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    list.removeEventListener("transitionend", onTransitionEnd);
    list.style.maxHeight = finalMaxHeight; // no-op when expanding; releases the pin when collapsing
    movers.forEach((m) => {
      m.style.transition = "";
      m.style.transform = "";
      m.classList.remove("progress-flip-moving");
    });
    list.style.transition = "";
    list.style.clipPath = "";
    list.style.willChange = "";
    if (cardClip) {
      card.style.transition = "";
      card.style.clipPath = "";
      card.classList.remove("is-toggling");
    }
    activeListFlipFinishers.delete(list.id);
  };
  const onTransitionEnd = (e) => {
    if (e.target !== list || e.propertyName !== "clip-path") return;
    finish();
  };
  list.addEventListener("transitionend", onTransitionEnd);

  requestAnimationFrame(() => {
    movers.forEach((m) => {
      m.style.transition = `transform ${LIST_FLIP_MS}ms var(--ease)`;
      // `delta` itself (not `-delta`) — it's already negative here (the
      // list just shrank), which is exactly the upward offset movers need.
      m.style.transform = expanding ? "" : `translateY(${delta}px)`;
    });
    list.style.transition = `clip-path ${LIST_FLIP_MS}ms var(--ease)`;
    list.style.clipPath = expanding ? "inset(0px 0px 0px 0px)" : `inset(0px 0px ${clipAmount}px 0px)`;
    if (cardClip) {
      card.style.transition = `clip-path ${LIST_FLIP_MS}ms var(--ease)`;
      card.style.clipPath = cardClip(clipAmount);
    }
  });

  setTimeout(finish, LIST_FLIP_MS + 150);
  activeListFlipFinishers.set(list.id, finish);
}

// A backgrounded tab can leave a flip stuck mid-transform for the same
// reason documented on progress.js's own ensureVisibilityFailsafe — settle
// every in-flight list flip the instant the tab goes hidden. Registered
// once, lazily.
let listFlipVisibilityFailsafeArmed = false;
function ensureListFlipVisibilityFailsafe() {
  if (listFlipVisibilityFailsafeArmed) return;
  listFlipVisibilityFailsafeArmed = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    [...activeListFlipFinishers.values()].forEach((finish) => finish());
  });
}

// Wired once per toggle button (see initCollapsibleListToggles below) rather
// than re-wired on every render — the button element itself is static
// markup, only the list contents it controls are re-rendered.
export function initCollapsibleListToggles(pairs) {
  ensureListFlipVisibilityFailsafe();
  pairs.forEach(([listId, toggleId]) => {
    el(toggleId).addEventListener("click", () => {
      const list = el(listId);
      const expanding = !list.classList.contains("expanded");
      list.classList.toggle("expanded");
      beginListFlip(list, el(toggleId), expanding);
      if (!expanding) list.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

function renderWaterEntries(entries) {
  const list = el("water-entries-list");
  const empty = el("water-entries-empty");

  if (!entries.length) {
    empty.hidden = false;
    list.querySelectorAll(".log-item").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  reconcileList(list, entries, {
    getId: (entry) => entry.id,
    extraClass: (entry) => (entry._pending ? "log-item-pending" : ""),
    buildHtml: (entry) => {
      const time = new Date(entry.logged_at).toLocaleTimeString(getLocale(), { hour: "numeric", minute: "2-digit" });
      return `
      <div class="log-item-icon water-item-icon">${WATER_DROP_ICON}</div>
      <div class="log-item-body">
        <div class="log-item-name">${Math.round(entry.amount_ml).toLocaleString()} ml${entry._pending ? `<span class="pending-sync-dot" role="img" aria-label="${t("sync.pendingLabel")}" title="${t("sync.pendingLabel")}"></span>` : ""}</div>
        <div class="log-item-meta">${time}</div>
      </div>
      <div class="log-item-actions">
        <button data-action="delete-water" aria-label="${t("common.delete")}"><svg viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
      </div>
    `;
    },
  });
}

function setMacroBar(key, current, target) {
  const pct = Math.min((current / (target || 1)) * 100, 100);
  const over = target > 0 && current > target;
  const isBonus = BONUS_OVERAGE_MACROS.has(key);
  el(`bar-${key}`).style.transform = `scaleX(${pct / 100})`;
  animateNumber(`${key}-current`, current);
  el(`${key}-target`).textContent = Math.round(target);

  const row = document.querySelector(`.macro-row[data-macro="${key}"]`);
  row?.classList.toggle("over-target", over && !isBonus);
  row?.classList.toggle("bonus-target", over && isBonus);

  // `.is-visible` (visibility, not the `hidden` attribute) so this icon
  // always keeps reserving its own layout space — toggling `hidden` used to
  // remove it from the flex row entirely, which shifted .macro-figure's
  // margin-left:auto position left/right depending on which macros happened
  // to be over target that render, so the four rows' numbers never lined up
  // at a shared right edge. See the CSS comment on .macro-warning.
  const warning = el(`${key}-warning`);
  warning.classList.toggle("is-visible", over);
  warning.classList.toggle("macro-warning-bonus", isBonus);
  if (over) {
    if (isBonus) {
      warning.innerHTML = BONUS_ICON;
      warning.setAttribute("aria-label", t("dashboard.fiberBonusLabel", { amount: Math.round(current - target) }));
    } else {
      warning.setAttribute("aria-label", t("dashboard.overByLabel", { amount: Math.round(current - target) }));
    }
  }
}

// A small corner badge on the placeholder — only ever shown when there's no
// photo to speak for itself — naming *how* this entry was logged. Reuses
// icons already established elsewhere in the app for the same concepts
// (sparkle = AI, from aiCoach's own insight icon; bookmark = saved meal,
// from the favorite action itself) rather than inventing new glyphs. Plain
// "manual" entries get no badge at all — the placeholder alone already says
// enough, and a third badge would be visual noise for the single most common
// case. There's no separate "barcode" badge because the backend's own log
// model has only three source values (ai/manual/saved_meal) — a barcode
// result is stored as source: "ai" like any other AI-assisted entry (see
// scan.js's confirm handler), so it already gets the sparkle here too.
const JOURNAL_BADGE_ICONS = {
  ai: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 2.5l2.4 5.9 6.1.9-4.5 4.2 1.2 6-5.2-3-5.2 3 1.2-6-4.5-4.2 6.1-.9L12 2.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  saved_meal: '<svg viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};
const JOURNAL_DELETE_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const JOURNAL_FAVORITE_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

// ---------------------------------------------------------------------------
// Journal nutrient glyphs — one per figure the card prints, so a logged entry
// reads as food rather than as a row of letter codes ("P11 C105 F12", which
// is a legend you have to learn before the card means anything).
//
// Each glyph names the FOOD, not the nutrient: a drumstick for protein, a
// wheat stalk for carbs, an avocado half for fats — the same vocabulary
// people already use to think about what they ate. That's the one idea worth
// taking wholesale from the reference design this card was rebuilt against.
// What is deliberately NOT taken from it is the colour: those glyphs are
// red/tan/blue there, and here each one is tinted with this app's own
// existing macro token (--c-protein / --c-carbs / --c-fats, the same accents
// the dashboard's macro dots, bars and detail rows already carry in both
// themes), so the card reads as native rather than pasted in. Same reason the
// flame is --c-calories: ember is already what "calories" looks like
// everywhere else in this app.
//
// Filled, not stroked, and drawn on the 24x24 grid every other icon here
// uses — at the 15px they render at, a 1.6px-stroke outline of a shape this
// organic turns to mush, while a solid silhouette still reads. The flame is
// the one exception (stroked, matching the reference's own outlined flame and
// STATUS_ICONS.flame, which is the identical glyph already used by the
// dashboard's coach banner — one flame in the app, not two).
// ---------------------------------------------------------------------------
const JOURNAL_FLAME_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3s-5 5.5-5 9.5a5 5 0 0010 0c0-1.5-.7-2.8-1.5-3.8.2 1-.2 2-1 2.3C15 9 14 6.5 12 3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

const JOURNAL_MACRO_ICONS = {
  // Drumstick: meat at the top right, bone running down-left into the two
  // knobs that make the shape unmistakable at small sizes. The knobs sit
  // perpendicular to the bone's own axis, which is what stops it reading as
  // a lollipop.
  protein:
    '<svg viewBox="0 0 24 24" fill="currentColor"><ellipse cx="15.9" cy="8.1" rx="6.1" ry="5.3" transform="rotate(-40 15.9 8.1)"/><path stroke="currentColor" stroke-width="2.9" stroke-linecap="round" fill="none" d="M12.4 11.6l-3.9 3.9"/><circle cx="9.4" cy="17.6" r="2.4"/><circle cx="6.4" cy="14.6" r="2.4"/></svg>',
  // Wheat stalk: a stem, a terminal grain, and three symmetric pairs of
  // grains angled off it.
  carbs:
    '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="11.25" y="4.2" width="1.5" height="16.6" rx="0.75"/><path d="M12 1.5c1.35 1.25 1.35 3.2 0 4.45-1.35-1.25-1.35-3.2 0-4.45z"/><ellipse cx="9.2" cy="7.6" rx="1.35" ry="2.45" transform="rotate(-34 9.2 7.6)"/><ellipse cx="14.8" cy="7.6" rx="1.35" ry="2.45" transform="rotate(34 14.8 7.6)"/><ellipse cx="9.2" cy="11.9" rx="1.35" ry="2.45" transform="rotate(-34 9.2 11.9)"/><ellipse cx="14.8" cy="11.9" rx="1.35" ry="2.45" transform="rotate(34 14.8 11.9)"/><ellipse cx="9.2" cy="16.2" rx="1.35" ry="2.45" transform="rotate(-34 9.2 16.2)"/><ellipse cx="14.8" cy="16.2" rx="1.35" ry="2.45" transform="rotate(34 14.8 16.2)"/></svg>',
  // Avocado half — one path, with the pit punched out by fill-rule so the
  // card's own surface shows through it. A separately-filled pit would need
  // to know the background colour, which changes per theme and again inside
  // the swipe-revealed state.
  fats:
    '<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M12 2.2c2.2 0 3.6 3 3.9 6.4.3 2.8 3.3 4 3.3 7.5 0 3.4-3.2 5.9-7.2 5.9s-7.2-2.5-7.2-5.9c0-3.5 3-4.7 3.3-7.5C8.4 5.2 9.8 2.2 12 2.2zm0 10.6a2.9 2.9 0 100 5.8 2.9 2.9 0 000-5.8z"/></svg>',
};

// The three macro figures a Journal card prints, in the order they appear on
// the dashboard's own macro rows above it (protein, carbs, fats — fiber is a
// dashboard-level target, not a per-item headline). Shared by the card
// builder and the empty state's suggestion card so the two can never drift.
function journalMacroChipsHtml(item) {
  return ["protein", "carbs", "fats"]
    .map(
      (macro) => `
        <span class="journal-macro journal-macro-${macro}">
          <span class="journal-macro-icon" aria-hidden="true">${JOURNAL_MACRO_ICONS[macro]}</span>
          <span class="journal-macro-value">${Math.round(item[macro] || 0)}g</span>
        </span>`
    )
    .join("");
}

// The media square every Journal card leads with — a real photo when the
// entry has one, and otherwise the MACRO MARK (js/macroMark.js), not the
// generic plate glyph that used to sit here.
//
// The mark is the Pantry's own component, unchanged: three concentric arcs
// sweeping in proportion to the share of this item's CALORIES that protein,
// carbs and fats each contribute. That makes this column carry information
// for the majority of entries that will never have a photo — anything typed
// in by hand, described rather than scanned, or logged from a saved meal. A
// grilled chicken breast is one long teal stroke and almost nothing else;
// a bowl of rice is one fat amber ring. The old placeholder was the same
// grey bullseye on every such row, which is exactly the "icon column is pure
// decoration" problem the mark was built for on the Saved tab.
//
// Deliberately kept inside the same rounded square a photo fills, rather than
// borrowing the Pantry's bare circle: this list mixes photo and no-photo
// entries freely, and one silhouette down the column is what keeps it reading
// as a list. (The Pantry crops its photos to a circle for the same reason,
// from the opposite direction — see pantryTileHtml.)
//
// 60px inside the 70px box. The mark's own geometry already reserves ~7% of
// its viewBox as margin, so this draws an outer ring of ~51px with ~9px clear
// on every side — sized by eye against the real list rather than calculated:
// at 54px the mark read as a small graphic sitting inside a tile, and at 60px
// it reads as the tile's content, which is what a photo does in the same slot.
const JOURNAL_MARK_SIZE = 60;

function journalMediaHtml(item, photoUrl) {
  if (photoUrl) return `<img class="journal-card-photo" src="${photoUrl}" alt="" loading="lazy" />`;
  return `<span class="journal-card-mark">${macroMarkSvg(item, JOURNAL_MARK_SIZE)}</span>`;
}

// "572 calories", not "572 kcal" — the word is spelled out because this is
// the card's headline figure and the one thing on it that should be readable
// without decoding anything. The unit is its own <span> so it can sit at a
// smaller size and a quieter colour than the numeral beside it.
function journalCalorieRowHtml(calories) {
  return `
    <div class="journal-cal-row">
      <span class="journal-cal-flame" aria-hidden="true">${JOURNAL_FLAME_ICON}</span>
      <span class="journal-cal-value mono">${Math.round(calories || 0).toLocaleString()}</span>
      <span class="journal-cal-unit">${t("dashboard.caloriesWord")}</span>
    </div>`;
}

// Which third of the day an entry was logged in — the grouping behind the
// Journal's day-part dividers.
//
// This replaced a four-way breakfast/lunch/dinner/snacks split that existed
// to feed a row of filter chips above the list. Those are gone: filtering
// three-to-five entries by a meal period the user never actually chose is a
// control panel for a problem that does not exist at this scale, and it cost
// a full row of height directly above the content it claimed to organise.
// What is left is the useful half — a sense of shape down the day — rendered
// as plain labels inside the list instead of buttons above it.
//
// Three buckets rather than four because a divider has to be obviously true
// at a glance, and "is 3pm lunch or dinner?" is a question nobody should have
// to ask of a label. There is still no meal-type column on the log model (see
// backend/models.py's DailyLogCreate), so this stays a pure time-of-day read
// — the honest thing to offer without a schema change.
//
// The 12/18 boundaries are setGreeting's own, deliberately: the header
// already tells this user it is the morning, the afternoon or the evening,
// and the list directly below it disagreeing about which would be its own
// small bug. One definition of "what part of the day is it" per app.
export function journalDayPart(log) {
  const hour = new Date(log.logged_at).getHours();
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

// Walks an already-sorted run of logs and drops a divider in front of each
// new day part. Sort-direction agnostic on purpose — it labels whatever
// order it is handed rather than imposing one, so the list stays newest-first
// (a just-added entry is at the top, where it is wanted) and the dividers
// simply read downwards from the latest part of the day to the earliest.
// Entries are tagged `kind` so reconcileList's one buildHtml can tell them
// apart, the same shape the Pantry's own band headers already use.
function withDayPartDividers(logs) {
  const out = [];
  let current = null;
  logs.forEach((log) => {
    const part = journalDayPart(log);
    if (part !== current) {
      current = part;
      out.push({ kind: "divider", part, id: `divider-${part}` });
    }
    out.push({ kind: "log", log, id: log._domKey || log.id });
  });
  return out;
}

// A quiet rule with a name on it — the exact vocabulary .pantry-band already
// uses for the same job one tab over (label, then a hairline running to the
// edge), so "a divider inside a list" looks like one thing across this app.
// No count beside the label: the Pantry's bands summarise a library of
// dozens, where "Mornings 12" is worth knowing, whereas a day holds three to
// five entries and the number is already obvious from the cards under it.
// aria-hidden, and not because it is decorative — each card underneath
// already announces its own timestamp, so a screen reader gets the same
// information in a more precise form and a spoken "Morning" between rows
// would only interrupt it.
function dayPartDividerHtml(part) {
  return `
    <span class="journal-divider" aria-hidden="true">
      <span class="journal-divider-label">${escapeHtml(t(`dashboard.dayPart${part.charAt(0).toUpperCase()}${part.slice(1)}`))}</span>
      <span class="journal-divider-rule"></span>
    </span>
  `;
}

// Today's Journal — dashboard.todaysLog's own #log-list, upgraded from the
// old compact single-row .log-item into a bigger, photo-forward card per
// entry. `getThumbnailUrl` is scan.js's getScanThumbnailUrl, passed in
// rather than imported directly so this module keeps pointing its
// dependencies only at api/i18n/coach — the same "orchestrator (app.js)
// passes data down" pattern highlightId already follows here.
//
// Swipe-to-delete/tap-to-edit both live in app.js (initJournalInteractions),
// not here, wired via event delegation on #log-list itself: reconcileList
// below replaces each card's innerHTML on every re-render (see its own
// comment on why), which would silently detach any listener attached
// directly to a card's own children — delegation on the stable parent is the
// only pattern that survives that.
// Small pill marking a Pre-/Post-Workout tagged entry (see backend/models.py's
// DailyLogCreate.workout_tag) — shared by Today's Journal cards and the Daily
// History day-detail list below. "regular" (the default/untagged case) never
// gets a badge at all, so an ordinary meal's row looks completely unchanged.
function workoutTagBadge(tag) {
  if (tag !== "pre_workout" && tag !== "post_workout") return "";
  const label = t(tag === "pre_workout" ? "workoutTag.preShort" : "workoutTag.postShort");
  return `<span class="workout-tag-badge workout-tag-badge-${tag}">${escapeHtml(label)}</span>`;
}

export function renderJournal(logs, highlightId, getThumbnailUrl) {
  const list = el("log-list");
  const empty = el("log-empty");

  if (!logs.length) {
    renderJournalEmpty();
    empty.hidden = false;
    list.querySelectorAll(".journal-card").forEach((n) => n.remove());
    updateJournalScrollFade(list);
    return;
  }
  empty.hidden = true;

  // Dividers ride in the same list as the cards, sharing their reconcile
  // class so they take part in one ordering/diffing pass (reconcileList
  // tracks a single class) — .is-divider strips the card chrome back off
  // them in CSS. Same arrangement the Pantry's band headers already use.
  reconcileList(list, withDayPartDividers(logs), {
    itemClass: "journal-card",
    flip: true,
    // Both kinds carry a precomputed `id` (see withDayPartDividers): a
    // divider's is its own day part, and a log's is its _domKey
    // (app.js's insertOptimisticLog/reconcileLog) falling back to the plain
    // id. _domKey is a stable identity that survives the temp-id → real-id
    // swap on the network round trip — see app.js's own comment for why that
    // specifically fixes the "adding a meal collapses/glitches the journal"
    // bug: without it, every reconciled log looked like a brand-new item to
    // reconcileList.
    getId: (item) => item.id,
    extraClass: (item) =>
      item.kind === "divider"
        ? "is-divider"
        : [item.log.id === highlightId ? "journal-card-new" : "", item.log._pending ? "journal-card-pending" : ""]
            .filter(Boolean)
            .join(" "),
    buildHtml: (item) => {
      if (item.kind === "divider") return dayPartDividerHtml(item.part);
      const log = item.log;
      const thumbUrl = getThumbnailUrl?.(log.id);
      const media = journalMediaHtml(log, thumbUrl);
      const badgeIcon = !thumbUrl && JOURNAL_BADGE_ICONS[log.source];
      const badge = badgeIcon ? `<span class="journal-card-badge" aria-hidden="true">${badgeIcon}</span>` : "";
      const time = new Date(log.logged_at).toLocaleTimeString(getLocale(), { hour: "numeric", minute: "2-digit" });
      const pendingDot = log._pending
        ? `<span class="pending-sync-dot" role="img" aria-label="${t("sync.pendingLabel")}" title="${t("sync.pendingLabel")}"></span>`
        : "";
      return `
        <div class="journal-card-swipe-actions" aria-hidden="${log._pending ? "true" : "false"}">
          <button type="button" class="journal-swipe-btn journal-swipe-save" data-action="save-favorite" aria-label="${t("saved.saveAction")}">
            ${JOURNAL_FAVORITE_ICON}
            <span>${escapeHtml(t("dashboard.swipeSave"))}</span>
          </button>
          <button type="button" class="journal-swipe-btn journal-swipe-delete" data-action="swipe-delete" aria-label="${t("common.delete")}">
            ${JOURNAL_DELETE_ICON}
            <span>${escapeHtml(t("common.delete"))}</span>
          </button>
        </div>
        <div class="journal-card-content">
          <div class="journal-card-media">${media}${badge}</div>
          <div class="journal-card-body">
            <div class="journal-card-top">
              <span class="journal-card-name">${escapeHtml(log.food_name)}${pendingDot}</span>
              <span class="journal-card-time">${escapeHtml(time)}</span>
            </div>
            ${journalCalorieRowHtml(log.calories)}
            <div class="journal-card-macros">
              ${workoutTagBadge(log.workout_tag)}
              ${journalMacroChipsHtml(log)}
            </div>
          </div>
        </div>
      `;
    },
  });

  // Today's Journal is a fixed-height, internally-scrolling list (see
  // .journal-scroll in style.css), so an edited log can easily sit outside
  // the currently-scrolled-to position and still needs to be visible to the
  // user who just changed it. A brand-new log almost always lands at index 0
  // (the list is newest-first) and is already in view, but an EDIT can touch
  // any row, including one well down a long day. `.journal-card-new` (set via
  // extraClass above whenever the log's id matches highlightId) is used
  // instead of re-deriving the row from `highlightId` directly, since a
  // freshly-reconciled card's own `data-id` is its `_domKey` (see getId
  // above), not necessarily `highlightId` itself.
  if (highlightId != null) {
    list.querySelector(".journal-card-new")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  updateJournalScrollFade(list);
}

// ---------------------------------------------------------------------------
// The Journal's empty state — the single most-viewed state in the app, since
// every user lands on it every morning before anything is logged.
//
// One warm sentence, and deliberately nothing else.
//
// It has been two other things. First "No food logged yet today — tap the +
// button to start": an instruction pointing at a control on the far side of
// the screen, which is the one thing an empty screen should never be. Then a
// tappable "your usual" suggestion card, built from the same ranking behind
// the Saved tab's Ready Now shelf — which failed for a reason worth writing
// down: it borrowed the logged-food card's own anatomy so that it would read
// as a preview of the row it would become, and instead it read as a row that
// already existed. Nothing on it said "this is a proposal, not something you
// ate", and once a card in a list of eaten food is ambiguous about whether
// it IS eaten food, no amount of eyebrow copy rescues it.
//
// That mechanism was not wrong, only misplaced: it still lives on the Saved
// tab, where a shelf headed "Ready now" sits above a library of saved meals
// and nothing around it could be mistaken for history. Rebuilding a
// half-explained second copy of it here was the mistake.
//
// So this state does nothing. It is one line that reads well, shifts with the
// time of day, and gets out of the way — which is all an empty journal owes
// anyone at eight in the morning.
// ---------------------------------------------------------------------------
// 64px. Big enough to be the composition's anchor rather than a bullet point
// beside the text, small enough that it never competes with the calorie ring
// further up the same screen.
const JOURNAL_EMPTY_MARK_SIZE = 64;

function renderJournalEmpty() {
  // Injected once, not on every render: the glyph never changes (it is the
  // no-macros case by definition) and #log-empty is a static node that
  // survives every reconcile, so rewriting it each time would be pure churn.
  const mark = el("journal-empty-mark");
  if (!mark.firstChild) mark.innerHTML = macroMarkSvg({}, JOURNAL_EMPTY_MARK_SIZE);

  // Same 12/18 boundaries as journalDayPart and setGreeting — one definition
  // of "what part of the day is it" per app, so the header, the dividers and
  // this line can never disagree.
  const hour = new Date().getHours();
  el("journal-empty-line").textContent = t(
    hour < 12 ? "dashboard.emptyLineMorning" : hour < 18 ? "dashboard.emptyLineDay" : "dashboard.emptyLineEvening"
  );
  // The second level of the hierarchy, and deliberately constant: the
  // headline above carries the warmth and the time of day, this one just
  // explains what the space is for. It stays descriptive; the instruction
  // lives in the two buttons under it (#journal-empty-actions), which are a
  // way forward rather than a nag — see index.html's comment on them.
  el("journal-empty-sub").textContent = t("dashboard.emptySub");
}

// Toggles the bottom fade cue (see .journal-scroll.has-more-below in
// style.css) on or off based on real, live scroll geometry — present only
// while there's actual overflow content below the current scroll position,
// gone once scrolled to the very bottom (nothing left to hint at) or if the
// whole list is short enough to never scroll at all. Called after every
// render (content height can change) and, once per list via the listener
// wired below, on every scroll (position changes without content changing).
function journalContentHeight(list) {
  // The list's true resting content height, measured the only way that is
  // immune to BOTH hazards this has now been bitten by.
  //
  // Hazard one: transforms. Every .journal-card plays a `journal-card-in`
  // entrance (translateY(16px) scale(0.97)) and this runs synchronously right
  // after reconcileList, at frame 0. `scrollHeight` is computed over the
  // PAINTED extent, so a card translated 16px down reports ~16px of scrollable
  // overflow that does not exist — measured directly: a single-card list read
  // scrollHeight 142 against clientHeight 127.
  //
  // Hazard two: summing. The previous version added up every row's
  // offsetHeight plus one row-gap each, which is a re-derivation of something
  // the browser already knows, and it drifted the moment the list's
  // composition changed. It counted the hidden #log-empty <li> as a row
  // (contributing a phantom 10px gap, because the filter excluding it matched
  // a class name that had since been renamed), and it never counted the
  // day-part dividers' own margins at all. Net result on a one-card day:
  // 135 measured against a real 127, so `has-more-below` latched on and the
  // only card sat permanently dissolved into a fade with nothing under it —
  // which is exactly the "empty block beneath it / looks clipped" report.
  //
  // offsetTop is layout-only (transform-immune) and already accounts for
  // gaps, margins and anything else that separates rows, so the distance from
  // the first row's top to the last row's bottom IS the content height, with
  // no summation to get wrong. Both rows share an offsetParent, so the
  // difference is correct without caring which ancestor that is.
  const rows = journalRows(list);
  if (!rows.length) return 0;
  const first = rows[0];
  const last = rows[rows.length - 1];
  return last.offsetTop + last.offsetHeight - first.offsetTop;
}

// Real, laid-out rows only. `hidden` is what excludes #log-empty when the day
// has entries (and every card when it does not) — an attribute check rather
// than a class-name check on purpose: the class-name version broke silently
// when that element was renamed, and a display:none row contributes nothing
// to layout by definition, so this can never drift the same way again.
function journalRows(list) {
  return Array.from(list.children).filter((n) => n.tagName === "LI" && !n.hidden && n.offsetParent !== null);
}

function updateJournalScrollFade(list) {
  const contentHeight = journalContentHeight(list);
  const hasOverflow = contentHeight - list.clientHeight > 1;
  // Against contentHeight, not scrollHeight — same transform hazard as above,
  // and this is the comparison that decides whether the bottom fade is still
  // earning its place once the user has scrolled.
  const atBottom = list.scrollTop + list.clientHeight >= contentHeight - 1;
  list.classList.toggle("has-more-below", hasOverflow && !atBottom);
  // The symmetric half: once scrolled away from the top, the first visible
  // card is cut by the container's edge exactly as the last one was. Fading
  // both ends is what makes an internal scroller read as a window onto a
  // longer list rather than as content that has been chopped.
  list.classList.toggle("has-more-above", hasOverflow && list.scrollTop > 1);

  if (!list.dataset.scrollFadeWired) {
    list.dataset.scrollFadeWired = "1";
    list.addEventListener("scroll", () => updateJournalScrollFade(list), { passive: true });
  }
}

// ---------------------------------------------------------------------------
// The Pantry list (Saved tab) — Phase 2 of the Pantry redesign.
//
// ONE renderer for both kinds of thing the Saved tab holds, where there used
// to be two (renderSavedMeals / renderCustomFoods) writing two different row
// anatomies into the same <ul> depending on which exclusive tab was active.
// Additive chips mean both kinds can now be on screen at once, so they have
// to be one component with one shape and a per-kind variation, not two
// components that were never seen together.
//
// What each card is:
//   [ macro mark ] [ name + meta ] [ kcal ] [ ... ]
// The macro mark (js/macroMark.js) replaces the identical grey fork icon every
// row used to carry — see that module for why the icon column now carries
// information. The card itself is the primary action (a saved meal logs; a
// custom food, which is a per-100g reference value and not a loggable thing,
// opens its editor), and edit/delete moved off the row entirely into the
// #pantry-item-sheet behind the "..." control — three cramped 17px icon
// buttons per row became one full-width tap target plus one 44px one.
// ---------------------------------------------------------------------------

const PANTRY_MORE_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/></svg>';

// Bookmark-with-check, the same glyph the "Your label" provenance chip uses,
// so "this number is yours, not USDA's or the AI's" stays one consistent mark
// across the ingredient rows, the scan review sheet and this list.
const CUSTOM_FOOD_GLYPH =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// `items` is the already-filtered, already-ordered mixed list app.js builds:
// each entry is { kind: "meal" | "custom", id, data }. Keeping the shaping in
// app.js (which owns the chip state and both data sources) leaves this
// function purely presentational, the same split every other list here uses.
export function renderPantryList(items, { emptyTextKey } = {}) {
  const list = el("saved-meals-list");
  const empty = el("saved-empty");

  if (!items.length) {
    empty.hidden = false;
    el("saved-empty-text").textContent = t(emptyTextKey || "saved.empty");
    list.querySelectorAll(".pantry-card").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  const pAbbr = t("dashboard.macroAbbrProtein");
  const cAbbr = t("dashboard.macroAbbrCarbs");
  const fAbbr = t("dashboard.macroAbbrFats");

  reconcileList(list, items, {
    // Band headers share the reconcile class with the cards so they take part
    // in the same ordering/diffing pass (reconcileList tracks one class), and
    // .is-band strips the card chrome back off them in CSS.
    itemClass: "pantry-card",
    // Same FLIP the journal uses. app.js's pantryOrder now holds the ranking
    // still while the user is on this screen, so what is left to move here is
    // a card being deleted, a newly saved one arriving, or a band header
    // appearing once a meal earns a time-of-day pattern. Those are real
    // changes worth seeing happen — the gap above a removed card closing, the
    // rows below easing up into it — rather than the list silently being a
    // different shape on the next frame. Transform-only, so it stays on the
    // compositor (see reconcileList's own comment).
    flip: true,
    getId: (item) => item.id,
    extraClass: (item) =>
      item.kind === "band"
        ? "is-band"
        : item.kind === "rotation"
          ? "is-rotation"
          : item.kind === "custom"
            ? "is-custom"
            : null,
    buildHtml: (item) => {
      if (item.kind === "band") return bandHeaderHtml(item);
      if (item.kind === "rotation") return rotationHtml(item);
      if (item.kind === "custom") return customFoodCardHtml(item.data, { pAbbr, cAbbr, fAbbr });
      return savedMealCardHtml(item, { pAbbr, cAbbr, fAbbr });
    },
  });
}

// A quiet rule with a name on it, not a section header — these separate runs
// of cards inside one list, so anything heavier would read as four screens
// stacked rather than one library with a shape. The count sits with the label
// because "Mornings 4" answers the question the header raises.
function bandHeaderHtml({ band, size }) {
  const label = t(`saved.band${band.charAt(0).toUpperCase()}${band.slice(1)}`);
  return `
    <span class="pantry-band" aria-label="${escapeHtml(t("saved.bandAria", { band: label, count: size }))}">
      <span class="pantry-band-label">${escapeHtml(label)}</span>
      <span class="pantry-band-count">${size}</span>
      <span class="pantry-band-rule" aria-hidden="true"></span>
    </span>
  `;
}

// The visible count is "41×" — the glyph the Discover rotation rail already
// uses, and language-neutral. The ARIA form has to be words, though, because
// it is spoken, and words mean number agreement:
//   English needs a singular ("once", not "1 times").
//   Romanian needs BOTH: "o dată" for one, and the count-linking "de" above
//   nineteen ("de 41 DE ori", but "de 5 ori") — so three forms, not two. The
//   two English plurals are deliberately identical text; the key exists so the
//   dictionaries stay in parity and the rule lives in one place.
const RO_LINKING_DE_FROM = 20;
// Picks <base>One / <base> / <base>Many for a counted phrase. English only
// needs the singular split; Romanian needs the second one too, for the
// count-linking "de" that appears from twenty upwards ("de 41 DE ori", but
// "de 5 ori"). The English One/Many entries are often identical text — the
// keys exist so both dictionaries stay in parity and the rule lives here.
function countPhraseKey(base, count) {
  if (count === 1) return `${base}One`;
  return count >= RO_LINKING_DE_FROM ? `${base}Many` : base;
}
function logCountAriaKey(count) {
  return countPhraseKey("saved.logCountAria", count);
}

// The tile slot. Phase 4 gives it a second face: a real scan photo when the
// meal was favourited from one, the generated macro mark otherwise.
//
// Both occupy the SAME 40px circle — same diameter, same centre, same column —
// so a mixed list still reads as one column of tiles rather than two kinds of
// thing. The mark is already circular by construction (three concentric arcs),
// so making the photo circular too was the cheaper unification than boxing the
// mark; see .pantry-mark.is-photo for the hairline that ties a photo to the
// card's own edge treatment.
//
// alt="" deliberately: the card's own aria-label already names the food, so
// describing the photo again would just make every row read twice.
function pantryTileHtml(meal, size = 40) {
  const photo = savedMealPhotoUrl(meal.id);
  if (photo) {
    // Deliberately NOT loading="lazy": this is a 40px image from an in-memory
    // blob URL, so there is no network to defer and nothing to save — while
    // lazy loading hands it an IntersectionObserver that can leave the tile
    // blank (observed: it never fires in a backgrounded tab) and pops the
    // image in on scroll. decoding="async" is kept; that only says "do not
    // block paint on the decode", which is all that is wanted here.
    return `<span class="pantry-mark is-photo"><img src="${escapeHtml(photo)}" alt="" decoding="async"></span>`;
  }
  return `<span class="pantry-mark">${macroMarkSvg(meal, size)}</span>`;
}

// The month's rotation — the one moment in this redesign that is reflective
// rather than functional, and the only thing on the Saved tab that looks back.
//
// It closes the list instead of opening it, carries no eyebrow label and no
// heading (the month leads the sentence instead, which says what this is
// without a chrome row saying it), and states a fact in the past tense.
// Deliberately not a ranking: nothing is numbered, nothing is "top", nothing
// is compared against anything else — one meal is named because it is the one
// that carried the month, which is a thing that happened, not a placing.
//
// The face is the same tile system Phases 2 and 4 built, just larger: the real
// photo of the meal that carried the month when there is one, its macro mark
// when there is not. That is what makes this feel like a moment rather than a
// stat line — it shows the food, not a figure.
function rotationHtml({ rotation, topMeal }) {
  // No capitalisation fix-up here on purpose. The month never starts the
  // sentence in either language ("In August you leaned on…", "În august
  // te-ai bazat pe…"), so toLocaleDateString's own output is already correct
  // for each: English capitalises month names everywhere, Romanian does not.
  // Forcing an initial capital would produce the wrong "În August".
  const monthName = new Date(rotation.year, rotation.monthIndex, 1).toLocaleDateString(getLocale(), { month: "long" });
  return `
    <span class="pantry-rotation">
      <span class="pantry-rotation-face">${pantryTileHtml(topMeal, 56)}</span>
      <span class="pantry-rotation-text">
        <span class="pantry-rotation-lead">${escapeHtml(t("saved.rotationLead", { month: monthName, count: rotation.mealCount }))}</span>
        <span class="pantry-rotation-sub">${escapeHtml(t(countPhraseKey("saved.rotationTop", rotation.topCount), { name: topMeal.name, count: rotation.topCount }))}</span>
      </span>
    </span>
  `;
}

function savedMealCardHtml(item, { pAbbr, cAbbr, fAbbr }) {
  const { data: meal, count = 0, wear = 0 } = item;
  const servings = meal.servings > 0 ? meal.servings : 1;
  // A multi-serving recipe reads as a much bigger meal than it is, because
  // the stored snapshot is the whole batch — so the per-serving figure is
  // spelled out, and tapping the card logs ONE serving (see app.js).
  const servingsCaption =
    servings > 1
      ? `<span class="pantry-tag">${escapeHtml(
          t("saved.servingsCaption", { servings, perServing: Math.round(meal.calories / servings) }),
        )}</span>`
      : "";
  const baseAria = servings > 1 ? t("saved.logOneServingAria", { name: meal.name }) : t("suggestions.logFoodBtn", { name: meal.name });
  // The count has to be IN the label, not just in the markup: this button
  // carries an explicit aria-label, which replaces its inner text wholesale,
  // so a screen-reader user would otherwise never hear the number that the
  // wear tint is standing in for visually.
  const aria = count > 0 ? `${baseAria}. ${t(logCountAriaKey(count), { count })}` : baseAria;
  // Reported as a plain number, never a rank or a score — and always present
  // whenever the tint is, so the tier is never carried by colour alone.
  const countHtml = count > 0 ? `<span class="pantry-count">${count}\u00d7</span>` : "";
  return `
    <button type="button" class="pantry-card-hit" data-action="log-saved" data-wear="${wear}" aria-label="${escapeHtml(aria)}">
      ${pantryTileHtml(meal)}
      <span class="pantry-body">
        <span class="pantry-name">${escapeHtml(meal.name)}</span>
        <span class="pantry-meta">${Math.round(meal.weight_g)}g &middot; ${pAbbr}${Math.round(meal.protein)} ${cAbbr}${Math.round(meal.carbs)} ${fAbbr}${Math.round(meal.fats)}</span>
        ${servingsCaption}
      </span>
      <span class="pantry-right">
        <span class="pantry-cal">${Math.round(meal.calories)}<span class="pantry-cal-unit">kcal</span></span>
        ${countHtml}
      </span>
    </button>
    <button type="button" class="pantry-more" data-action="pantry-more" aria-label="${escapeHtml(t("saved.moreActionsAria", { name: meal.name }))}">${PANTRY_MORE_ICON}</button>
  `;
}

function customFoodCardHtml(food, { pAbbr, cAbbr, fAbbr }) {
  return `
    <button type="button" class="pantry-card-hit" data-action="edit-custom" aria-label="${escapeHtml(t("customFoods.editAria", { name: food.display_name }))}">
      <span class="pantry-mark">${macroMarkSvg({ protein: food.protein_per_100g, carbs: food.carbs_per_100g, fats: food.fats_per_100g })}</span>
      <span class="pantry-body">
        <span class="pantry-name">${escapeHtml(food.display_name)}</span>
        <span class="pantry-meta">${t("customFoods.per100g")} &middot; ${pAbbr}${Math.round(food.protein_per_100g)} ${cAbbr}${Math.round(food.carbs_per_100g)} ${fAbbr}${Math.round(food.fats_per_100g)}</span>
        <span class="pantry-tag pantry-tag-custom"><span class="pantry-tag-glyph" aria-hidden="true">${CUSTOM_FOOD_GLYPH}</span>${t("scan.trustYourLabel")}</span>
      </span>
      <span class="pantry-right">
        <span class="pantry-cal">${Math.round(food.calories_per_100g)}<span class="pantry-cal-unit">kcal</span></span>
      </span>
    </button>
    <button type="button" class="pantry-more" data-action="pantry-more" aria-label="${escapeHtml(t("saved.moreActionsAria", { name: food.display_name }))}">${PANTRY_MORE_ICON}</button>
  `;
}

const PDF_ARCHIVE_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M7 3.5h7l4 4V20a1 1 0 01-1 1H7a1 1 0 01-1-1V4.5a1 1 0 011-1z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.5 12.5h5M9.5 16h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const PDF_ARCHIVE_SHARE_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><circle cx="18" cy="5" r="2.3" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="12" r="2.3" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="19" r="2.3" stroke="currentColor" stroke-width="1.6"/><path d="M8.1 10.8l7.8-4.4M8.1 13.2l7.8 4.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
// Download, not "open in a new tab" (a plain external-link glyph used to sit
// here) — see app.js's downloadArchivedReport for why viewing the PDF inline
// via a blob: URL doesn't work in this app: it inherits this page's own
// strict CSP, which blocks the browser's built-in PDF viewer's own inline
// styles and collapses it to an unusable sliver. A real download sidesteps
// that entirely.
const PDF_ARCHIVE_DOWNLOAD_ICON =
  '<svg viewBox="0 0 24 24" fill="none"><path d="M12 4v11m0 0l-4-4m4 4l4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

// Human-readable file size for the archive list/usage hint below — no
// existing helper for this anywhere else in the app (nothing else surfaces a
// byte count to the user).
export function formatFileSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// PDF Archive sheet (see pdfArchiveStore.js) — one row per on-device saved
// report. Share is only rendered when the browser actually supports sharing
// a file (feature-detected here, not just in app.js's click handler) — not
// because the fallback is bad (Download always works), just so the button
// set matches what each browser can actually do. See app.js's
// shareArchivedReport for the Download fallback on browsers where
// canShare({files}) specifically (not just navigator.share) is unsupported.
export function renderPdfArchive(entries) {
  const list = el("pdf-archive-list");
  const empty = el("pdf-archive-empty");

  if (!entries.length) {
    empty.hidden = false;
    list.querySelectorAll(".log-item").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  const canShareFiles = typeof navigator.canShare === "function";
  const rangeLabelKey = (days) => (days === 2 ? "export.range2days" : days === 3 ? "export.range3days" : "export.rangeAll");

  reconcileList(list, entries, {
    getId: (r) => r.id,
    buildHtml: (r) => {
      const date = new Date(r.createdAt).toLocaleDateString(getLocale(), { year: "numeric", month: "short", day: "numeric" });
      const meta = `${date} · ${t(rangeLabelKey(r.days))} · ${formatFileSize(r.sizeBytes)}`;
      return `
      <div class="log-item-icon history-item-icon">${PDF_ARCHIVE_ICON}</div>
      <div class="log-item-body">
        <div class="log-item-name">${escapeHtml(r.filename)}</div>
        <div class="log-item-meta">${escapeHtml(meta)}</div>
      </div>
      <div class="log-item-actions">
        ${canShareFiles ? `<button data-action="share-report" aria-label="${t("pdfArchive.share")}">${PDF_ARCHIVE_SHARE_ICON}</button>` : ""}
        <button data-action="download-report" aria-label="${t("pdfArchive.download")}">${PDF_ARCHIVE_DOWNLOAD_ICON}</button>
        <button data-action="delete-report" aria-label="${t("common.delete")}">${JOURNAL_DELETE_ICON}</button>
      </div>
    `;
    },
  });
}

// Recipe builder (app.js's "+ Recipe" flow) — a checkable list of the
// user's existing saved meals/products, so a few of them can be combined
// into one new saved meal. `selectedIds` is a Set the caller owns; this just
// renders the checked state, app.js's own change listener updates the Set
// and calls this again to reflect it (same "re-render from state" pattern
// as everywhere else, not a form the DOM state can drift out of sync with).
export function renderRecipeIngredientList(savedMeals, selectedIds) {
  const list = el("recipe-ingredient-list");
  const empty = el("recipe-ingredient-empty");

  if (!savedMeals.length) {
    empty.hidden = false;
    list.querySelectorAll(".recipe-ingredient-item").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  reconcileList(list, savedMeals, {
    getId: (meal) => meal.id,
    itemClass: "recipe-ingredient-item",
    extraClass: () => "log-item",
    buildHtml: (meal) => `
      <label class="recipe-ingredient-checkbox">
        <input type="checkbox" data-id="${meal.id}" ${selectedIds.has(meal.id) ? "checked" : ""} />
      </label>
      <div class="log-item-body">
        <div class="log-item-name">${escapeHtml(meal.name)}</div>
        <div class="log-item-meta">${Math.round(meal.weight_g)}g · ${Math.round(meal.calories)} kcal</div>
      </div>
    `,
  });
}

// The Daily History "edit a past day" sheet's entry list — the plain
// .log-item row anatomy (icon / name+macros / calorie figure), not Today's
// Journal's bigger photo card (renderJournal above) — edit/delete only, no
// favorite-bookmark action (out of scope for backdating a forgotten entry —
// see app.js's day-detail-sheet handler).
// `highlightId` (optional): same purpose as renderJournal's own param below
// — the id of whichever log a caller wants to call out as "just added".
export function renderDayDetailList(logs, highlightId) {
  const list = el("day-detail-list");
  const empty = el("day-detail-empty");

  if (!logs.length) {
    empty.hidden = false;
    list.querySelectorAll(".log-item").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  const pAbbr = t("dashboard.macroAbbrProtein");
  const cAbbr = t("dashboard.macroAbbrCarbs");
  const fAbbr = t("dashboard.macroAbbrFats");

  reconcileList(list, logs, {
    // _domKey (app.js's insertOptimisticLog/reconcileLog) is a stable id
    // that survives the temp-id → real-id swap on the network round trip —
    // same fix renderJournal above already needed for the exact same
    // symptom ("adding a meal collapses/glitches the list"). Without it,
    // backdating a meal from this sheet (Daily History → day-detail → +Add
    // / +From Saved) looked fine on the optimistic insert, then a moment
    // later — once the real server id arrived — reconcileList couldn't
    // match the reconciled log back to the node it just animated in, so it
    // deleted that node and created a brand-new one in its place, replaying
    // the entrance animation a second time right after the first (the
    // "double animation" this was built to fix). Falls back to the plain id
    // for logs that never went through that optimistic path (e.g. this
    // day's list as first loaded from the server).
    getId: (log) => log._domKey || log.id,
    // `.log-item-new` (style.css) is the plain-.log-item counterpart of
    // renderJournal's `.journal-card-new` above — same one-shot "just
    // added" highlight pulse, sized for this sheet's compact row instead of
    // the bigger journal card.
    extraClass: (log) => (log.id === highlightId ? "log-item-new" : ""),
    buildHtml: (log) => `
      <div class="log-item-icon">${FOOD_ICON}</div>
      <div class="log-item-body">
        <div class="log-item-name">${escapeHtml(log.food_name)}</div>
        <div class="log-item-meta">${workoutTagBadge(log.workout_tag)}${Math.round(log.weight_g)}g · ${pAbbr}${Math.round(log.protein)} ${cAbbr}${Math.round(log.carbs)} ${fAbbr}${Math.round(log.fats)}</div>
      </div>
      <div class="log-item-cal">${Math.round(log.calories)}</div>
      <div class="log-item-actions">
        <button data-action="edit" aria-label="${t("common.edit")}"><svg viewBox="0 0 24 24" fill="none"><path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></button>
        <button data-action="delete" aria-label="${t("common.delete")}"><svg viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
      </div>
    `,
  });
}

// The Daily History day-detail sheet's own totals bar (#day-detail-cal and
// its three siblings) — a backdated add/edit/delete used to leave this sheet
// showing only a bare item list with no running total anywhere, so there was
// no way to tell "did my numbers actually move" without closing the sheet
// and finding this day's row back in Daily History. Reuses computeDailyTotals
// (same helper renderDashboard uses for today) and the same animateNumber
// ticker every other stat in the app settles with, instead of a flat instant
// overwrite.
export function renderDayDetailTotals(logs) {
  const totals = computeDailyTotals(logs);
  animateNumber("day-detail-cal", totals.calories);
  animateNumber("day-detail-protein", totals.protein, (n) => `${Math.round(n)}g`);
  animateNumber("day-detail-carbs", totals.carbs, (n) => `${Math.round(n)}g`);
  animateNumber("day-detail-fats", totals.fats, (n) => `${Math.round(n)}g`);
}

// The Daily History "From Saved" picker (#day-detail-saved-sheet) — same
// .log-item anatomy as renderDayDetailList above, but no
// per-row action buttons: the whole row is the tap target (see
// .day-detail-saved-item:active in style.css), since there's exactly one
// thing a row here can do — log itself into the date named by the sheet's
// own date-context-pill (app.js owns that click handling; this only builds
// the list markup, same division as every other render* function here).
export function renderDaySavedPickerList(meals) {
  const list = el("day-detail-saved-list");
  const empty = el("day-detail-saved-empty");

  if (!meals.length) {
    empty.hidden = false;
    list.querySelectorAll(".log-item").forEach((n) => n.remove());
    return;
  }
  empty.hidden = true;

  const pAbbr = t("dashboard.macroAbbrProtein");
  const cAbbr = t("dashboard.macroAbbrCarbs");
  const fAbbr = t("dashboard.macroAbbrFats");

  reconcileList(list, meals, {
    getId: (meal) => meal.id,
    extraClass: () => "day-detail-saved-item",
    buildHtml: (meal) => {
      const servings = meal.servings > 0 ? meal.servings : 1;
      const servingsCaption =
        servings > 1
          ? `<div class="log-item-meta log-item-servings">${escapeHtml(
              t("saved.servingsCaption", { servings, perServing: Math.round(meal.calories / servings) }),
            )}</div>`
          : "";
      return `
      <div class="log-item-icon">${FOOD_ICON}</div>
      <div class="log-item-body">
        <div class="log-item-name">${escapeHtml(meal.name)}</div>
        <div class="log-item-meta">${Math.round(meal.weight_g)}g · ${pAbbr}${Math.round(meal.protein)} ${cAbbr}${Math.round(meal.carbs)} ${fAbbr}${Math.round(meal.fats)}</div>
        ${servingsCaption}
      </div>
      <div class="log-item-cal">${Math.round(meal.calories)}</div>
    `;
    },
  });
}

// Plays the "removing" exit transition on a list item before it's actually
// deleted from the server, instead of it just vanishing when the list
// re-renders — resolves once the animation has had time to play out.
// `className` defaults to "removing" (the compact .log-item lists — saved
// meals, day detail, water, ...); Today's Journal passes "exiting" for its
// own taller .journal-card exit treatment (see .journal-card.exiting in
// style.css) since it needs a distinct animation, not because the mechanism
// itself differs. Resolves on the row's own `transitionend` — not a fixed
// delay — so the caller's next step (removing the DOM node / syncing state)
// starts the instant the animation actually finishes, never before it visibly
// completes and never waiting longer than it needs to; `timeoutMs` is a
// safety net only (prefers-reduced-motion, or any other reason a transition
// might not fire), never the normal path. Resolves with the animated node
// itself (or null if it was already gone) so a caller doing its own surgical
// `node.remove()` afterward — see deleteJournalEntry in app.js — doesn't need
// a second DOM query to re-find it.
export function animateItemRemoval(listId, itemId, { className = "removing", timeoutMs = 260, transitionProperty = null, snapHeight = false } = {}) {
  const list = el(listId);
  // Matches on data-id alone, not a specific item class — reused by every
  // list this way (saved meals, day detail, Today's Journal, ...).
  const item = [...list.children].find((node) => node.dataset.id === itemId);
  if (!item) return Promise.resolve(null);
  // Clears any inline transform/transition reconcileList's FLIP step (above)
  // may have left on this exact node from a still-in-flight glide triggered
  // by an earlier, different deletion — those are set as inline styles
  // (higher specificity than any class), so left in place they'd silently
  // override this class's own `transform` (e.g. .journal-card.exiting's
  // scale-down) instead of letting it apply.
  item.style.transform = "";
  item.style.transition = "";
  // `snapHeight` (Today's Journal — see .journal-card.exiting in style.css):
  // that class's own `max-height` starts from a generous fixed 240px (needed
  // so max-height has a real number to transition FROM at all — see that
  // class's own comment), but a normal one-line card only renders ~84px
  // tall. Letting the CSS transition animate 240px → 0 unmodified meant the
  // first chunk of the transition (240 down to the card's real height) had
  // no visible effect at all — the box is still sized by its actual content,
  // not the still-oversized max-height cap — so opacity/scale visibly
  // finished fading while the layout hadn't moved yet, then the row's real
  // height collapse (and the resulting slide-up of every card below it)
  // happened abruptly in whatever time was left. That's the reported
  // "stutter"/"staircase" double-motion. Snapping max-height to the card's
  // own measured height right before the transition starts — then forcing a
  // layout flush so the browser treats that as the real starting value, not
  // the class's oversized one — makes the height collapse begin on frame
  // one, in step with the fade, instead of lagging behind it.
  if (snapHeight) {
    item.style.maxHeight = `${item.offsetHeight}px`;
    item.offsetHeight; // eslint-disable-line no-unused-expressions -- force the layout flush above to commit before the class below changes the target value
  }
  item.classList.add(className);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      item.removeEventListener("transitionend", onTransitionEnd);
      clearTimeout(fallback);
      resolve(item);
    };
    // A row can be transitioning several properties at once (opacity,
    // transform, max-height, ...), each dispatching its own transitionend —
    // `transitionProperty`, when given, waits specifically for the named one
    // instead of resolving on whichever fires first. Today's Journal passes
    // "max-height" (see .journal-card.exiting in style.css): that's the
    // property that actually governs when the row's layout box — and so the
    // gap it leaves for siblings to close into — has genuinely finished
    // collapsing, not just when it became invisible. Every property on that
    // class now shares identical duration/easing/delay, so in practice they
    // all fire in the same frame regardless — this just removes any
    // ambiguity about which one JS is synced to. Left unset (default) for
    // callers that don't need that precision (the compact .log-item lists),
    // which just resolve on the row's own first transitionend, from any
    // property, same as before.
    const onTransitionEnd = (e) => {
      if (e.target !== item) return;
      if (transitionProperty && e.propertyName !== transitionProperty) return;
      finish();
    };
    item.addEventListener("transitionend", onTransitionEnd);
    const fallback = setTimeout(finish, timeoutMs);
  });
}

// Every .sheet-overlay in index.html that carries a .sheet-handle — kept in
// sync with the DOM by hand (there's no build step to derive this list
// automatically). This is the single list that drives BOTH the no-scroll
// bookkeeping in closeSheet() AND universal swipe-to-dismiss in
// initSheetDragToDismiss() below, so a sheet left off here silently loses
// both: it stays draggable-less (no drag-down-to-close) and, if it's the
// last one open, can leave #app stuck in its no-scroll lock.
const SHEET_IDS = [
  "add-sheet",
  "scan-sheet",
  "manual-sheet",
  "meal-suggester-sheet",
  "fasting-sheet",
  "settings-sheet",
  "water-sheet",
  "ai-coach-sheet",
  "weekly-recap-sheet",
  "measurement-sheet",
  "end-day-sheet",
  "day-detail-sheet",
  "save-favorite-choice-sheet",
  "pantry-item-sheet",
  "calculator-sheet",
  "recipe-sheet",
  "recipe-detail-sheet",
  "workout-plan-detail-sheet",
  "exercise-detail-sheet",
  "milestone-detail-sheet",
  "progress-detail-sheet",
  "card-info-sheet-overlay",
  "trust-info-sheet-overlay",
  "pantry-info-sheet-overlay",
  "reset-progress-sheet",
  "delete-account-sheet",
  "legal-sheet",
  "routine-picker-sheet",
  "routine-editor-sheet",
  // Phase 1.4 — the Weekly Plan Builder's fullscreen view became these two
  // sheets. A sheet missing from this list still opens and still locks scroll,
  // but is invisible to the "is anything still open?" check below, so another
  // sheet closing on top of it would unlock the page underneath while it is
  // very much still showing.
  "plan-day-sheet",
  "routines-sheet",
  "cardio-sheet",
  // Found missing 2026-11-15 by diffing this list against every
  // .sheet-overlay id in index.html — exactly the failure the comment above
  // describes. The first three carry a .sheet-handle and had no
  // drag-to-dismiss; all four were invisible to closeSheet()'s "is anything
  // still open?" check and to closeAllSheets(), so one left open at sign-out
  // stayed on screen over the auth form. cook-mode-sheet has no handle, which
  // initSheetDragToDismiss() already skips.
  "custom-food-sheet",
  "day-detail-saved-sheet",
  "pdf-archive-sheet",
  "cook-mode-sheet",
];

// Scroll lock on #app (the app's own scroll container — see its CSS comment)
// backing openSheet()/closeSheet() below. Guarded against double-lock/
// double-unlock (not a bare classList toggle) specifically for sheet
// stacking (day-detail-sheet → edit → manual-sheet, or the calculator
// opening on top of Settings): a second openSheet() while one is already
// open must be a no-op, same as before. Unlike the old body-level version of
// this lock, no scroll-offset save/restore is needed — toggling `overflow`
// on a plain nested scroller (unlike the document root) freezes/resumes it
// at whatever scrollTop it already had, so #app simply stays put on its own.
export function lockAppScroll() {
  el("app").classList.add("no-scroll");
}
export function unlockAppScroll() {
  el("app").classList.remove("no-scroll");
}

// Tracks which sheets are currently open, in open order — lets openSheet/
// closeSheet below know when a sheet is stacking on top of an already-open
// one (Settings → Calculator/Reset Progress/Delete Account/legal docs,
// day-detail-sheet → edit → manual-sheet) so the covered sheet underneath
// can stop paying to composite its own backdrop-filter blur while it's
// fully hidden behind the new one's own full-viewport scrim — see
// ".sheet-overlay.sheet-covered" in style.css for the actual perf payoff.
let sheetStack = [];

function setSheetCovered(id, covered) {
  const overlay = document.getElementById(id);
  if (overlay) overlay.classList.toggle("sheet-covered", covered);
}

export function openSheet(id) {
  const overlay = el(id);
  // Always start from a clean slate, regardless of how initSheetDragToDismiss()
  // (below) may have left this sheet's inline styles from a previous drag —
  // otherwise a leftover inline transform/animation:none from an earlier
  // snap-back or close could silently break this sheet's next entrance.
  const sheet = overlay.querySelector(".sheet");
  if (sheet) {
    sheet.style.transform = "";
    sheet.style.transition = "";
    sheet.style.animation = "";
  }
  overlay.style.opacity = "";
  overlay.style.transition = "";
  overlay.hidden = false;
  // Every sheet shares the same z-index (see .sheet-overlay in style.css) —
  // stacking is otherwise just DOM order, which was never a problem until a
  // sheet could open *on top of* an already-open one (day-detail-sheet →
  // edit → manual-sheet). Moving the just-opened one to the very end of
  // <body> guarantees it paints above every other sheet regardless of where
  // it lives in the markup, without needing per-sheet z-index bookkeeping.
  // Guarded, not a bare unconditional call: appendChild on a node that's
  // ALREADY the last child is a genuine no-op (browsers special-case it),
  // but most sheets — settings-sheet included, which has six more sheets
  // after it in index.html's own markup order — are NOT already last, so an
  // unconditional call silently detaches and reinserts the node on every
  // single open. That's a real synchronous DOM mutation landing in the same
  // task as unhiding the overlay, right as its CSS entrance animation needs
  // to compute its first frame — exactly the kind of avoidable work the
  // "occasional stutter right at the start" symptom pointed at. Still safe
  // to move when actually needed for a plain markup sheet: this never
  // recreates the node, so event listeners already attached to it (including
  // initSheetDragToDismiss's) stay attached either way.
  //
  // #ai-coach-sheet is the one exception, and is deliberately never moved:
  // it hosts <model-viewer> (js/ollie3d.js's PetController), a custom
  // element with a real WebGL render loop and animation-mixer tied to its
  // connectedCallback/disconnectedCallback lifecycle. appendChild-ing an
  // already-connected custom element out of and back into the document
  // fires exactly that disconnect/reconnect cycle — unlike a plain <div>,
  // this is NOT a no-op for model-viewer: verified directly in
  // @google/model-viewer's own source that disconnectedCallback calls
  // `renderer.unregisterScene(scene)`, which — since this page only ever has
  // one <model-viewer> instance — stops the shared, singleton Three.js
  // renderer's `setAnimationLoop` entirely and rips its shared WebGL canvas
  // out of the DOM; connectedCallback's matching `registerScene` restarts
  // both, but that stop/restart hitting mid-flight during a one-shot
  // reaction clip is what froze Ollie on whatever frame he was on and lost
  // the 'finished' event, since the mixer that would have dispatched it just
  // got torn down. That in turn left `isAnimating` stuck true — silently
  // dropping every reaction AND its speech bubble on every later poke/greet
  // until a full page reload. Since this sheet is opened directly (never
  // stacked on top of another already-open sheet), it doesn't need the
  // reorder-to-top-of-body trick anyway — style.css gives #ai-coach-sheet its
  // own z-index above the shared .sheet-overlay one instead, so it still
  // always paints above any other sheet without ever touching its DOM
  // position.
  if (id !== "ai-coach-sheet" && document.body.lastElementChild !== overlay) {
    document.body.appendChild(overlay);
  }
  // Cover whatever was previously on top of the stack, if anything — done
  // BEFORE lockAppScroll()/this sheet's own entrance animation gets its
  // first frame, so the browser never has to composite two stacked
  // backdrop-filter blurs (this sheet's + the one underneath's) even for
  // one frame.
  const previousTop = sheetStack[sheetStack.length - 1];
  if (previousTop && previousTop !== id) setSheetCovered(previousTop, true);
  sheetStack = sheetStack.filter((sid) => sid !== id);
  sheetStack.push(id);
  lockAppScroll();
}
export function closeSheet(id) {
  el(id).hidden = true;
  setSheetCovered(id, false);
  sheetStack = sheetStack.filter((sid) => sid !== id);
  // Uncover whatever's now back on top, if this sheet was stacked on
  // something else.
  const newTop = sheetStack[sheetStack.length - 1];
  if (newTop) setSheetCovered(newTop, false);
  // `el(sid)?.hidden !== false` rather than `el(sid).hidden`: same defensiveness
  // as showToast above, and for the same reason — a cache-first service worker
  // can serve markup and script from either side of a deploy, so a sheet added
  // to this list in the same release as its markup can be absent from the DOM
  // a user is actually running. A missing element should count as "not open",
  // not throw out of closeSheet() and leave the page scroll-locked for good.
  if (SHEET_IDS.every((sid) => el(sid)?.hidden !== false)) {
    unlockAppScroll();
  }
}

// Drag-down-to-dismiss — grab the small pill handle at the top of any sheet
// and drag down; past the threshold (distance or a fast enough flick) it
// closes, otherwise it snaps back. Deliberately scoped to just the handle
// (not the whole sheet) so it can never hijack scrolling a list inside the
// sheet or interfere with tapping any of its buttons — only that one small
// fixed area starts a drag. Pointer Events (not touch/mouse separately) so
// this works the same on mobile touch and desktop mouse. Only ever animates
// `transform`/`opacity`, so it's cheap and stays off the main thread's paint
// path beyond simple compositing; already covered by the global
// prefers-reduced-motion override (near the top of style.css) since that
// forces every transition/animation duration to ~0.
const DRAG_CLOSE_THRESHOLD_PX = 90;
const DRAG_CLOSE_VELOCITY_PX_MS = 0.5; // a fast flick commits even under the distance threshold
const DRAG_SETTLE_MS = 280;

export function initSheetDragToDismiss() {
  SHEET_IDS.forEach(wireSheetDrag);
}

// A sheet rendered by a React island (src/components/Sheet.tsx) is not in the
// DOM when the boot-time wiring above runs. Registering it puts it in
// SHEET_IDS — so closeAllSheets() closes it at sign-out and the scroll lock
// counts it — and gives it the same drag-to-dismiss as every static sheet.
export function registerSheet(id) {
  if (!SHEET_IDS.includes(id)) SHEET_IDS.push(id);
  wireSheetDrag(id);
}

export function unregisterSheet(id) {
  const index = SHEET_IDS.indexOf(id);
  if (index !== -1) SHEET_IDS.splice(index, 1);
  sheetStack = sheetStack.filter((sid) => sid !== id);
}

function wireSheetDrag(id) {
  const overlay = el(id);
  const sheet = overlay?.querySelector(".sheet");
  const handle = overlay?.querySelector(".sheet-handle");
  if (!sheet || !handle) return;

  let startY = 0;
  let startTime = 0;
  let dragging = false;
  // rAF-coalesced, exactly like initTabSwipe's applyDragFrame (app.js) —
  // this handler used to write both style properties straight out of the
  // pointermove event. Touch sampling on a modern phone runs well above the
  // display's refresh rate, so several moves routinely land between two
  // painted frames, and each one was forcing its own style recalculation for
  // a value the next event overwrote before anything was ever shown. That is
  // pure wasted main-thread work on the hottest path of the gesture, and it
  // is worse here than it is for a tab swipe because the property being
  // rewritten is `opacity` on `.sheet-overlay` — a full-viewport surface
  // carrying its own `backdrop-filter: blur(4px)`, where every extra
  // invalidation drags the blur through the compositor again. Remembering
  // the latest position and applying it once per frame is the same fix, in
  // the same shape, as the one the tab swipe already documents at length.
  let dragFrameId = null;
  let latestDeltaY = 0;

  // Deliberately does NOT re-check `dragging`: onPointerUp clears that flag
  // before calling endDrag, and endDrag's flush below has to be able to run
  // one last time so the settle animates from where the finger actually left
  // the sheet. A stray LATER frame can't stomp the settle either, because
  // endDrag cancels the pending id before it writes anything of its own.
  const applyDragFrame = () => {
    dragFrameId = null;
    sheet.style.transform = `translateY(${latestDeltaY}px)`;
    overlay.style.opacity = String(Math.max(1 - latestDeltaY / 400, 0.4));
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    latestDeltaY = Math.max(0, e.clientY - startY); // downward only — no rubber-band the other way
    if (dragFrameId == null) dragFrameId = requestAnimationFrame(applyDragFrame);
  };

  const endDrag = (committed) => {
    // A frame requested by the last move before release can still be pending;
    // flushing it synchronously here (rather than only cancelling it) is what
    // guarantees the settle transition below starts from the sheet's real
    // current position instead of a stale one — the same race, and the same
    // fix, as settleTabSwipe's own flush in app.js.
    if (dragFrameId != null) {
      cancelAnimationFrame(dragFrameId);
      dragFrameId = null;
      applyDragFrame();
    }
    sheet.style.transition = `transform ${DRAG_SETTLE_MS}ms var(--ease)`;
    overlay.style.transition = `opacity ${DRAG_SETTLE_MS}ms var(--ease)`;
    if (committed) {
      sheet.style.transform = "translateY(100%)";
      overlay.style.opacity = "0";
      setTimeout(() => closeSheet(id), DRAG_SETTLE_MS);
    } else {
      sheet.style.transform = "translateY(0)";
      overlay.style.opacity = "1";
    }
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);

    const deltaY = Math.max(0, e.clientY - startY);
    const velocity = deltaY / Math.max(performance.now() - startTime, 1);
    endDrag(deltaY > DRAG_CLOSE_THRESHOLD_PX || velocity > DRAG_CLOSE_VELOCITY_PX_MS);
  };

  handle.addEventListener("pointerdown", (e) => {
    dragging = true;
    startY = e.clientY;
    startTime = performance.now();
    handle.setPointerCapture(e.pointerId);
    latestDeltaY = 0;
    sheet.style.animation = "none"; // takes over from any still-running entrance animation
    sheet.style.transition = "none"; // live 1:1 finger tracking, no easing lag while dragging
    overlay.style.transition = "none";
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  });
}

// Pull-to-refresh on the dashboard — purely visual (never calls
// preventDefault), so native scrolling/overscroll is always left completely
// alone; this only follows the finger with an indicator while #app (the
// app's scroll container) is already at scrollTop 0 and the user is
// dragging down, then calls onRefresh() if released past the commit
// distance. Gated to view-dashboard specifically (via viewId) since that's
// the one screen with data worth manually refreshing outside the normal
// optimistic-update flow.
const PULL_COMMIT_PX = 70;
const PULL_MAX_PX = 90;
const PULL_DAMPING = 0.5;

export function initPullToRefresh(viewId, onRefresh) {
  const view = el(viewId);
  const indicator = el("pull-refresh-indicator");
  const spinner = indicator.querySelector(".pull-refresh-spinner");
  let startY = 0;
  let pulling = false;
  let refreshing = false;

  function reset() {
    pulling = false;
    indicator.style.transform = "";
    spinner.style.opacity = "0";
    spinner.style.transform = "";
    spinner.classList.remove("spinning");
  }

  view.addEventListener("pointerdown", (e) => {
    if (refreshing || view.hidden || el("app").scrollTop > 0) return;
    startY = e.clientY;
    pulling = true;
  });

  view.addEventListener("pointermove", (e) => {
    if (!pulling || refreshing) return;
    const deltaY = e.clientY - startY;
    if (deltaY <= 0 || el("app").scrollTop > 0) {
      reset();
      return;
    }
    const damped = Math.min(deltaY * PULL_DAMPING, PULL_MAX_PX);
    const commitFraction = Math.min(damped / PULL_COMMIT_PX, 1);
    indicator.style.transform = `translateY(${damped}px)`;
    spinner.style.opacity = String(commitFraction);
    spinner.style.transform = `scale(${0.6 + 0.4 * commitFraction}) rotate(${damped * 3}deg)`;
  });

  const finish = async (e) => {
    if (!pulling || refreshing) return;
    const deltaY = (e.clientY ?? startY) - startY;
    const damped = Math.min(Math.max(deltaY, 0) * PULL_DAMPING, PULL_MAX_PX);
    pulling = false;
    if (damped < PULL_COMMIT_PX * 0.9) {
      reset();
      return;
    }
    refreshing = true;
    spinner.classList.add("spinning");
    indicator.style.transform = `translateY(${PULL_COMMIT_PX}px)`;
    spinner.style.opacity = "1";
    try {
      await onRefresh();
    } finally {
      refreshing = false;
      reset();
    }
  };

  view.addEventListener("pointerup", finish);
  view.addEventListener("pointercancel", reset);
}

// Called on sign-out (and defensively on sign-in) so a sheet left open in one
// session can never render on top of the auth screen or a different user's data.
export function closeAllSheets() {
  SHEET_IDS.forEach((id) => {
    // Skipped when absent, for the reason closeSheet() gives: markup and
    // script can come from different deploys. Throwing here stopped the
    // loop, so every sheet listed after a missing one stayed open over the
    // login screen at sign-out.
    const node = el(id);
    if (!node) return;
    node.hidden = true;
    setSheetCovered(id, false);
  });
  // Bypasses the per-id bookkeeping in closeSheet() above, so the stack
  // needs clearing here too — otherwise a stale entry from this session
  // could make the next session's very first openSheet() wrongly believe
  // it's stacking on top of something (see openSheet's own comment).
  sheetStack = [];
  unlockAppScroll();
}

// Click-to-select behavior for a segmented-choice container — the plain
// .pill-tabs style (Saved view's Meals/Products tabs, the favorite-type
// toggles in the manual/scan forms) and the animated .pref-toggle-buttons
// style (Language/Theme/Goal in Settings) both qualify: both mark their
// options with [data-type], so this reads that attribute rather than either
// component's own class name, and works identically for whichever one a
// given container uses. Purely visual/selection state; callers read the
// active value back via getActivePillType() when they actually need it
// (e.g. at submit).
export function wirePillTabs(containerId, onChange) {
  el(containerId).addEventListener("click", (e) => {
    const btn = e.target.closest("[data-type]");
    if (!btn) return;
    el(containerId)
      .querySelectorAll("[data-type]")
      .forEach((b) => b.classList.toggle("active", b === btn));
    onChange?.(btn.dataset.type);
  });
}

export function getActivePillType(containerId, fallback = "meal") {
  return el(containerId).querySelector("[data-type].active")?.dataset.type || fallback;
}

export function resetPillTabs(containerId, defaultType = "meal") {
  el(containerId)
    .querySelectorAll("[data-type]")
    .forEach((b) => b.classList.toggle("active", b.dataset.type === defaultType));
}

export function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
