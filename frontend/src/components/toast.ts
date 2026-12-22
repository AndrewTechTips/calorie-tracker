// The one toast on screen (was js/ui.js; UPGRADE_PLAN.md Phase 3.9c).
//
// Plain TypeScript over #toast in index.html, no React: almost every write in
// the app ends in a toast, so it must be there before any island loads. There
// is one toast app-wide; a second system would stack on it and race its
// timers. The live region is static markup on purpose: a region inserted at
// the moment of its first message is often not announced.
import { vibrate } from "../lib/haptics";

const el = (id: string) => document.getElementById(id);

export type ToastVariant = "default" | "success" | "error" | "learned";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ShowToastOptions {
  /** How long the toast stays up. Defaults to the undo window when it has an
   *  action, a short read when it has none. */
  durationMs?: number;
  /** News the user did not ask for (a milestone): waits for a toast that
   *  offers something to finish, instead of replacing its Undo. */
  waitTurn?: boolean;
}

// Static markup, never user data.
const TOAST_ICONS: Record<ToastVariant, string> = {
  success:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  error:
    '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5v5.5M12 16.3v.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  default:
    '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5.5M12 7.7v.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  // "We'll remember it": the bookmark of the Your Label chip, not a second
  // checkmark after the "Updated!" that already said the edit worked.
  learned:
    '<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/** How long an undoable toast stays up AND how long the undo is possible:
 *  deleteWithUndo sends its DELETE on this same clock, so the Undo button is
 *  never on screen for a delete that has already gone out. 6 s covers
 *  reading, recognising the mistake and reaching the button ("Anulează
 *  ștergerea" in Romanian). */
export const UNDO_WINDOW_MS = 6000;
/** A receipt: nothing to decide, only to read. */
const TOAST_PLAIN_MS = 2600;
/** With reduced motion, the rail drops in this many steps instead of sweeping. */
const TOAST_TIMER_STEPS = 12;
const HIDE_MS = 300;

let autoHide: ReturnType<typeof setTimeout> | undefined;
let afterHide: ReturnType<typeof setTimeout> | undefined;
let railSteps: ReturnType<typeof setInterval> | undefined;
// The one toast kept back for its turn. Only the latest: a queue of old news
// is worse than losing some.
let waiting: [string, ToastVariant, ToastAction | null, ShowToastOptions] | null = null;

// Read per toast: it may be the first thing shown after the setting changed.
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function stopRail(): void {
  clearInterval(railSteps);
  railSteps = undefined;
}

// The countdown rail. Every lookup is guarded: the rail is decoration, and a
// cached index.html from another deploy must not stop a message from showing
// (or, as it once did, leave a toast up for good because it threw before the
// auto-hide was armed).
function startRail(durationMs: number): void {
  stopRail();
  const fill = el("toast-timer-fill");
  if (!fill) return;
  if (reducedMotion()) {
    // The global reduced-motion rule would empty an animated rail on its
    // first frame; this draws the same picture with nothing in flight.
    fill.style.animation = "none";
    const startedAt = Date.now();
    const step = () => {
      const elapsed = Math.min(1, (Date.now() - startedAt) / durationMs);
      const stepsLeft = Math.ceil((1 - elapsed) * TOAST_TIMER_STEPS);
      fill.style.transform = `scaleX(${stepsLeft / TOAST_TIMER_STEPS})`;
      if (elapsed >= 1) stopRail();
    };
    step();
    railSteps = setInterval(step, Math.max(200, Math.round(durationMs / TOAST_TIMER_STEPS)));
    return;
  }
  fill.style.transform = "";
  // A running animation restarts only if it is removed and a reflow happens
  // in between.
  fill.style.animation = "none";
  void fill.getBoundingClientRect();
  fill.style.animation = `toast-timer-drain ${durationMs}ms linear forwards`;
}

/** Takes the toast down. One that waited its turn shows next. */
export function hideToast(): void {
  const node = el("toast");
  stopRail();
  // This timer hides whatever is on screen when it fires, so a toast that
  // left early must take it along, or it cuts the next one short.
  clearTimeout(autoHide);
  if (!node) return;
  // Handlers off now, not when the next toast replaces them: an undo that
  // lands twice is a second compensating write.
  const actionBtn = el("toast-action");
  if (actionBtn) actionBtn.onclick = null;
  node.onclick = null;
  node.classList.remove("show");
  node.classList.add("hiding");
  clearTimeout(afterHide);
  afterHide = setTimeout(() => {
    node.hidden = true;
    node.classList.remove("hiding");
    const next = waiting;
    waiting = null;
    if (next) showToast(...next);
  }, HIDE_MS);
}

/** Sign-out: the toast and the one waiting were about the account that left. */
export function clearToasts(): void {
  waiting = null;
  hideToast();
}

/**
 * `action` puts a button in the toast (Undo, Retry) and keeps it up for the
 * undo window. `options.durationMs` overrides how long it stays (a retry
 * needs longer than a receipt); `options.waitTurn` lets a toast with an
 * action finish first.
 */
export function showToast(
  message: string,
  variant: ToastVariant = "default",
  action: ToastAction | null = null,
  options: ShowToastOptions = {},
): void {
  const node = el("toast");
  const messageNode = el("toast-message");
  if (!node || !messageNode) return; // markup from another deploy: say nothing rather than throw
  const actionBtn = el("toast-action");
  if (options.waitTurn && node.classList.contains("show") && actionBtn && !actionBtn.hidden) {
    waiting = [message, variant, action, options];
    return;
  }
  messageNode.textContent = message;
  const iconNode = el("toast-icon");
  if (iconNode) iconNode.innerHTML = TOAST_ICONS[variant] ?? TOAST_ICONS.default;
  // The whole class list is replaced, so glass-strong (the surface) is restated.
  node.className = `toast glass-strong show${variant !== "default" ? ` ${variant}` : ""}`;
  // A toast replacing one still fading out: the outgoing one's timer would hide it.
  clearTimeout(afterHide);
  node.hidden = false;

  if (actionBtn) {
    actionBtn.onclick = null;
    if (action) {
      actionBtn.textContent = action.label;
      actionBtn.hidden = false;
      actionBtn.onclick = () => {
        action.onClick();
        hideToast();
      };
    } else {
      actionBtn.hidden = true;
    }
  }

  // A tap dismisses it (not a tap on its button, which acts and dismisses).
  // Giving up an Undo this way changes nothing about the delete itself: its
  // timer is deleteWithUndo's own. Not focusable: a status, not a control.
  node.onclick = (event) => {
    if (actionBtn?.contains(event.target as Node)) return;
    vibrate(8);
    hideToast();
  };

  const duration = options.durationMs ?? (action ? UNDO_WINDOW_MS : TOAST_PLAIN_MS);
  startRail(duration);
  clearTimeout(autoHide);
  autoHide = setTimeout(hideToast, duration);
}

export interface ToastOptions {
  variant?: ToastVariant;
  action?: ToastAction;
  durationMs?: number;
}

/** The same toast, with named options (React islands use this form). */
export function toast(message: string, { variant = "default", action, durationMs }: ToastOptions = {}): void {
  showToast(message, variant, action ?? null, durationMs === undefined ? {} : { durationMs });
}

/** Hook form, for symmetry with the other primitives. */
export function useToast(): typeof toast {
  return toast;
}
