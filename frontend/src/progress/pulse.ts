// The Pulse: the Momentum hero's one orchestrated entrance and Ollie's live
// reactions (UPGRADE_PLAN.md Phase 3.4e; was the top of js/progress.js).
// Momentum.tsx renders the hero's structure and text; this owns what moves:
// the dial's arc, the score's count-up, the entering/entered classes, today's
// fill swell and Ollie's hop and dip. React never renders those attributes,
// so it never overwrites them.
//
// The entrance (dial sweep + count-up + a left-to-right stagger of the day
// cells, ~700ms) plays once each time the Progress tab is opened. Two pieces
// cooperate so there is never a frame of the resting hero first:
//   * syncPulseState() holds the hero in its un-transitioned "from" state
//     (.is-entering, empty arc, 0) for as long as an entrance is armed. It
//     runs at the end of every paint and again the moment the entrance is
//     re-armed (the tab was left), while the view is hidden.
//   * an IntersectionObserver on #momentum-hero (observePulse) plays it the
//     moment the hero is on screen, on every entry path (tap, swipe, back),
//     and re-arms only when the tab is navigated away from, not on a plain
//     scroll past.
//
// Once the entrance is done, the number counts from wherever it sits to the
// new value whenever a paint changes the score: a food log on the dashboard
// visibly ticks Momentum up and swells today's fill with no reload.
// Everything collapses to an instant set under prefers-reduced-motion.
import { useSyncExternalStore } from "react";

/** 2 * PI * r, r = 32: must match .momentum-dial-value's stroke-dasharray. */
export const MOMENTUM_DIAL_CIRCUMFERENCE = 201.06;

const byId = (id: string) => document.getElementById(id);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const progressHidden = () => byId("view-progress")?.hidden ?? true;

let entranceArmed = true;
let entrancePlaying = false;
let entranceCleanupTimer = 0;
let entranceRaf = 0;
let latestScore = 0; // the count-up's live target
let restingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE); // the dial's offset for latestScore
let lastDisplayedScore: number | null = null; // what #momentum-score reads (null = never painted)
let lastTodayPct: number | null = null; // today's fill at the last paint, to see a fresh log
let countUpRaf = 0;
let ollieTimer = 0;
// A live change that landed while Ollie could not react (tab hidden or
// mid-entrance), played once the tab is on screen and settled. Only the latest
// is kept: a hop and a dip back to back would read as a twitch.
let olliePending: null | "react" | "sulk" = null;

// --- Ollie's mood -----------------------------------------------------------
// The EFFECTIVE mood (src/coach/petModel.ts's _syncMood: the server's hearts combined with
// today's hunger and hydration), pushed from app.js's syncPet(), so this Ollie
// wears the same face as the 3D one. Unchanged moods are ignored: data-mood
// drives CSS filters and animation-duration, and rewriting it would restart
// the idle bob.
let mood: string | null = null;
const moodListeners = new Set<() => void>();

export function setPulseMood(next: string | null | undefined): void {
  if (!next || next === mood) return;
  mood = next;
  for (const fn of moodListeners) fn();
}

export function usePulseMood(): string | null {
  return useSyncExternalStore(
    (fn) => {
      moodListeners.add(fn);
      return () => moodListeners.delete(fn);
    },
    () => mood,
  );
}

// --- Ollie's beats ----------------------------------------------------------
// One one-shot player for both: "is-reacting" (a log landed: a hop) and
// "is-sulking" (a log was deleted or rolled back: a dip). Both classes are
// cleared first, so a delete during a hop interrupts it cleanly.
function playOllieBeat(cls: "is-reacting" | "is-sulking") {
  const o = byId("pulse-ollie");
  if (!o || reducedMotion()) return;
  clearTimeout(ollieTimer);
  o.classList.remove("is-reacting", "is-sulking");
  void o.offsetWidth; // restart the one-shot even on back-to-back changes
  o.classList.add(cls);
  const clear = () => {
    clearTimeout(ollieTimer);
    o.classList.remove("is-reacting", "is-sulking");
  };
  o.addEventListener("animationend", clear, { once: true });
  ollieTimer = window.setTimeout(clear, 800); // animationend does not fire on a backgrounded tab
}
const reactOllie = () => playOllieBeat("is-reacting");
const sulkOllie = () => playOllieBeat("is-sulking");

function maybeFlushOllie() {
  if (!olliePending) return;
  if (reducedMotion() || progressHidden() || entranceArmed || entrancePlaying) return;
  const kind = olliePending;
  olliePending = null;
  if (kind === "sulk") sulkOllie();
  else reactOllie();
}

// --- The score and the arc --------------------------------------------------

/** Counts #momentum-score from `from` toward latestScore as it is at each
 *  frame (a score that changes mid-count retargets), easing out over `ms`. */
function animateScore(from: number, ms: number) {
  cancelAnimationFrame(countUpRaf);
  const scoreEl = byId("momentum-score");
  if (!scoreEl) return;
  if (reducedMotion()) {
    scoreEl.textContent = String(latestScore);
    lastDisplayedScore = latestScore;
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / ms);
    const eased = 1 - (1 - p) ** 3; // easeOutCubic
    const shown = Math.round(from + (latestScore - from) * eased);
    scoreEl.textContent = String(shown);
    lastDisplayedScore = shown;
    if (p < 1) {
      countUpRaf = requestAnimationFrame(step);
    } else {
      scoreEl.textContent = String(latestScore);
      lastDisplayedScore = latestScore;
    }
  };
  countUpRaf = requestAnimationFrame(step);
}

/** The un-transitioned "from" state: empty arc, cells and text hidden, 0.
 *  Idempotent. */
function primeFromState() {
  const hero = byId("momentum-hero");
  const dial = byId("momentum-dial-value");
  const scoreEl = byId("momentum-score");
  if (!hero || !dial || !scoreEl) return;
  restingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE * (1 - latestScore / 100));
  hero.classList.remove("is-entered");
  hero.classList.add("is-entering");
  dial.style.transition = "none";
  dial.style.strokeDashoffset = String(MOMENTUM_DIAL_CIRCUMFERENCE);
  scoreEl.textContent = "0";
  lastDisplayedScore = 0;
}

/** Lands the resting hero (no classes, the real number, the real arc). The
 *  entrance's tail, and its failsafe if the Play frame never runs. */
function finishEntrance() {
  clearTimeout(entranceCleanupTimer);
  cancelAnimationFrame(entranceRaf);
  const hero = byId("momentum-hero");
  const dial = byId("momentum-dial-value");
  const scoreEl = byId("momentum-score");
  hero?.classList.remove("is-entering", "is-entered");
  if (dial) {
    dial.style.transition = "";
    dial.style.strokeDashoffset = restingOffset;
  }
  if (scoreEl) {
    scoreEl.textContent = String(latestScore);
    lastDisplayedScore = latestScore;
  }
  entrancePlaying = false;
  // A log made while the tab was away counted up during the entrance; cap it
  // with the hop it could not play mid-entrance.
  requestAnimationFrame(maybeFlushOllie);
}

/** The Play: .is-entered lets the compositor carry the arc, the staggered
 *  cells and the text home, and the number counts up. Timing is in CSS. */
function playEntrance() {
  if (entrancePlaying) return;
  const hero = byId("momentum-hero");
  const dial = byId("momentum-dial-value");
  if (!hero || !dial) return;
  entranceArmed = false;
  if (reducedMotion()) {
    finishEntrance();
    return;
  }
  entrancePlaying = true;
  primeFromState();
  void hero.offsetWidth; // commit the from-state before Play
  cancelAnimationFrame(entranceRaf);
  entranceRaf = requestAnimationFrame(() => {
    hero.classList.remove("is-entering");
    hero.classList.add("is-entered");
    dial.style.transition = ""; // hand the arc to .is-entered's sweep rule
    dial.style.strokeDashoffset = restingOffset;
    animateScore(0, 700);
  });
  // Settle after the sweep and count-up: drop .is-entered (so later live
  // changes use the base transition, no stagger), and guarantee a correct
  // hero even if the frame never ran.
  clearTimeout(entranceCleanupTimer);
  entranceCleanupTimer = window.setTimeout(finishEntrance, 1200);
}

/** Holds the from-state while an entrance is armed. */
function syncPulseState() {
  if (entrancePlaying || !entranceArmed) return;
  if (reducedMotion()) {
    finishEntrance();
    return;
  }
  primeFromState();
}

/** Plays the entrance the first time the hero is on screen, and re-arms it
 *  each time the Progress tab is left, so it replays on the next open but
 *  not on a scroll past. Returns the disconnect. */
export function observePulse(hero: Element): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          if (entranceArmed) playEntrance();
        } else if (progressHidden()) {
          entranceArmed = true;
          // Primed now, while the view is hidden, so the next open's first
          // visible frame is already the from-state even if nothing about
          // the data changed in between.
          syncPulseState();
        }
      }
    },
    { root: byId("app"), threshold: 0.35 },
  );
  observer.observe(hero);
  return () => observer.disconnect();
}

/** After each paint of the hero with data: the arc and the number follow the
 *  score, today's fill swells and Ollie reacts when today's calories move,
 *  and the from-state is held while an entrance is armed. `todayFill` is the
 *  fill element of today's cell. */
export function paintPulse(score: number, todayPct: number, todayFill: HTMLElement | null): void {
  latestScore = score;
  restingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE * (1 - score / 100));
  // Set straight to rest; its CSS transition animates the move. The from-state
  // below overrides it while an entrance is armed.
  const dial = byId("momentum-dial-value");
  if (dial) dial.style.strokeDashoffset = restingOffset;
  const scoreEl = byId("momentum-score");
  if (scoreEl && !entranceArmed && !entrancePlaying) {
    if (lastDisplayedScore === null || reducedMotion() || progressHidden()) {
      scoreEl.textContent = String(score);
      lastDisplayedScore = score;
    } else if (score !== lastDisplayedScore) {
      if (score > lastDisplayedScore) reactOllie(); // a live log moved Momentum up
      animateScore(lastDisplayedScore, 480);
    }
  }

  // A beat whenever today's calories MOVE: up on a log (with the fill's
  // swell), down on a delete, undo or rollback (the fill already animates
  // down through its height transition; Ollie's dip is the acknowledgement).
  // Never on the first paint, where nothing has moved yet.
  const grew = lastTodayPct !== null && todayPct > lastTodayPct + 0.0005;
  const shrank = lastTodayPct !== null && todayPct < lastTodayPct - 0.0005;
  if ((grew || shrank) && !reducedMotion()) {
    if (!entranceArmed && !entrancePlaying && !progressHidden()) {
      if (grew) {
        if (todayFill) {
          todayFill.classList.remove("is-feeding");
          void todayFill.offsetWidth;
          todayFill.classList.add("is-feeding");
          todayFill.addEventListener("animationend", () => todayFill.classList.remove("is-feeding"), { once: true });
        }
        reactOllie();
      } else {
        sulkOllie();
      }
    } else {
      olliePending = grew ? "react" : "sulk"; // changed while away or mid-entrance: play on return
    }
  }
  lastTodayPct = todayPct;

  syncPulseState();
  maybeFlushOllie();
}

/** Sign-out: the next account's first paint sets the number straight and its
 *  first change is not a "move" from this one's. */
export function resetPulse(): void {
  cancelAnimationFrame(countUpRaf);
  lastDisplayedScore = null;
  lastTodayPct = null;
  olliePending = null;
  latestScore = 0;
  entranceArmed = true;
  if (!entrancePlaying) syncPulseState();
}
