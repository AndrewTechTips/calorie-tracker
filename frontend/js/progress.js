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
import { computeWeightForecast } from "./nutritionMath.js";
import { initSuggestions } from "./suggestions.js";
import { getCachedSessions, loadWorkoutSessions } from "../src/train/index";
import { setContext as setAiCoachContext } from "./aiCoach.js";
import { getBody, remeasureBodyCharts, resetBody, setBodyHooks, setMeasurements, setWeights, subscribeBody } from "../src/progress/bodyStore";
import { TARGET_TOLERANCE } from "../src/progress/trendsMath";
import { consistencyScore, milestoneStats } from "../src/progress/milestonesMath";
import { resetMilestones, setMilestoneStats } from "../src/progress/milestonesStore";
import { remeasureTrendCharts, resetTrends, setTrends, setTrendsHooks } from "../src/progress/trendsStore";
import { openCardInfo } from "../src/progress/cardInfo";
import { setBentoHooks } from "../src/progress/bentoHooks";

const el = (id) => document.getElementById(id);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Cached so a language switch or a weight add/delete can re-render instantly
// from what we already have, instead of re-fetching from the server.
let currentTargets = null;
let lastTrends = null;
let lastLogs = null;
let lastSavedMeals = null;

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

// Lifetime Ollie tap count, written by ollie3d.js's own pointerdown handler
// into this same localStorage key (kept in sync via the shared key rather
// than a direct import — see that module's own comment on
// OLLIE_TAP_COUNT_KEY for why) — powers ollieFirstHello/ollieDevotedFriend.
// The milestones themselves are src/progress/milestonesMath.ts (Phase 3.4d).
const OLLIE_TAP_COUNT_KEY = "ollieTapCount";
function getOllieTapCount() {
  try {
    return Number(localStorage.getItem(OLLIE_TAP_COUNT_KEY) || "0");
  } catch {
    return 0;
  }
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
  // The bento is React (src/progress/Bento.tsx); a tile opens its sheet here.
  setBentoHooks({
    openDetail: (key) => {
      openProgressDetail(key);
      vibrate(8);
    },
    // Reuses the Settings-open flow verbatim (the header gear's own button)
    // rather than duplicating its "targets not loaded yet" retry logic.
    openTargets: () => el("settings-btn").click(),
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
  el("progress-retention-note").textContent = t("progress.retentionNote", { days: lastTrends.days.length });
  // Phase 2 — the heavy per-domain views (calorie / weight / measurement
  // charts, macro rows, daily history, muscle heatmap, top foods, analytics)
  // render inside #progress-detail-sheet only, on tile tap — see
  // openProgressDetail / renderDetailSection. They cost nothing on a plain
  // tab paint now. renderBento() paints the always-visible glanceable
  // summary tiles; renderDetailSection re-runs for whichever detail sheet is
  // open so a live food log still updates it.
  // The milestone shelf (src/progress/Milestones.tsx) reads these.
  const body = getBody();
  setMilestoneStats(
    milestoneStats({
      days: lastTrends.days,
      targets: currentTargets,
      logs: lastLogs,
      streak,
      weighInsCount: body.weights?.length || 0,
      measurementsCount: body.measurements?.length || 0,
      savedMealsCount: lastSavedMeals?.length || 0,
      sessions: getCachedSessions(),
      ollieTapCount: getOllieTapCount(),
    }),
    consistencyScore(lastTrends.days, streak),
  );
  // The Calories and Macros sections (src/progress/TrendSections.tsx) read
  // these. The store keeps copies, since syncLiveTotals patches the days in
  // place, and ignores a paint that changes nothing.
  setTrends({ days: lastTrends.days, targets: currentTargets, logs: lastLogs, frozenDate: freezeAppliedDate });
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
  // and through the stores the bento (3.4c) and the milestone shelf (3.4d)
  // — and index.html ships the static ones with zero-state markup underneath
  // (`<span id="momentum-score">0`),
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
  // Otherwise the next account's first shelf would "newly earn" every
  // milestone the previous account did not have, confetti included.
  resetMilestones();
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
  initSuggestions({
    onLogFood: (mealId) => {
      const meal = (lastSavedMeals || []).find((m) => m.id === mealId);
      if (meal) onLogSuggestedMeal?.(meal);
    },
  });

  el("sunday-checkin-dismiss").addEventListener("click", dismissSundayCheckin);

  // A Daily History row opens that day's entries (app.js's day-detail sheet).
  setTrendsHooks({ onDayClick });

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
      m.mountBento();
      m.mountMilestones();
    })
    .catch(() => showToast(t("common.openFailed"), "error"));

  onLanguageChange(renderFromCache);
}
