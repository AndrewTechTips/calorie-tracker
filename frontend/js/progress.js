import { api } from "./api.js";
import {
  closeSheet,
  fadeOutSkeleton,
  openSheet,
  runOrDeferDuringSwipe,
  showSkeleton,
  showToast,
  vibrate,
} from "./ui.js";
import { getLanguage, getLocale, onLanguageChange, t } from "./i18n.js";
import { computeStreakWithFreeze } from "./streakFreeze.js";
import { computeMomentum } from "./momentumMath.js";
import * as weekHistory from "./weekHistory.js";
import { computeWeightForecast, computeWeightVerdict } from "./nutritionMath.js";
import { initSuggestions } from "./suggestions.js";
import { getCachedSessions, getCachedSets, loadWorkoutSessions } from "../src/train/index";
import { MUSCLE_GROUPS } from "./exerciseI18n.js";
import { computeMuscleHeatmap } from "../src/train/muscleStats";
import { setContext as setAiCoachContext } from "./aiCoach.js";
import { fireConfetti } from "./confetti.js";
import { svgEl } from "./charts.js";
import { getBody, remeasureBodyCharts, resetBody, setBodyHooks, setMeasurements, setWeights, subscribeBody } from "../src/progress/bodyStore";
import { FIBER_TOLERANCE, TARGET_TOLERANCE } from "../src/progress/trendsMath";
import { remeasureTrendCharts, resetTrends, setTrends, setTrendsHooks } from "../src/progress/trendsStore";
import { openCardInfo } from "../src/progress/cardInfo";

// Same six buckets src/train/muscleStats.ts counts into — aliased rather than re-listed,
// for the bento tile below.
const MUSCLE_HEATMAP_CATEGORIES = MUSCLE_GROUPS;

const el = (id) => document.getElementById(id);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Cached so a language switch or a weight add/delete can re-render instantly
// from what we already have, instead of re-fetching from the server.
let currentTargets = null;
let lastTrends = null;
let lastLogs = null;
let lastSavedMeals = null;
let lastMilestoneStats = null;

// ---------------------------------------------------------------------------
// Zone 1 — Momentum + the 7-day week row (Progress tab redesign, Phase 1);
// Zone 2 (below) — the Sunday check-in card + the "Past weeks" rack (Phase 2).
//
// Momentum replaces the brittle calorie day-streak: a 0–100 score that
// speeds up with adherent days and only ever coasts down, never resetting.
// The scoring math lives in js/momentumMath.js (shared with weekHistory.js);
// this file just renders it. The week-history data layer is js/weekHistory.js
// — past weeks are snapshotted client-side because the server only keeps a
// trailing 7-day window.
// ---------------------------------------------------------------------------

// Localized single-letter weekday for a "YYYY-MM-DD" day, matching the
// {weekday:"short"} calls elsewhere in this file — the retention window is a
// trailing 7 days ending today, not a fixed Mon–Sun, so each cell is
// labelled by its own real weekday.
function weekdayNarrow(dateStr) {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString(getLocale(), { weekday: "narrow" });
}

// 2 * PI * r, r = 32 — must match .momentum-dial-value's stroke-dasharray in style.css.
const MOMENTUM_DIAL_CIRCUMFERENCE = 201.06;

// --- The Pulse (Progress redesign, Phase 1) -------------------------------
// The hero's one orchestrated entrance — dial arc sweep + score count-up + a
// left-to-right stagger of the 7 day cells, ~700ms of motion — plays once
// each time the Progress tab is opened.
//
// Two pieces cooperate so there's never a frame of the resting hero before
// the entrance:
//   * syncPulseState(), called at the end of every renderMomentumZone, holds
//     the hero in its un-transitioned "from" state (.is-entering, empty arc,
//     0) for as long as an entrance is armed. Because that runs synchronously
//     inside the same renderFromCache() that paints the tab on open — before
//     switchView un-hides the view — the hero's very first visible paint is
//     already the from-state.
//   * an IntersectionObserver on #momentum-hero (initPulse) fires the actual
//     Play the moment the hero is on screen, on every entry path (tap, swipe,
//     back), and re-arms only when the tab is navigated away from — not on a
//     plain scroll-past inside an already-open tab. If its callback is ever
//     delayed (a backgrounded tab), the hero just holds the from-state a beat
//     longer instead of flickering.
//
// Once the entrance is done, the number counts from wherever it sits up to
// the new value whenever renderMomentumZone re-runs with a changed score —
// app.js's render() -> syncLiveTotals() already calls that on every food log,
// so logging from the dashboard visibly ticks Momentum up and swells today's
// fill (immediately if Progress is the visible tab, otherwise on the next
// open via the entrance) with no reload. Everything collapses to an instant
// set under prefers-reduced-motion.
let pulseEntranceArmed = true;
let pulseEntrancePlaying = false;
let pulseEntranceCleanupTimer = 0;
let pulseEntranceRaf = 0;
let pulseObserver = null;
let latestScore = 0; // newest computeMomentum score — the count-up's live target
let pulseRestingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE); // dial dashoffset for latestScore
let lastDisplayedScore = null; // what #momentum-score currently reads (null = never painted)
let lastTodayPct = null; // today's fill fraction at the last paint, to detect a fresh log
let countUpRaf = 0;
let lastPetMood = null; // Ollie's effective mood (hearts + today's hunger/hydration), pushed from app.js's syncPet
let ollieReactTimer = 0;
// Set when a live change lands (score tick, or today's fill growing OR
// shrinking) while the reaction can't play yet — Progress tab hidden, or
// mid-entrance. Flushed by maybeFlushOllieReact() once the tab is on screen
// and settled, so a change made from the dashboard still greets you when you
// come back. "react" is the hop for an addition, "sulk" the dip for a
// removal; only the latest one is kept, since replaying both back to back
// would just read as a twitch.
let ollieReactPending = null; // null | "react" | "sulk"

// --- Phase 3: Ollie, the live witness on The Pulse -------------------------
// A pure inline-SVG owl in #momentum-hero (markup in index.html) — never
// <model-viewer>, which stays in the AI Coach sheet. His face follows the
// same mood string the 3D Ollie uses (data-mood → CSS expression + tint),
// and he does a one-shot hop when today's calories go up and a one-shot dip
// when they go down. All of it is transform-only and all of it drops under
// reduced motion.

// Called from app.js's syncPet() (and once on the Progress module's first
// load). The mood handed in is the EFFECTIVE one (petHud.js's _syncMood:
// server hearts combined with today's real hunger/hydration), NOT the raw
// hearts-only string off GET /pet/state — so this Ollie shows the same face
// the 3D one does, and moves when a meal is logged or deleted rather than at
// most once a day. Still early-returns when nothing changed: data-mood drives
// CSS filters and animation-duration, and rewriting it on every render would
// restart the idle bob constantly.
export function setPulsePet(pet) {
  const mood = pet?.mood;
  if (!mood || mood === lastPetMood) return;
  lastPetMood = mood;
  applyOllieMood();
}
function applyOllieMood() {
  const o = el("pulse-ollie");
  if (o && lastPetMood) o.dataset.mood = lastPetMood;
}
// One shared one-shot player for both of Ollie's live beats. `cls` is
// "is-reacting" (a log landed — hop) or "is-sulking" (a log was deleted or
// rolled back — dip). BOTH classes are always cleared first, not just the one
// being played: a delete arriving during a hop has to interrupt it cleanly,
// and leaving the other class on would keep its expression override applied
// (both rules force an eye set) long after its animation had finished.
function playOllieBeat(cls) {
  const o = el("pulse-ollie");
  if (!o || prefersReducedMotion) return;
  clearTimeout(ollieReactTimer);
  o.classList.remove("is-reacting", "is-sulking");
  void o.offsetWidth; // restart the one-shot even on back-to-back changes
  o.classList.add(cls);
  const clear = () => {
    clearTimeout(ollieReactTimer);
    o.classList.remove("is-reacting", "is-sulking");
  };
  o.addEventListener("animationend", clear, { once: true });
  ollieReactTimer = setTimeout(clear, 800); // failsafe: animationend doesn't fire on a backgrounded tab
}
function reactOllie() {
  playOllieBeat("is-reacting");
}
// The mirror of reactOllie, for calories going DOWN — a deleted log, an
// undone one, or a failed optimistic insert rolling back. Ollie used to be
// structurally incapable of noticing any of those: the only trigger in this
// file tested `pct > lastTodayPct`, so the week cell shrank while he carried
// on hopping about a meal that no longer existed.
function sulkOllie() {
  playOllieBeat("is-sulking");
}
// Plays a single queued hop, if one is pending and the Pulse is now on
// screen and settled. Called at the tail of the entrance and at the end of
// every renderMomentumZone.
function maybeFlushOllieReact() {
  if (!ollieReactPending) return;
  if (prefersReducedMotion || el("view-progress")?.hidden || pulseEntranceArmed || pulseEntrancePlaying) return;
  const kind = ollieReactPending;
  ollieReactPending = null;
  if (kind === "sulk") sulkOllie();
  else reactOllie();
}

// Counts #momentum-score from `from` toward whatever `latestScore` is at each
// frame (so a score that changes mid-count retargets instead of finishing on
// a stale value), easing out over `ms`. Cancels any in-flight count first.
// Straight set under reduced motion.
function animateScore(from, ms) {
  cancelAnimationFrame(countUpRaf);
  const scoreEl = el("momentum-score");
  if (!scoreEl) return;
  if (prefersReducedMotion) {
    scoreEl.textContent = String(latestScore);
    lastDisplayedScore = latestScore;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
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

// The un-transitioned "from" state: empty arc, cells/text hidden, number 0.
// Idempotent — safe to call on every render while armed. The resting arc
// offset is derived from latestScore (not read back off the DOM) so Play
// always animates toward the right value even if this ran many times first.
function primePulseFromState() {
  const hero = el("momentum-hero");
  const dial = el("momentum-dial-value");
  const scoreEl = el("momentum-score");
  if (!hero || !dial || !scoreEl) return;
  pulseRestingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE * (1 - latestScore / 100));
  hero.classList.remove("is-entered");
  hero.classList.add("is-entering");
  dial.style.transition = "none";
  dial.style.strokeDashoffset = String(MOMENTUM_DIAL_CIRCUMFERENCE);
  scoreEl.textContent = "0";
  lastDisplayedScore = 0;
}

// Forces the hero to its final resting state (no classes, real number, real
// arc) and clears the playing flag. Called both as the entrance's normal
// tail and as its failsafe: if the Play rAF is ever paused (the tab gets
// backgrounded the instant Progress opens), this still lands a correct — if
// un-animated — hero rather than leaving it stuck in the from-state.
function finishPulseEntrance() {
  clearTimeout(pulseEntranceCleanupTimer);
  cancelAnimationFrame(pulseEntranceRaf);
  const hero = el("momentum-hero");
  const dial = el("momentum-dial-value");
  const scoreEl = el("momentum-score");
  if (hero) hero.classList.remove("is-entering", "is-entered");
  if (dial) {
    dial.style.transition = "";
    dial.style.strokeDashoffset = pulseRestingOffset;
  }
  if (scoreEl) {
    scoreEl.textContent = String(latestScore);
    lastDisplayedScore = latestScore;
  }
  pulseEntrancePlaying = false;
  // A log made while the tab was away counted up during this entrance — cap
  // it with the hop it couldn't play mid-entrance.
  requestAnimationFrame(maybeFlushOllieReact);
}

// The Play: flip transitions on (.is-entered) so the compositor carries the
// arc, the staggered cells and the two text blocks home, and count the
// number up. Per-property timing/stagger lives in style.css. Under reduced
// motion it just clears to the resting values with no animation.
function playPulseEntrance() {
  if (pulseEntrancePlaying) return;
  const hero = el("momentum-hero");
  const dial = el("momentum-dial-value");
  if (!hero || !dial) return;
  pulseEntranceArmed = false;

  if (prefersReducedMotion) {
    finishPulseEntrance();
    return;
  }

  pulseEntrancePlaying = true;
  primePulseFromState(); // covers a Play fired straight from a live render, not a prior prime
  void hero.offsetWidth; // commit the from-state before Play

  cancelAnimationFrame(pulseEntranceRaf);
  pulseEntranceRaf = requestAnimationFrame(() => {
    hero.classList.remove("is-entering");
    hero.classList.add("is-entered");
    dial.style.transition = ""; // hand the arc back to .is-entered's shorter sweep rule
    dial.style.strokeDashoffset = pulseRestingOffset;
    animateScore(0, 700);
  });

  // Settle ~500ms after the sweep + count-up finish: drop .is-entered (so
  // later live feeds use the base dial transition and carry no stagger) and,
  // as the failsafe above, guarantee a correct hero even if the rAF never ran.
  clearTimeout(pulseEntranceCleanupTimer);
  pulseEntranceCleanupTimer = setTimeout(finishPulseEntrance, 1200);
}

// Run at the end of every renderMomentumZone. Holds the from-state while an
// entrance is pending; the IntersectionObserver plays it once on screen.
function syncPulseState() {
  if (pulseEntrancePlaying || !pulseEntranceArmed) return;
  // No entrance under reduced motion — land straight on the resting state
  // (also clears any stale from-state class).
  if (prefersReducedMotion) {
    finishPulseEntrance();
    return;
  }
  primePulseFromState();
}

// Plays the entrance the first time the hero is on screen, then re-arms each
// time the Progress tab is left (#view-progress goes hidden) — so it replays
// on the next open but not when the hero is merely scrolled past inside an
// already-open tab.
function initPulse() {
  const hero = el("momentum-hero");
  if (!hero || typeof IntersectionObserver === "undefined") return;
  pulseObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          if (pulseEntranceArmed) playPulseEntrance();
        } else if (el("view-progress")?.hidden) {
          pulseEntranceArmed = true;
        }
      }
    },
    { root: el("app") || null, threshold: 0.35 },
  );
  pulseObserver.observe(hero);
}

// Paints the Momentum hero (#momentum-hero). Everything is set via
// textContent / dataset / style — never innerHTML — so there's no
// markup-injection path even though none of this copy is user-supplied.
// The 7 day cells are created once and then updated in place, so the
// today-cell CSS pulse never restarts on a re-render (renderFromCache runs
// on every tab visit and every optimistic log).
function renderMomentumZone(days, targets, frozenDate) {
  const targetCalories = targets?.daily_calories || 2000;
  const { score, tier, onTrackDays, judgedDays, anyActivity } = computeMomentum(days, targetCalories);

  latestScore = score;
  pulseRestingOffset = String(MOMENTUM_DIAL_CIRCUMFERENCE * (1 - score / 100));
  // The arc is always set straight to its resting offset — its own CSS
  // transition animates the move (the entrance sweep via .is-entered, or the
  // base rule on a live feed after a log). primePulseFromState overrides this
  // to the empty arc while an entrance is armed.
  el("momentum-dial-value").style.strokeDashoffset = pulseRestingOffset;
  // The number is owned by the entrance machinery while one is armed or
  // playing (syncPulseState below holds it at 0; playPulseEntrance counts it
  // up). Otherwise it counts from the last shown value on a real change (a
  // dashboard food log re-runs this via app.js render() -> syncLiveTotals),
  // or is set straight when the hero isn't on screen yet / reduced motion.
  if (!pulseEntranceArmed && !pulseEntrancePlaying) {
    if (lastDisplayedScore === null || prefersReducedMotion || el("view-progress")?.hidden) {
      el("momentum-score").textContent = String(score);
      lastDisplayedScore = score;
    } else if (score !== lastDisplayedScore) {
      if (score > lastDisplayedScore) reactOllie(); // a live log just moved Momentum up
      animateScore(lastDisplayedScore, 480);
    }
  }

  el("momentum-tier").textContent = t(`progress.momentumTier${tier.key}`);
  el("momentum-sub").textContent = anyActivity
    ? t("progress.momentumOnTrack", { on: onTrackDays, total: judgedDays })
    : t("progress.momentumNoData");

  const weekEl = el("momentum-week");
  if (weekEl.childElementCount !== days.length) {
    weekEl.replaceChildren(
      ...days.map((_, i) => {
        const cell = document.createElement("div");
        cell.className = "momentum-day";
        cell.style.setProperty("--cell-i", String(i)); // entrance stagger index (see style.css)
        const fill = document.createElement("span");
        fill.className = "momentum-day-fill";
        const label = document.createElement("span");
        label.className = "momentum-day-label";
        cell.append(fill, label);
        return cell;
      }),
    );
  }

  const cells = weekEl.children;
  const counts = { on: 0, off: 0, none: 0 };
  days.forEach((day, i) => {
    const cell = cells[i];
    const isToday = i === days.length - 1;
    const hasLogs = day.calories > 0;
    let state;
    if (isToday) {
      state = "today";
      const pct = Math.max(0, Math.min(1, day.calories / targetCalories));
      const fillEl = cell.querySelector(".momentum-day-fill");
      fillEl.style.height = `${(pct * 100).toFixed(1)}%`;
      // The visible half of the live-feed loop: a one-shot swell of today's
      // fill AND an Ollie beat whenever today's calories MOVE — up on a log,
      // down on a delete/undo/rollback. He reacts to every such change (not
      // only the ones that tick the Momentum score), so he actually reads as
      // a live witness rather than a scoreboard. Never on the first paint,
      // where there is no previous value to have moved from.
      const grewToday = lastTodayPct !== null && pct > lastTodayPct + 0.0005;
      const shrankToday = lastTodayPct !== null && pct < lastTodayPct - 0.0005;
      if ((grewToday || shrankToday) && !prefersReducedMotion) {
        if (!pulseEntranceArmed && !pulseEntrancePlaying && !el("view-progress")?.hidden) {
          if (grewToday) {
            // The fill's own swell is an "it grew" flourish specifically. A
            // shrink deliberately gets no counterpart: it already animates
            // down through the element's existing height transition, and
            // Ollie's dip carries the acknowledgement.
            fillEl.classList.remove("is-feeding");
            void fillEl.offsetWidth;
            fillEl.classList.add("is-feeding");
            fillEl.addEventListener("animationend", () => fillEl.classList.remove("is-feeding"), { once: true });
            reactOllie();
          } else {
            sulkOllie();
          }
        } else {
          ollieReactPending = grewToday ? "react" : "sulk"; // changed while away / mid-entrance — play on return
        }
      }
      lastTodayPct = pct;
    } else if (day.date === frozenDate) {
      state = "grace";
    } else if (day.adherent) {
      state = "on";
      counts.on += 1;
    } else if (hasLogs) {
      state = "off";
      counts.off += 1;
    } else {
      state = "none";
      counts.none += 1;
    }
    cell.dataset.state = state;
    cell.querySelector(".momentum-day-label").textContent = weekdayNarrow(day.date);
  });

  const todayPct = Math.round(Math.max(0, Math.min(1, (days[days.length - 1]?.calories || 0) / targetCalories)) * 100);
  weekEl.setAttribute(
    "aria-label",
    t("progress.momentumWeekAria", { on: counts.on, off: counts.off, none: counts.none, todayPct }),
  );

  const insightKey = anyActivity ? `momentumInsight${tier.key}` : "momentumInsightZero";
  el("momentum-insight-text").textContent = t(`progress.${insightKey}`);

  applyOllieMood(); // re-assert Ollie's mood on a tab-open even if setPulsePet ran before the hero existed

  // Keep the hero pinned to its pre-entrance "from" state for as long as an
  // entrance is armed — runs synchronously inside the open-time render, so
  // the first visible paint is never the resting hero. The IntersectionObserver
  // (initPulse) plays it once on screen.
  syncPulseState();

  // Flush a hop queued while the tab was away / mid-entrance, now that the
  // Pulse is on screen and settled (no-op otherwise).
  maybeFlushOllieReact();
}

// ---------------------------------------------------------------------------
// Zone 2 — the Sunday check-in card (#sunday-checkin) + the "Past weeks" rack
// (#past-weeks-group). Data comes entirely from js/weekHistory.js (localStorage
// snapshots — the server can't hand back a week that's rolled out of its
// 7-day window). All text is set via textContent / t(); the strip cells are
// built with createElement — no innerHTML, no injection surface.
// ---------------------------------------------------------------------------

// One .momentum-day cell per snapshot day ({date, adherent, logged}). No fill
// span and no "today" state — a finished week has no live day. The .is-mini
// container class hides the weekday letters where the cells are too small.
function renderWeekStrip(containerEl, days) {
  containerEl.replaceChildren(
    ...days.map((day) => {
      const cell = document.createElement("div");
      cell.className = "momentum-day";
      cell.dataset.state = day.adherent ? "on" : day.logged ? "off" : "none";
      const label = document.createElement("span");
      label.className = "momentum-day-label";
      label.textContent = weekdayNarrow(day.date);
      cell.append(label);
      return cell;
    }),
  );
}

function weekStripAria(days) {
  const on = days.filter((d) => d.adherent).length;
  const off = days.filter((d) => d.logged && !d.adherent).length;
  return t("progress.pastWeekStripAria", { on, off, none: days.length - on - off });
}

// "Sep 1 – 7" within one month, "Aug 31 – Sep 6" across a boundary.
function formatWeekRange(startDate, endDate) {
  const loc = getLocale();
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const sStr = s.toLocaleDateString(loc, { month: "short", day: "numeric" });
  const eStr = e.toLocaleDateString(loc, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" });
  return `${sStr} – ${eStr}`;
}

// Guards a re-render's worth of DOM churn on every renderFromCache pass
// (twice per tab visit + once per optimistic log) down to "only when the
// pending week or the language actually changed".
let lastCheckinKey = "";
let checkinDismissing = false;

function renderSundayCheckin() {
  if (checkinDismissing) return; // the dismiss animation owns the card until it settles
  const card = el("sunday-checkin");
  const w = weekHistory.getPendingCheckin();
  const key = w ? `${w.key}|${getLanguage()}` : "";
  if (key === lastCheckinKey && card.hidden === !w) return;
  lastCheckinKey = key;

  if (!w) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  card.classList.remove("is-dismissing");
  el("sunday-checkin-headline").textContent = t(w.headline.key, w.headline.vars);
  renderWeekStrip(el("sunday-checkin-week"), w.days);
  el("sunday-checkin-week").setAttribute("aria-label", weekStripAria(w.days));
  el("sunday-checkin-nudge-text").textContent = t(w.nudgeKey);
}

let lastPastWeeksKey = "";
function renderPastWeeks() {
  const group = el("past-weeks-group");
  // The still-pending week lives in the check-in card, not the rack — it
  // only joins the list once dismissed, so "dismiss" reads as it dropping in.
  const weeks = weekHistory.getWeeks().filter((w) => w.dismissed);
  if (!weeks.length) {
    group.hidden = true;
    lastPastWeeksKey = "";
    return;
  }
  const key = weeks.map((w) => w.key).join(",") + "|" + getLanguage();
  if (key === lastPastWeeksKey && !group.hidden) return;
  lastPastWeeksKey = key;
  group.hidden = false;

  el("past-weeks-list").replaceChildren(
    ...weeks.map((w) => {
      const headlineText = t(w.headline.key, w.headline.vars);
      const rangeText = formatWeekRange(w.startDate, w.endDate);
      const tierText = t(`progress.momentumTier${w.tierKey}`);

      const row = document.createElement("div");
      row.className = "past-week-card";
      row.setAttribute("aria-label", t("progress.pastWeekRowAria", { headline: headlineText, range: rangeText, tier: tierText }));

      const strip = document.createElement("div");
      strip.className = "momentum-week is-set is-mini";
      strip.setAttribute("aria-hidden", "true");
      renderWeekStrip(strip, w.days);

      const range = document.createElement("span");
      range.className = "past-week-card-date mono";
      range.textContent = rangeText;

      const tier = document.createElement("span");
      tier.className = "past-week-tier";
      tier.textContent = tierText;

      const headline = document.createElement("span");
      headline.className = "past-week-card-headline";
      headline.textContent = headlineText;

      row.append(strip, range, tier, headline);
      return row;
    }),
  );
}

// Wired once from initProgress. Marks the pending week dismissed, then
// collapses the card downward (transform + opacity + max-height, all
// compositor-friendly) into where the rack begins. Every listener/timer it
// creates is torn down in finalize() — no leaks even if transitionend never
// fires (backgrounded tab) thanks to the fallback timeout.
function dismissSundayCheckin() {
  const card = el("sunday-checkin");
  if (checkinDismissing || card.hidden) return;

  weekHistory.dismissPendingCheckin();
  renderPastWeeks();

  const finalize = () => {
    checkinDismissing = false;
    card.classList.remove("is-dismissing");
    card.hidden = true;
    renderSundayCheckin();
    const firstRow = el("past-weeks-list").firstElementChild;
    if (firstRow) {
      firstRow.classList.add("is-fresh");
      setTimeout(() => firstRow.classList.remove("is-fresh"), 1500);
    }
  };

  if (prefersReducedMotion) {
    finalize();
    return;
  }

  checkinDismissing = true;
  card.classList.add("is-dismissing");
  let settled = false;
  const onEnd = (e) => {
    if (settled || e.target !== card || e.propertyName !== "opacity") return;
    settled = true;
    card.removeEventListener("transitionend", onEnd);
    clearTimeout(fallback);
    finalize();
  };
  const fallback = setTimeout(() => {
    if (settled) return;
    settled = true;
    card.removeEventListener("transitionend", onEnd);
    finalize();
  }, 650);
  card.addEventListener("transitionend", onEnd);
  vibrate(8);
}

// Generic consecutive-day streak counter, mirroring trends_service.py's own
// calorie-streak algorithm exactly (reversed-loop, most-recent-day-first,
// "today" skipped rather than judged if it has no activity yet — since the
// day isn't over — otherwise breaking on the first day that misses target).
// Reused for both the water streak (below) and the Fiber Streak milestone,
// against whatever `valueKey` each of those cares about — no backend change
// needed for either, `days` already carries everything both need (or, for
// fiber, is pre-merged with it — see alignDailyFiberTotals below).
// `tolerance` defaults to 0 (exact `>=`, today's existing behavior) — water
// (the other caller below) stays exact, since "drank enough water" is
// genuinely all-or-nothing in a way a macro isn't. The fiber streak passes
// FIBER_TOLERANCE explicitly (see that constant's own comment, further down
// this file) so a day a few grams short of the target doesn't snap an
// otherwise-real streak — fiber is a soft recommendation, not a hard floor.
function computeConsecutiveStreak(days, valueKey, target, tolerance = 0) {
  if (!target || !days?.length) return 0;
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    const isToday = i === days.length - 1;
    const hasActivity = day.calories > 0;
    if (isToday && !hasActivity) continue;
    if (day[valueKey] >= target * (1 - tolerance)) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

// lastTrends.days has no fiber field at all (trends_service.py's DayTrend
// only carries calories/protein/carbs/fats/water_ml/weight_kg/adherent) —
// so this builds a parallel {date, calories, fiber} array from the same
// logs already fetched for "What's driving your calories" (lastLogs),
// aligned to the exact same date range/order as `days`, for
// computeConsecutiveStreak above to use exactly like any other day-array.
function alignDailyFiberTotals(days, logs) {
  const fiberByDate = new Map();
  (logs || []).forEach((log) => {
    fiberByDate.set(log.log_date, (fiberByDate.get(log.log_date) || 0) + (log.fiber || 0));
  });
  return days.map((day) => ({ date: day.date, calories: day.calories, fiber: fiberByDate.get(day.date) || 0 }));
}

// "Balanced Week" milestone: how many complete days hit the protein target
// while keeping fats at/under 75% of theirs — the same "full protein, fats
// still in check" combination coach.js's status.dialedIn message already
// praises, just counted across the window instead of judged for one day.
const FATS_DISCIPLINE_THRESHOLD = 0.75;
function countBalancedDays(days, targets) {
  const proteinTarget = targets?.daily_protein || 0;
  const fatsTarget = targets?.daily_fats || 0;
  if (!proteinTarget || !fatsTarget) return 0;
  // Same ±10% "close enough is a hit" tolerance as macroOnTarget below —
  // 1g short of the protein target on an otherwise dialed-in day shouldn't
  // be the reason this milestone doesn't count it.
  return days.filter((day) => day.protein >= proteinTarget * (1 - TARGET_TOLERANCE) && day.fats <= fatsTarget * FATS_DISCIPLINE_THRESHOLD)
    .length;
}

// A single 0-100 blend of three already-known signals — how much of the
// retention window the current streak covers, what fraction of days were
// calorie-adherent, and what fraction had any logging at all — rather than
// a new metric needing its own storage or backend computation. Shown next
// to the Milestones heading (see renderFromCache).
function computeConsistencyScore(days, streak) {
  if (!days?.length) return 0;
  const streakRatio = Math.min(streak / days.length, 1);
  const adherentRatio = days.filter((d) => d.adherent).length / days.length;
  const loggingRatio = days.filter((d) => d.calories > 0).length / days.length;
  return Math.round(((streakRatio + adherentRatio + loggingRatio) / 3) * 100);
}

// Full target review — reuses the same trends `days` already fetched for
// the calorie chart to spot N consecutive complete days meaningfully over
// or under the calorie target, and suggests revisiting targets rather than
// silently saying nothing. Same simple-thresholds philosophy as coach.js —
// no AI call, no new backend endpoint. "Complete" days only: an empty past
// day breaks either streak (nothing to judge), and today itself is skipped
// entirely if it has no logs yet (the day isn't over).
const TARGET_REVIEW_OVER_RATIO = 1.1;
const TARGET_REVIEW_UNDER_RATIO = 0.85;
const TARGET_REVIEW_MIN_DAYS = 5;
const TARGET_REVIEW_DISMISS_KEY = "ironlog_target_review_dismissed";

function countConsecutiveDirection(days, targetCalories) {
  let overCount = 0;
  let underCount = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    const isToday = i === days.length - 1;
    if (day.calories <= 0) {
      if (isToday) continue; // today just hasn't started yet — not a break
      break; // a genuinely empty past day breaks either streak
    }
    const ratio = day.calories / (targetCalories || 1);
    if (ratio > TARGET_REVIEW_OVER_RATIO && underCount === 0) {
      overCount++;
    } else if (ratio < TARGET_REVIEW_UNDER_RATIO && overCount === 0) {
      underCount++;
    } else {
      break;
    }
  }
  if (overCount >= TARGET_REVIEW_MIN_DAYS) return { direction: "over", count: overCount };
  if (underCount >= TARGET_REVIEW_MIN_DAYS) return { direction: "under", count: underCount };
  return { direction: null, count: 0 };
}

function renderTargetReviewBanner(days, targetCalories) {
  const banner = el("target-review-banner");
  const { direction, count } = countConsecutiveDirection(days, targetCalories);
  if (!direction) {
    banner.hidden = true;
    return;
  }
  const today = days[days.length - 1]?.date || "";
  const dismissKey = `${TARGET_REVIEW_DISMISS_KEY}:${today}:${direction}`;
  if (localStorage.getItem(dismissKey)) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  banner.dataset.dismissKey = dismissKey;
  el("target-review-text").textContent = t(direction === "over" ? "progress.targetReviewOver" : "progress.targetReviewUnder", {
    count,
  });
}

// Milestone badges — deliberately built only from data this app can
// actually, honestly compute (no second table, no server-side "earned at"
// tracking — see the module-level stats object in renderFromCache below,
// which is everything this needs). Streak tiers stop at 7 because the streak
// itself is mathematically capped at retention_days (see
// backend/services/trends_service.py) — there's no "30-day streak" possible
// with a 7-day rolling window, so this doesn't pretend otherwise. Weigh-ins,
// measurements, and workouts are entities kept indefinitely (not subject to
// that retention window — see sql/schema.sql), so their counts are real
// lifetime totals, not just "this week".
//
// Each definition is `value(stats) >= target` rather than a boolean check()
// — the numeric value/target pair is what powers the "3/7" progress readout
// in the tappable detail sheet (renderMilestoneDetail below), not just an
// earned/unearned flag.
// firstLog deliberately reads s.logsCount, NOT s.streak: streak (and each
// day's `adherent` flag it's built from — see ADHERENCE_TOLERANCE in
// backend/services/trends_service.py) requires that day's *total* calories
// land within ±10% of the daily target, not just "a log exists". That made
// this specific badge silently unreachable for the exact case its own
// description promises ("Log your first meal or snack") — logging one
// modest snack against a full day's calorie target fails the ±10% check by
// design (it's meant to, for the adherence-streak use case), so streak
// stayed 0 and the badge never unlocked even though a first log genuinely
// happened. logsCount (see lastMilestoneStats below) is a plain count of
// logs in the retention window with no calorie-accuracy condition attached,
// so this now fires the moment any first food/snack is logged, immediately
// (syncLiveTotals below re-renders milestones on every log mutation).
// `tier` (bronze/silver/gold/platinum) is a purely presentational rarity
// ranking — mirrors a mobile-game trophy case so the grid isn't a flat wall
// of identical chips: bronze for the low-effort/first-time badges, silver
// for genuine but attainable consistency, gold for the long-haul ones, and
// platinum reserved for wellRounded alone since it's the only badge that
// demands every tracked category at once rather than depth in just one.
// Styling keys off this via each card's [data-tier] attribute (style.css) —
// it never affects earn logic, only which glow/gradient an earned card gets.
// Ollie's "Perfect Caretaker" milestone mirrors backend/services/
// pet_service.py's evaluate_day() day-by-day, purely client-side against the
// same lastTrends.days array every other streak milestone above already
// reads. Ollie's actual hearts value is a single current number with no
// persisted daily history (pet_state only stores hearts +
// last_evaluated_date — hearts move by exactly ±1 per judged day, but which
// past days were "good" is never kept, see that table's own schema comment),
// so there's no server-side streak to simply read back for this badge.
// Re-deriving the same day judgment client-side (a food log exists, calories
// land within TARGET_TOLERANCE of target — the same ±10% figure
// pet_service.evaluate_day itself uses via ADHERENCE_TOLERANCE — and water is
// at or above target) gives an honest count of "how many days in a row would
// have kept Ollie's hearts climbing/maxed", without adding a new backend
// table just for one milestone — same "computed at read time" principle
// fiberStreak/countBalancedDays above already use.
function computePetCareStreak(days, targets) {
  const targetCalories = targets?.daily_calories || 0;
  const targetWater = targets?.daily_water_ml || 0;
  if (!targetCalories || !targetWater || !days?.length) return 0;
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    const isToday = i === days.length - 1;
    const hasLog = day.calories > 0;
    if (isToday && !hasLog) continue;
    if (!hasLog) break;
    const withinCalories = Math.abs(day.calories - targetCalories) <= targetCalories * TARGET_TOLERANCE;
    const metWater = day.water_ml >= targetWater;
    if (withinCalories && metWater) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

// Lifetime Ollie tap count, written by ollie3d.js's own pointerdown handler
// into this same localStorage key (kept in sync via the shared key rather
// than a direct import — see that module's own comment on
// OLLIE_TAP_COUNT_KEY for why) — powers ollieFirstHello/ollieDevotedFriend
// below.
const OLLIE_TAP_COUNT_KEY = "ollieTapCount";
function getOllieTapCount() {
  return Number(localStorage.getItem(OLLIE_TAP_COUNT_KEY) || "0");
}

const MILESTONE_DEFINITIONS = [
  { key: "firstLog", icon: "🌱", tier: "bronze", value: (s) => s.logsCount, target: 1 },
  { key: "streak3", icon: "🔥", tier: "bronze", value: (s) => s.streak, target: 3 },
  { key: "streak7", icon: "🏆", tier: "silver", value: (s) => s.streak, target: 7 },
  { key: "firstWeighIn", icon: "⚖️", tier: "bronze", value: (s) => s.weighInsCount, target: 1 },
  { key: "trackingPro", icon: "📈", tier: "silver", value: (s) => s.weighInsCount, target: 20 },
  { key: "weightVeteran", icon: "🎯", tier: "gold", value: (s) => s.weighInsCount, target: 50 },
  { key: "bodyTracker", icon: "📏", tier: "bronze", value: (s) => s.measurementsCount, target: 5 },
  { key: "precisionTracker", icon: "🧭", tier: "silver", value: (s) => s.measurementsCount, target: 20 },
  { key: "mealPrepper", icon: "⭐", tier: "bronze", value: (s) => s.savedMealsCount, target: 5 },
  { key: "mealPrepMaster", icon: "👨‍🍳", tier: "silver", value: (s) => s.savedMealsCount, target: 15 },
  { key: "firstWorkout", icon: "🏋️", tier: "bronze", value: (s) => s.workoutsCount, target: 1 },
  { key: "consistentLifter", icon: "💪", tier: "silver", value: (s) => s.workoutsCount, target: 10 },
  { key: "ironVeteran", icon: "🦾", tier: "gold", value: (s) => s.workoutsCount, target: 50 },
  // Total training volume (sets x reps x weight) summed across every logged
  // workout entry — a second, complementary way to recognize effort besides
  // raw entry count, fitting for a hypertrophy-tracking app named Iron Log.
  { key: "heavyHitter", icon: "🏔️", tier: "gold", value: (s) => Math.round(s.totalVolumeKg), target: 10000 },
  // The only combined milestone: rewards actually using every tracked
  // category together (nutrition streak + weight + measurements + workouts),
  // not just going deep on one. value() counts how many of the 4 are active.
  {
    key: "wellRounded",
    icon: "🌟",
    tier: "platinum",
    value: (s) => [s.streak >= 3, s.weighInsCount >= 1, s.measurementsCount >= 1, s.workoutsCount >= 1].filter(Boolean).length,
    target: 4,
  },
  // Rewards exactly the "protein hit, fats still in check" combination
  // coach.js's status.dialedIn message already praises for a single day —
  // this counts how many days in the retained window pulled it off.
  { key: "balancedWeek", icon: "🥗", tier: "bronze", value: (s) => s.balancedDaysCount, target: 5 },
  // Fiber has no "too much" ceiling (see ui.js's BONUS_OVERAGE_MACROS) — a
  // running streak of fiber-target days is a genuine win worth its own badge.
  { key: "fiberStreak", icon: "🌾", tier: "silver", value: (s) => s.fiberStreak, target: 3 },
  // Ollie-themed badges — reuse the exact same event data every badge above
  // already reads (food logs, the water streak, targets); only
  // ollieFirstHello/ollieDevotedFriend need a new signal at all (a plain tap
  // counter — see getOllieTapCount above), since "feeding"/"hydrating" Ollie
  // already IS logging food/water (see CLAUDE.md's Ollie module docstring:
  // hunger/hydration are today's already-logged totals, not a second tracked
  // thing), so grounding these in the same stats keeps them honest instead of
  // inventing a parallel definition of "fed"/"hydrated" that could disagree
  // with what the pet HUD itself shows.
  { key: "ollieFirstHello", icon: "🦉", tier: "bronze", value: (s) => s.ollieTapCount, target: 1 },
  { key: "ollieChef", icon: "🥣", tier: "bronze", value: (s) => s.logsCount, target: 1 },
  { key: "ollieHydration", icon: "💧", tier: "silver", value: (s) => s.waterStreak, target: 3 },
  { key: "ollieDevotedFriend", icon: "🐾", tier: "silver", value: (s) => s.ollieTapCount, target: 25 },
  // "days in a row that would have kept Ollie's hearts climbing/maxed" — see
  // computePetCareStreak's own comment above for why this is re-derived
  // client-side rather than read from a hearts-history table that doesn't
  // exist.
  { key: "olliePerfectCaretaker", icon: "💖", tier: "gold", value: (s) => s.petCareStreak, target: 5 },
];

const MILESTONE_TIER_ICONS = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💎" };

// Tracks which milestones were earned as of the *last* render, so a badge
// that flips false→true gets a one-off "just earned" animation + haptic
// instead of every already-earned badge replaying it on every re-render (or,
// worse, on every fresh page load — see the initialized guard below, which
// exists specifically so the very first render of a session only seeds this
// set silently instead of "congratulating" the user for milestones they
// earned days ago).
let previousEarnedKeys = null;

function milestoneBadgeHtml(m, { earned, justEarned, entering, progress, i, isClosest }) {
  const name = t(`milestones.${m.key}`);
  const status = earned
    ? t("milestones.earned")
    : `${t("milestones.notYetEarned")} — ${progress.shown}/${m.target}`;
  // The "X / Y" figure is on the card itself only for the closest few (where
  // "how close am I" is the point); everything else keeps it to the aria label
  // + the detail sheet, same as before.
  const progLine = isClosest ? `<span class="milestone-badge-progress mono" aria-hidden="true">${progress.shown}/${m.target}</span>` : "";
  return `
    <div class="milestone-badge${earned ? " earned" : ""}${!earned && progress.frac > 0.001 ? " has-progress" : ""}${isClosest ? " is-closest" : ""}${justEarned ? " just-earned" : ""}${entering ? " entering" : ""}" data-key="${m.key}" data-tier="${m.tier}" style="--i:${i};--progress:${progress.frac.toFixed(3)}" role="button" tabindex="0" aria-label="${name}, ${status}">
      <span class="milestone-badge-medallion"><span class="milestone-badge-icon" aria-hidden="true">${m.icon}</span></span>
      <span class="milestone-badge-label">${name}</span>
      ${progLine}
    </div>`;
}

// Phase 4 — the trophy SHELF: one flat horizontal scroll, ordered
//   [2–3 closest unearned, with a live progress ring + "X/Y"]  →  divider  →
//   [earned]  →  [remaining locked, most-progressed first]
// Nothing is hidden (the reverted "earned drawer" lesson still holds) — the
// closest few are just pulled to the front where they're actionable. Tapping
// any badge still opens renderMilestoneDetail. The entrance stagger only
// plays on this session's first paint; the unlock celebration only on a real
// locked→earned transition. The paint-key guard skips the whole rebuild when
// nothing that affects the shelf actually changed (renderFromCache runs
// twice per tab visit + once per live log).
const MILESTONE_CLOSEST_COUNT = 3;
let lastMilestonesSig = "";
function renderMilestones(stats) {
  const isFirstRender = previousEarnedKeys === null;
  const withVal = MILESTONE_DEFINITIONS.map((m) => {
    const val = m.value(stats);
    const earned = val >= m.target;
    return { m, val, earned, frac: earned || m.target <= 0 ? 0 : Math.min(val / m.target, 1) };
  });

  const sig =
    withVal.map((x) => `${x.m.key}:${x.earned ? "E" : Math.round(x.frac * 1000)}`).join(",") + "|" + getLanguage();
  if (sig === lastMilestonesSig && el("milestones-groups").childElementCount) return;
  lastMilestonesSig = sig;

  const earnedKeys = new Set(withVal.filter((x) => x.earned).map((x) => x.m.key));
  const justEarnedKeys = previousEarnedKeys
    ? new Set([...earnedKeys].filter((key) => !previousEarnedKeys.has(key)))
    : new Set();

  const unearned = withVal.filter((x) => !x.earned);
  const closest = [...unearned]
    .filter((x) => x.frac > 0.001)
    .sort((a, b) => b.frac - a.frac)
    .slice(0, MILESTONE_CLOSEST_COUNT);
  const closestKeys = new Set(closest.map((x) => x.m.key));
  const earned = withVal.filter((x) => x.earned); // MILESTONE_DEFINITIONS order
  const restLocked = unearned.filter((x) => !closestKeys.has(x.m.key)).sort((a, b) => b.frac - a.frac);

  let i = 0;
  const cell = (x, isClosest) =>
    milestoneBadgeHtml(x.m, {
      earned: x.earned,
      justEarned: justEarnedKeys.has(x.m.key),
      entering: isFirstRender,
      progress: { frac: x.frac, shown: Math.min(x.val, x.m.target) },
      i: i++,
      isClosest,
    });
  const parts = closest.map((x) => cell(x, true));
  if (closest.length && (earned.length || restLocked.length)) {
    parts.push('<span class="milestone-shelf-divider" aria-hidden="true"></span>');
  }
  [...earned, ...restLocked].forEach((x) => parts.push(cell(x, false)));
  el("milestones-groups").innerHTML = parts.join("");

  // Fire the full "achievement unlocked" moment — confetti from the badge, a
  // toast, a celebratory vibration — only for real locked→earned transitions
  // this render (justEarnedKeys is empty on isFirstRender).
  if (justEarnedKeys.size > 0) {
    vibrate([20, 60, 20]);
    const firstKey = MILESTONE_DEFINITIONS.find((m) => justEarnedKeys.has(m.key))?.key;
    if (firstKey) showToast(t("milestones.unlockedToast", { name: t(`milestones.${firstKey}`) }), "success");
    justEarnedKeys.forEach((key) => {
      const badgeEl = el("milestones-groups").querySelector(`.milestone-badge[data-key="${key}"]`);
      if (badgeEl) fireConfetti(badgeEl);
    });
  }
  previousEarnedKeys = earnedKeys;
}

// Populates and opens the tappable detail sheet for one milestone — the
// "click on them and see the info" surface (title, description, and a
// progress readout capped at the target so an over-achieved count like
// "63/50" still just reads "50/50", the earned state already says the rest).
function renderMilestoneDetail(key, stats) {
  const m = MILESTONE_DEFINITIONS.find((def) => def.key === key);
  if (!m) return;
  const value = m.value(stats);
  const earned = value >= m.target;
  el("milestone-detail-icon").textContent = m.icon;
  el("milestone-detail-icon").classList.toggle("earned", earned);
  el("milestone-detail-icon").dataset.tier = m.tier;
  const tierEl = el("milestone-detail-tier");
  tierEl.textContent = `${MILESTONE_TIER_ICONS[m.tier]} ${t(`milestones.tier${m.tier[0].toUpperCase()}${m.tier.slice(1)}`)}`;
  tierEl.dataset.tier = m.tier;
  el("milestone-detail-title").textContent = t(`milestones.${m.key}`);
  el("milestone-detail-desc").textContent = t(`milestones.${m.key}Desc`);
  el("milestone-detail-status").textContent = earned ? t("milestones.earned") : t("milestones.notYetEarned");
  el("milestone-detail-status").classList.toggle("earned", earned);
  const capped = Math.min(value, m.target);
  el("milestone-detail-progress-label").textContent = `${capped.toLocaleString()} / ${m.target.toLocaleString()}`;
  el("milestone-detail-progress-fill").style.transform = `scaleX(${capped / m.target})`;
  openSheet("milestone-detail-sheet");
}

// 3D tilt on the milestone grid — delegated on the list container (not one
// listener per card) since renderMilestones fully replaces the list's
// innerHTML on every re-render (every log/water/weight mutation via
// syncLiveTotals), which would silently drop any per-card listener.
//
// Mouse/pen get a smooth, continuous tilt that tracks the live pointer
// position. Touch deliberately does NOT track live finger position mid-
// gesture the same way: doing that would require preventDefault on
// touchmove to stop the browser from also scrolling the page underneath
// the tilting finger, trading a real usability regression (a broken
// vertical swipe on a grid that lives inside a normally-scrolling tab) for
// a cosmetic flourish. Touch instead gets one fixed "pressed" tilt applied
// for the duration of the touch (pointerdown -> pointerup/cancel), which
// bubbles normally and never needs preventDefault — same 3D depth cue,
// none of the scroll hijacking.
function initMilestoneTilt() {
  const TILT_MAX_DEG = 9;
  // Delegated on the groups container — it survives every re-render (the
  // per-group <ul>s inside it are what get rebuilt), and one listener covers
  // every badge in every group.
  const list = el("milestones-groups");
  let activeCard = null;

  const resetTilt = (card) => {
    card.style.transform = "";
    card.classList.remove("tilting");
  };

  list.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    const card = e.target.closest(".milestone-badge");
    if (card !== activeCard) {
      if (activeCard) resetTilt(activeCard);
      activeCard = card;
    }
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    card.classList.add("tilting");
    card.style.transform = `perspective(700px) rotateX(${(-py * TILT_MAX_DEG).toFixed(2)}deg) rotateY(${(px * TILT_MAX_DEG).toFixed(2)}deg) scale3d(1.04, 1.04, 1.04)`;
  });
  list.addEventListener("pointerleave", () => {
    if (activeCard) resetTilt(activeCard);
    activeCard = null;
  });

  list.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    const card = e.target.closest(".milestone-badge");
    if (!card) return;
    // Fixed tilt direction (there's no live finger position to track — see
    // this function's own comment above) so every touched card pops the
    // same visible amount regardless of exactly where it was touched.
    card.classList.add("tilting");
    card.style.transform = "perspective(700px) rotateX(-6deg) rotateY(6deg) scale3d(1.05, 1.05, 1.05)";
  });
  const releaseTouch = (e) => {
    if (e.pointerType !== "touch") return;
    const card = e.target.closest(".milestone-badge");
    if (card) resetTilt(card);
  };
  list.addEventListener("pointerup", releaseTouch);
  list.addEventListener("pointercancel", releaseTouch);
}

// ---------------------------------------------------------------------------
// Muscle coverage (Phase 4.1) — renderMuscleHeatmap and its six bars are gone
// from this tab entirely: they described training while living in the one tab
// that is not about training, and src/train/MuscleMap.tsx now draws the same
// 7-day data on a body, next to the logging it describes.
//
// The pure counting function moved there with it and is imported back here
// unchanged, for the bento's "least-trained group" line below. Importing it
// rather than keeping a second copy is the point — two implementations of
// "what counts as trained this week" would eventually disagree, and the
// disagreement would be invisible.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Phase 2 — the bento + the shared detail sheet.
//
// Four glanceable .glass-strong tiles below the hero (renderBento): the
// resting tile answers "am I on track for <domain>?" with no tap. Tapping a
// tile opens #progress-detail-sheet (openProgressDetail) and renders that
// domain's full charts/lists (renderDetailSection) — the ONLY place the
// heavy SVG charts draw, and only once they're on screen at a real width.
// Everything reads the same module caches renderFromCache keeps fresh, so a
// tile and its sheet can't disagree.
// ---------------------------------------------------------------------------

// 7 thin bars into #bento-cal-spark (viewBox 0 0 112 30). Under/over target
// tinting mirrors the full calorie chart; an unlogged day is a 2px stub so
// the week still reads as seven days.
function drawBentoSparkline(svg, days, targetCalories) {
  const n = days.length || 1;
  const gap = 3;
  const w = (112 - gap * (n - 1)) / n;
  const maxVal = Math.max(targetCalories, ...days.map((d) => d.calories), 1) * 1.1;
  svg.replaceChildren(
    ...days.map((d, i) => {
      const h = d.calories > 0 ? Math.max((d.calories / maxVal) * 30, 2) : 2;
      return svgEl("rect", {
        x: (i * (w + gap)).toFixed(2),
        y: (30 - h).toFixed(2),
        width: Math.max(w, 1).toFixed(2),
        height: h.toFixed(2),
        rx: 1.5,
        class: d.calories > targetCalories ? "bento-spark-bar over" : d.calories > 0 ? "bento-spark-bar" : "bento-spark-bar empty",
      });
    }),
  );
}

function renderBento() {
  if (!lastTrends) return;
  const days = lastTrends.days;
  const targets = currentTargets;
  const targetCalories = targets?.daily_calories || 2000;
  const loggedDays = days.filter((d) => d.calories > 0);

  // --- Calories: weekly average of logged days + a 7-bar sparkline ---
  const calMain = el("bento-cal-value").parentElement;
  const calSpark = el("bento-cal-spark");
  if (loggedDays.length) {
    const avg = Math.round(loggedDays.reduce((s, d) => s + d.calories, 0) / loggedDays.length);
    el("bento-cal-value").textContent = avg.toLocaleString();
    el("bento-cal-unit").textContent = t("progress.bentoCalUnit", { target: Math.round(targetCalories).toLocaleString() });
    drawBentoSparkline(calSpark, days, targetCalories);
    el("bento-cal-empty").hidden = true;
    calMain.hidden = false;
    calSpark.hidden = false;
  } else {
    el("bento-cal-empty").hidden = false;
    calMain.hidden = true;
    calSpark.hidden = true;
  }

  // --- Macros: 4 mini bars, avg % of target this week ---
  const macroRows = el("bento-macro-rows");
  if (loggedDays.length && targets) {
    const stats = computeMacroWeeklyStats(days, targets, lastLogs);
    const letters = { protein: "P", carbs: "C", fats: "F", fiber: "Fb" };
    macroRows.replaceChildren(
      ...stats.map((row) => {
        const r = document.createElement("span");
        r.className = "bento-macro-row";
        const lab = document.createElement("span");
        lab.className = "bento-macro-letter mono";
        lab.textContent = letters[row.key] || row.key;
        const track = document.createElement("span");
        track.className = "bento-macro-track";
        const fill = document.createElement("span");
        fill.className = "bento-macro-fill";
        fill.dataset.macro = row.key;
        fill.style.transform = `scaleX(${Math.max(0, Math.min(1, row.pct / 100)).toFixed(3)})`;
        track.appendChild(fill);
        const pct = document.createElement("span");
        pct.className = "bento-macro-pct mono";
        pct.textContent = row.loggedCount > 0 ? `${row.pct}%` : "—";
        r.append(lab, track, pct);
        return r;
      }),
    );
    el("bento-macro-empty").hidden = true;
    macroRows.hidden = false;
  } else {
    macroRows.replaceChildren();
    el("bento-macro-empty").hidden = false;
    macroRows.hidden = true;
  }

  // --- Weight: latest weigh-in + smoothed trend direction ---
  const wMain = el("bento-weight-value").parentElement;
  const wSub = el("bento-weight-sub");
  const lastWeights = getBody().weights;
  if (lastWeights?.length) {
    el("bento-weight-value").textContent = `${lastWeights[0].weight_kg} kg`;
    const v = computeWeightVerdict([...lastWeights].reverse());
    if (v.kind === "insufficient") {
      wSub.textContent = "";
      wSub.dataset.dir = "none";
    } else if (v.kind === "steady") {
      wSub.textContent = t("progress.noChange");
      wSub.dataset.dir = "steady";
    } else {
      const sign = v.ratePerWeek > 0 ? "+" : "";
      wSub.textContent = `${v.kind === "down" ? "↓" : "↑"} ${t("progress.weightTrendRate", { rate: `${sign}${v.ratePerWeek}` })}`;
      wSub.dataset.dir = v.kind;
    }
    el("bento-weight-empty").hidden = true;
    wMain.hidden = false;
    wSub.hidden = false;
  } else {
    el("bento-weight-empty").hidden = false;
    wMain.hidden = true;
    wSub.hidden = true;
  }

  // --- Training: sessions this week + least-trained muscle group ---
  const tMain = el("bento-training-value").parentElement;
  const tSub = el("bento-training-sub");
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 6);
  const weekAgoIso = `${weekAgo.getFullYear()}-${String(weekAgo.getMonth() + 1).padStart(2, "0")}-${String(weekAgo.getDate()).padStart(2, "0")}`;
  const weekSessions = getCachedSessions().filter((s) => s.session_date >= weekAgoIso).length;
  if (weekSessions > 0) {
    el("bento-training-value").textContent = t("progress.bentoTrainingWeek", { count: weekSessions });
    const { counts } = computeMuscleHeatmap(getCachedSets());
    const neglected = MUSCLE_HEATMAP_CATEGORIES.filter((c) => counts[c] === 0);
    tSub.textContent = neglected.length
      ? t("progress.bentoTrainingFocus", { name: t(`progress.muscleGroup${neglected[0]}`) })
      : t("progress.bentoTrainingBalanced");
    el("bento-training-empty").hidden = true;
    tMain.hidden = false;
    tSub.hidden = false;
  } else {
    el("bento-training-empty").hidden = false;
    tMain.hidden = true;
    tSub.hidden = true;
  }
}

// Which detail sheet section (if any) is on screen right now — used by
// renderFromCache to keep an open sheet live after a food log.
function detailSheetOpenKey() {
  if (el("progress-detail-sheet").hidden) return null;
  const shown = document.querySelector("#progress-detail-sheet .progress-detail-section:not([hidden])");
  return shown ? shown.dataset.section : null;
}

const DETAIL_CONFIG = {
  calories: { titleKey: "progress.calorieTrendTitle", infoKey: "calories" },
  macros: { titleKey: "progress.macroHeatmapTitle", infoKey: "macros" },
  weight: { titleKey: "progress.weightSectionTitle", infoKey: "weight" },
  training: { titleKey: "progress.groupTraining", infoKey: "workout" },
};

// Draws one detail section's real charts/lists. Idempotent and cheap to
// re-call: every chart fn here self-skips when its data + width are
// unchanged. Runs synchronously on sheet-open (openSheet un-hides + lays
// out the sheet in the same task, so a getBoundingClientRect read here
// already sees a real width), again on the next frame once layout settles,
// and again from renderFromCache for as long as the sheet stays open so a
// live food log keeps it current.
function renderDetailSection(key) {
  if (!lastTrends) return;
  if (key === "calories" || key === "macros") {
    // React renders the Calories and Macros sections from the trends store
    // (src/progress/TrendSections.tsx), which renderFromCache fills; an open
    // only needs the chart and the two lists to measure themselves at the
    // size the sheet is laid out at.
    remeasureTrendCharts();
  } else if (key === "weight") {
    // React renders the weight and measurements halves from the body store
    // (src/progress/BodySections.tsx) whenever their data changes; all an
    // open needs is for the two charts to measure the width the sheet is
    // now laid out at. Their rows are memoised on the data, so this redraws
    // nothing else.
    remeasureBodyCharts();
  }
}

// Wired in app.js to refresh the analytics blocks (Adaptive goals in the
// Calories sheet, Weight forecast in the Weight sheet) when their sheet opens.
let onDetailSheetOpenCb = null;

function openProgressDetail(key) {
  const cfg = DETAIL_CONFIG[key];
  if (!cfg) return;
  document.querySelectorAll("#progress-detail-sheet .progress-detail-section").forEach((s) => {
    s.hidden = s.dataset.section !== key;
  });
  el("progress-detail-title").textContent = t(cfg.titleKey);
  el("progress-detail-info-btn").dataset.infoKey = cfg.infoKey;
  openSheet("progress-detail-sheet");
  // Synchronous, exactly as it always was. openSheet un-hides and lays the
  // sheet out in this same task, so a getBoundingClientRect here already sees
  // a real width, and the content is on screen from the entrance's very first
  // frame rather than filling in after it.
  //
  // A previous pass moved this behind an animationend-gated delay to buy the
  // Weight sheet some room, and that was the wrong trade twice over: it made
  // the three sheets that were never slow (Calories/Macros/Training) visibly
  // show stale content, blank, then repopulate a third of a second later, and
  // it did not fix Weight either — a deferred expensive render is still an
  // expensive render, just later. What actually made Weight slow is addressed
  // where it lives instead: `.log-item`'s entrance no longer restarts for every
  // row in a hundreds-deep list on reveal (style.css), the trend charts build
  // into a fragment and cap their dot count (charts.js), and the measurements
  // half — which is below the fold on open — yields a frame before it runs
  // (renderDetailSection).
  renderDetailSection(key);
  requestAnimationFrame(() => renderDetailSection(key)); // re-measure once layout has settled
  onDetailSheetOpenCb?.(key); // analytics (adaptive / forecast) refresh — once per open
}

function initBento() {
  initProgressScrollBlurPause();
  el("progress-bento").addEventListener("click", (e) => {
    const tile = e.target.closest(".bento-tile");
    if (!tile) return;
    openProgressDetail(tile.dataset.detail);
    vibrate(8);
  });
  el("progress-detail-info-btn").addEventListener("click", () => {
    const key = el("progress-detail-info-btn").dataset.infoKey;
    if (key) openCardInfo(key);
  });
  // Training section: "Open Diary" / "Weekly Plan" navigate to a full-screen
  // view (src/train/). Dismiss the detail sheet as they
  // do, so it isn't left hanging open behind that view. Capture phase — runs
  // before those modules' own bubble-phase openers (which re-lock scroll),
  // leaving the sheet closed and the new view correctly locked.
  el("progress-detail-sheet").addEventListener(
    "click",
    (e) => {
      if (e.target.closest("#workout-diary-open-btn")) {
        closeSheet("progress-detail-sheet");
      }
    },
    true,
  );
}

function renderFromCache() {
  if (!lastTrends) return;
  // First real paint (from cache or from a fresh fetch) — drop the skeleton
  // shown until now (a brief fade, not an instant cut — see fadeOutSkeleton's
  // own comment in ui.js). Idempotent (safe to call again on every later
  // call), mirrors app.js's render()/#dashboard-skeleton.
  fadeOutSkeleton("progress-skeleton");
  const targetCalories = currentTargets?.daily_calories || 2000;
  // The server streak is still computed — milestones (streak3/streak7/
  // wellRounded), the consistency score, and Daily History's frozen-day
  // marker all still read it — it just no longer has a card of its own.
  // Momentum (the new hero) is a separate, more forgiving read of the same
  // days array; see computeMomentum above.
  const { streak, freezeAppliedDate } = computeStreakWithFreeze(lastTrends.days);
  renderMomentumZone(lastTrends.days, currentTargets, freezeAppliedDate);
  // Zone 2 — record the week if a new one has begun, then paint the check-in
  // card + the rack. maybeSnapshotWeek is a cheap no-op except once a week.
  weekHistory.maybeSnapshotWeek(lastTrends.days, currentTargets);
  renderSundayCheckin();
  renderPastWeeks();
  const waterStreak = computeConsecutiveStreak(lastTrends.days, "water_ml", currentTargets?.daily_water_ml);
  el("progress-retention-note").textContent = t("progress.retentionNote", { days: lastTrends.days.length });
  // Phase 2 — the heavy per-domain views (calorie / weight / measurement
  // charts, macro rows, daily history, muscle heatmap, top foods, analytics)
  // render inside #progress-detail-sheet only, on tile tap — see
  // openProgressDetail / renderDetailSection. They cost nothing on a plain
  // tab paint now. renderBento() paints the always-visible glanceable
  // summary tiles; renderDetailSection re-runs for whichever detail sheet is
  // open so a live food log still updates it.
  const cachedWorkoutSessions = getCachedSessions();
  const cachedWorkoutSets = getCachedSets();
  lastMilestoneStats = {
    streak,
    logsCount: lastLogs?.length || 0,
    weighInsCount: getBody().weights?.length || 0,
    measurementsCount: getBody().measurements?.length || 0,
    savedMealsCount: lastSavedMeals?.length || 0,
    workoutsCount: cachedWorkoutSessions.length,
    totalVolumeKg: cachedWorkoutSets.reduce((sum, s) => sum + (s.weight_kg || 0) * (s.reps || 0), 0),
    balancedDaysCount: countBalancedDays(lastTrends.days, currentTargets),
    fiberStreak: computeConsecutiveStreak(alignDailyFiberTotals(lastTrends.days, lastLogs), "fiber", currentTargets?.daily_fiber, FIBER_TOLERANCE),
    waterStreak,
    ollieTapCount: getOllieTapCount(),
    petCareStreak: computePetCareStreak(lastTrends.days, currentTargets),
  };
  renderMilestones(lastMilestoneStats);
  // The Calories and Macros sections (src/progress/TrendSections.tsx) read
  // these. The store keeps copies, since syncLiveTotals patches the days in
  // place, and ignores a paint that changes nothing.
  setTrends({ days: lastTrends.days, targets: currentTargets, logs: lastLogs, frozenDate: freezeAppliedDate });
  el("consistency-score-stat").textContent = t("progress.consistencyScore", {
    score: computeConsistencyScore(lastTrends.days, streak),
  });
  renderTargetReviewBanner(lastTrends.days, targetCalories);
  renderBento();
  // A live food log (app.js render() -> syncLiveTotals) re-runs this — if a
  // detail sheet is open, re-render its section so the chart/list inside
  // stays in sync too.
  const openDetail = detailSheetOpenKey();
  if (openDetail) renderDetailSection(openDetail);
  // Food suggestions are no longer driven from here — see suggestions.js's
  // own module docstring for why sourcing "remaining budget" from GET
  // /trends (a separate, laggy network round trip) instead of the app's
  // already-live state.logs was the root cause of that card going stale.
  // app.js's render() now pushes it fresh via setSuggestionsContext on every
  // relevant state change instead, so there's nothing to do here for that
  // half.
}

// Keeps Daily History's per-day totals — and everything else derived from
// lastTrends.days below (the calorie chart, macro consistency, streak,
// milestones) — in sync with a food log add/edit/delete for ANY date in the
// retention window, not just today. Previously this only refreshed on the
// next full Progress-tab visit (a real GET /trends round trip triggered by
// renderProgress below), so backdating a meal from Daily History's own
// day-detail sheet left that day's rolled-up card — and everything computed
// from it — visibly stale until the user left and re-entered the tab.
// `logs` is app.js's own state.logs, already the full retention window (see
// GET /logs' own doc comment in CLAUDE.md), so this re-runs the exact same
// per-date aggregation compute_trends does server-side
// (backend/services/trends_service.py) against data already sitting in
// memory, instead of waiting on a network fetch to learn something the app
// already knows — same read-time-aggregation philosophy as that function,
// just client-side. A no-op until the Progress tab has been visited at
// least once (lastTrends starts null) — nothing cached yet to patch.
export function syncLiveTotals(logs) {
  lastLogs = logs;
  if (!lastTrends) return;
  const targetCalories = currentTargets?.daily_calories || 0;
  const byDate = new Map();
  logs.forEach((log) => {
    const acc = byDate.get(log.log_date) || { calories: 0, protein: 0, carbs: 0, fats: 0 };
    acc.calories += log.calories;
    acc.protein += log.protein;
    acc.carbs += log.carbs;
    acc.fats += log.fats;
    byDate.set(log.log_date, acc);
  });
  lastTrends.days.forEach((day) => {
    const acc = byDate.get(day.date);
    day.calories = acc?.calories || 0;
    day.protein = acc?.protein || 0;
    day.carbs = acc?.carbs || 0;
    day.fats = acc?.fats || 0;
    // Mirrors ADHERENCE_TOLERANCE exactly (backend/services/trends_service.py)
    // via this file's own TARGET_TOLERANCE above, so a locally patched day
    // never disagrees with what a real GET /trends would compute for the
    // same underlying rows.
    day.adherent = byDate.has(day.date) && Math.abs(day.calories - targetCalories) <= targetCalories * TARGET_TOLERANCE;
  });
  renderFromCache();
}

// `logs`/`savedMeals` (optional): the dashboard's own already-fetched state
// (app.js's state.logs / state.savedMeals) — passed through here instead of
// this module doing its own redundant GET requests, since app.js already has
// exactly what "what's driving your calories" and the milestone badges need.
// `silent` (used by app.js's loadAll(), which now warms this tab's data at
// app boot instead of waiting for the user to actually open it — see that
// call site's own comment): suppresses the error toast on a totally-cold
// failure. A failure surfaced for a tab the user hasn't even looked at yet
// would read as a confusing, out-of-context error at the exact moment the
// app finishes loading; the normal tap/swipe-triggered call into this tab
// still shows it normally.
export async function renderProgress(targets, logs, savedMeals, { silent = false } = {}) {
  if (targets) currentTargets = targets;
  if (logs) lastLogs = logs;
  if (savedMeals) lastSavedMeals = savedMeals;

  // Cache-first: repaint immediately from whatever a previous visit already
  // fetched (a harmless no-op via renderFromCache's own `if (!lastTrends)
  // return` guard on the very first-ever visit, before any of the last*
  // caches exist). Every earlier version of this function awaited all 4
  // network calls below before writing a single DOM node, which meant
  // switchView's view-transition swap always revealed an empty shell that
  // then visibly popped in real content a beat later once the network
  // resolved — exactly the "jump after the nav animation finishes" this was
  // built to stop. #progress-skeleton (index.html) covers the equivalent
  // gap on that first-ever visit instead, the same way #dashboard-skeleton
  // already does for the Dashboard tab.
  const hadCache = !!lastTrends;
  // SYNCHRONOUS, and it has to stay that way. This is the call that mounts the
  // tab's data — the momentum hero's score and week strip, the past-weeks rack,
  // the milestone shelf, every bento tile — and index.html ships all of those
  // with static zero-state markup underneath (`<span id="momentum-score">0`),
  // so a visit where this has not run yet does not look like a loading state.
  // It looks like real data that says zero.
  //
  // It was briefly routed through runOrDeferDuringSwipe, which queues until the
  // gesture settles. armDrag() calls renderProgress() the moment a drag's
  // direction is known, so on every swipe toward this tab the queue held the
  // paint back and the pane slid in reading 0 — and it broke the hero's own
  // entrance outright: renderMomentumZone ends in syncPulseState, which puts
  // the hero into its primed from-state (score 0, empty arc). Deferred, that
  // priming landed AFTER the IntersectionObserver in initPulse had already
  // seen the hero arrive and played the entrance, so the from-state was
  // applied with nothing left to play it out of. That is the "swipe back and
  // forth and the stats stick at 0" report, and the missing hero animation,
  // both from one cause.
  //
  // Running it here is not the thing that costs the gesture anything. armDrag
  // reaches this through a `.then()`, i.e. a microtask that runs after armDrag
  // returns but BEFORE the first frame is painted — so the incoming pane is
  // already carrying real data the first time it is visible, and the work lands
  // once at gesture start rather than per frame. What actually used to make
  // reveal expensive was the entrance animations restarting for the whole tab,
  // and that is fixed where it lives (see style.css's `.view-entrance`).
  renderFromCache();

  try {
    const [trends, weights, measurements] = await Promise.all([
      api.getTrends(),
      api.listWeight(),
      api.listMeasurements(),
      loadWorkoutSessions(),
    ]);
    lastTrends = trends;
    setWeights(weights);
    setMeasurements(measurements);
    // Deferred (not called directly) — this fetch is started the instant
    // app.js's initTabSwipe knows a drag is heading toward this tab, so it
    // can resolve at any point during a slow drag, including while the view
    // is still being live-dragged around the screen (position: absolute +
    // a per-frame transform). Rewriting its DOM at that exact moment would
    // be a visible flicker mid-gesture and would invalidate the height
    // already pinned for the drag. runOrDeferDuringSwipe (ui.js) queues
    // this to run the instant the drag settles instead, or right away if
    // there's no drag in progress at all (the normal tap-to-switch path).
    //
    // syncLiveTotals(lastLogs), NOT a bare renderFromCache: GET /trends is
    // the server's snapshot and it can lag an optimistic add/delete the
    // client already applied (log food, immediately open Progress → the POST
    // may not have landed yet). Re-applying the app's live state.logs onto
    // the fresh trends here means the Momentum hero / calorie chart / macro
    // rows / daily history reflect what the user just did, and never get
    // stuck showing the pre-log numbers until the next mutation. Same
    // reconciliation render() already runs on every mutation — it patches
    // calories/protein/carbs/fats/adherent per day and leaves the server's
    // weight/water/burned values untouched. Falls back to a plain
    // renderFromCache the rare time no logs have been handed in yet.
    runOrDeferDuringSwipe(() => (lastLogs ? syncLiveTotals(lastLogs) : renderFromCache()));
  } catch (err) {
    // A cache hit already means the user is looking at the last-known-good
    // data; a background refresh that fails silently (e.g. a flaky
    // connection) shouldn't interrupt that with an error toast over content
    // that's still perfectly valid. Only surface the error when there was
    // nothing to fall back to, and never for a silent boot-time warm-up.
    if (!hadCache && !silent) showToast(err.message || t("toast.someDataFailed"), "error");
  }
}

// Pauses this tab's `.glass` backdrop-filter blur (see style.css's
// `#view-progress.progress-scrolling` rule) for the real, short window this
// tab is actually being scrolled. Independent of the accordion FLIP above —
// this is ongoing per-scroll-frame cost from resampling ~9 stacked blur
// surfaces against content moving underneath them, not a one-off toggle
// cost. `#app` (not `#view-progress`) is the app's one real scroll
// container — see scrollProgress.js's identical note — so the listener has
// to live there; the `view.hidden` check is what keeps it a no-op on every
// other tab.
let progressScrollSettleTimer = null;
function initProgressScrollBlurPause() {
  const app = document.getElementById("app");
  const view = el("view-progress");
  app.addEventListener(
    "scroll",
    () => {
      if (view.hidden) return;
      view.classList.add("progress-scrolling");
      clearTimeout(progressScrollSettleTimer);
      progressScrollSettleTimer = setTimeout(() => view.classList.remove("progress-scrolling"), 150);
    },
    { passive: true },
  );
}

// Sign-out: everything this module cached belongs to the account that is
// leaving. Without this the next account to sign in on the device saw the
// previous one's trends, weigh-ins, measurements and milestones, because
// renderProgress() paints whatever is cached before it refetches. The
// skeleton covers the tab again until the next account's first paint.
export function resetProgress() {
  currentTargets = null;
  lastTrends = null;
  lastLogs = null;
  lastSavedMeals = null;
  lastMilestoneStats = null;
  // Otherwise the next account's first render would "newly earn" every
  // milestone the previous account did not have, confetti included.
  previousEarnedKeys = null;
  lastDisplayedScore = null;
  lastTodayPct = null;
  pulseEntranceArmed = true;
  resetBody();
  resetTrends();
  setAiCoachContext({ weightForecast: null });
  showSkeleton("progress-skeleton");
}

// `onLogSuggestedMeal(meal)`: app.js owns the optimistic saved-meal logger
// (logSavedMealOptimistic) — this module only looks the meal up by id from
// its own lastSavedMeals cache and hands the object off, same dependency-
// injection pattern as onDayClick above and initScan's logNewFood in app.js.
export function initProgress({ onDayClick, onLogSuggestedMeal, onDetailSheetOpen } = {}) {
  onDetailSheetOpenCb = onDetailSheetOpen || null;
  initBento();
  initPulse();
  // The "About this card" sheet is React (src/progress/CardInfoSheet.tsx);
  // the Milestones ⓘ opens it from here.
  el("view-progress").addEventListener("click", (e) => {
    const btn = e.target.closest(".card-info-btn");
    if (!btn) return;
    e.stopPropagation();
    openCardInfo(btn.dataset.infoKey);
  });

  initSuggestions({
    onLogFood: (mealId) => {
      const meal = (lastSavedMeals || []).find((m) => m.id === mealId);
      if (meal) onLogSuggestedMeal?.(meal);
    },
  });

  el("sunday-checkin-dismiss").addEventListener("click", dismissSundayCheckin);

  el("target-review-dismiss-btn").addEventListener("click", () => {
    const key = el("target-review-banner").dataset.dismissKey;
    if (key) localStorage.setItem(key, "1");
    el("target-review-banner").hidden = true;
  });
  // Reuses the existing Settings-open flow verbatim (same button a manual
  // tap on the header gear would trigger) rather than duplicating its
  // "targets not loaded yet" retry logic here.
  el("target-review-open-btn").addEventListener("click", () => {
    const key = el("target-review-banner").dataset.dismissKey;
    if (key) localStorage.setItem(key, "1");
    el("target-review-banner").hidden = true;
    el("settings-btn").click();
  });

  // A Daily History row opens that day's entries (app.js's day-detail sheet).
  setTrendsHooks({ onDayClick });

  // Tap (or keyboard-activate, since badges are role="button") any milestone —
  // earned or locked — to see its requirement, earned state, and exact
  // progress toward it.
  const openMilestoneFromEvent = (e) => {
    const badge = e.target.closest(".milestone-badge");
    if (!badge || !lastMilestoneStats) return;
    renderMilestoneDetail(badge.dataset.key, lastMilestoneStats);
  };
  el("milestones-groups").addEventListener("click", openMilestoneFromEvent);
  el("milestones-groups").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    openMilestoneFromEvent(e);
  });
  initMilestoneTilt();

  // The Weight detail sheet's halves and the measurement sheet are React
  // (src/progress/, Phase 3.4a). The body store is the one copy of the
  // weigh-ins and measurements: a save reloads the tab through this hook, and
  // every change, a delete included, keeps the AI Coach's forecast current
  // even when the Weight sheet is never opened.
  setBodyHooks({ refresh: () => renderProgress() });
  let forecastFor = null;
  subscribeBody(() => {
    const { weights } = getBody();
    if (!weights || weights === forecastFor) return;
    forecastFor = weights;
    setAiCoachContext({ weightForecast: computeWeightForecast([...weights].reverse()) });
  });
  import("../src/progress/mount")
    .then((m) => {
      m.mountBody();
      m.mountTrends();
    })
    .catch(() => showToast(t("common.openFailed"), "error"));

  onLanguageChange(renderFromCache);
}
