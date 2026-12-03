// The Discover tab — recipes (curated static catalog), workout plans
// (curated static catalog) + a live exercise-library search (wger.de), and
// a live product search (Open Food Facts). See backend/routers/discover.py
// and backend/data/discover_data.py for the server side of all four.
// React since UPGRADE_PLAN.md Phase 3.3a-c (src/discover/): the Workouts and
// Products panels, the recipe search / shelves / collections, the recipe,
// plan and exercise detail sheets, Tonight's pick and the "More that fit"
// rail. Still here until 3.3d-e: the cooked counter and rotation, the weekly
// challenge, cook mode and the type tabs.
import { api } from "./api.js";
import { closeSheet, escapeHtml, openSheet, runOrDeferDuringSwipe, showToast, wirePillTabs } from "./ui.js";
import { getLanguage, onLanguageChange, t } from "./i18n.js";
import {
  CARD_IMAGE_WIDTH,
  DEFAULT_RECIPE_ICON,
  ICON_COLOR,
  ICONS,
  wikimediaThumb,
} from "../src/discover/art";
import { setFitContext } from "../src/discover/discoverStore";
import { clamp01 } from "../src/discover/fit";
import { tagLabel } from "../src/discover/labels";
import { discoverTabOpened, mountDiscover, showDiscoverPanel } from "../src/discover/mount";
import { getBaselineRecipes, persistRecipeLog, scaleServing, setRecipeHooks } from "../src/discover/recipes";

const el = (id) => document.getElementById(id);

// Recipes have no goal filter any more: the Bulk/Cut/Maintain chips above
// the recipe grid were removed in the Cook Mode redesign (2026-08-31), and
// their state lingered here unused. Workout plans still have theirs.
let onDataChanged = null;

// Tonight's pick and the rail are React (src/discover/FitPicks.tsx, ranked by
// src/discover/fit.ts). app.js pushes { remaining, goalType, trainedToday,
// loggedToday } on every render; a bare remaining-macros object (the older
// call shape) is still accepted.
export function setDiscoverContext(ctx) {
  setFitContext(ctx && "remaining" in ctx ? ctx : { remaining: ctx });
}

// Weekly-challenge eyebrow (renderChallenge below), in the same
// stroke/currentColor line-icon language as ICONS.
const TROPHY_ICON =
  '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 4h10v4a5 5 0 01-10 0V4z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M17 5h2.4a1 1 0 011 1c0 2-1.4 3.6-3.6 3.9M7 5H4.6a1 1 0 00-1 1c0 2 1.4 3.6 3.6 3.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M12 13v3M9 20h6M10 20a2 2 0 014 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---------------------------------------------------------------------------
// Shared card builder (the rail and rotation cards; src/discover/
// DiscoverCard.tsx is the React twin) — the real photo when there is one,
// falling back to the category's icon when there is none or it fails.
// ---------------------------------------------------------------------------
function placeholderHtml(iconKey) {
  return `<div class="discover-card-image-placeholder discover-icon-${ICON_COLOR[iconKey] || "protein"}">${ICONS[iconKey]}</div>`;
}

function buildCard({ imageUrl, icon, name, meta, tags, badge, onClick }) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "discover-card";
  const iconKey = icon && ICONS[icon] ? icon : DEFAULT_RECIPE_ICON;
  const imageHtml = imageUrl
    ? `<img class="discover-card-image discover-card-image-loading" src="${imageUrl}" alt="" loading="lazy" decoding="async" />`
    : placeholderHtml(iconKey);
  const tagsHtml = tags?.length
    ? `<div class="discover-card-tags">${tags
        .slice(0, 2)
        .map((tg) => `<span class="discover-card-tag">${escapeHtml(tagLabel(tg))}</span>`)
        .join("")}</div>`
    : "";
  // Tags render first (a category cue at a glance, magazine-cover style),
  // then the name, then the supporting meta line — see .discover-card-body's
  // own comment in style.css for why this whole block now overlays the
  // photo's bottom edge instead of sitting in a separate panel below it.
  const badgeHtml = badge ? `<span class="discover-card-badge">${escapeHtml(badge)}</span>` : "";
  card.innerHTML = `
    ${imageHtml}
    ${badgeHtml}
    <div class="discover-card-body">
      ${tagsHtml}
      <span class="discover-card-name">${escapeHtml(name)}</span>
      <span class="discover-card-meta">${escapeHtml(meta)}</span>
    </div>
  `;
  // A skeleton-shimmer background (discover-card-image-loading, CSS-only)
  // shows until the image actually paints, then fades in — smoother than
  // the previous abrupt pop-in against a flat placeholder color. A 404/
  // broken upstream photo (Wikimedia/wger URLs are hotlinked third-party
  // content this app doesn't control) swaps to the same icon-placeholder
  // treatment used for content with no photo at all, instead of the
  // browser's default broken-image glyph.
  const img = card.querySelector(".discover-card-image");
  if (img) {
    img.addEventListener("load", () => img.classList.remove("discover-card-image-loading"), { once: true });
    img.addEventListener(
      "error",
      () => {
        img.outerHTML = placeholderHtml(iconKey);
      },
      { once: true },
    );
  }
  card.addEventListener("click", onClick);
  return card;
}

// ---------------------------------------------------------------------------
// M6 — "Closing the loop" activity: the "X of N cooked" progress counter
// and the "Your rotation" 1-tap re-log rail, both fed by
// GET /discover/activity (a read-time rollup of daily_logs.discover_recipe_id
// over the retained window — see backend/services/discover_service.py, so
// "cooked" means "cooked recently", the same window cap streaks/trends
// already carry). Fetched once per Discover open and again right after a
// recipe log; cached in-session so a repeat open is cheap. Fully
// best-effort: any failure (offline, a backend without the migration yet)
// just leaves both surfaces hidden, never a toast — this is a progress
// ornament, not a core surface.
// ---------------------------------------------------------------------------
let activitySummary = null;
let activityInFlight = null;

async function renderActivity({ force = false } = {}) {
  if (force) activitySummary = null;
  if (!activitySummary && !activityInFlight) {
    activityInFlight = api
      .getDiscoverActivity()
      .then((data) => {
        activitySummary = data;
      })
      .catch(() => {
        /* leave whatever's already painted — no counter this time */
      })
      .finally(() => {
        activityInFlight = null;
      });
  }
  await activityInFlight;
  await paintActivity();
}

async function paintActivity() {
  const counterHost = el("discover-cooked");
  const rotationHost = el("discover-rotation");
  const summary = activitySummary;
  if (!summary) {
    counterHost.hidden = true;
    rotationHost.hidden = true;
    return;
  }

  // Counter — shown once at least one recipe has actually been cooked, so a
  // brand-new user never sees a slightly deflating "0 of 39".
  if (summary.cooked_count > 0 && summary.total_recipes > 0) {
    el("discover-cooked-count").textContent = t("discover.cookedCounter", {
      count: summary.cooked_count,
      total: summary.total_recipes,
    });
    el("discover-cooked-fill").style.transform = `scaleX(${clamp01(summary.cooked_count / summary.total_recipes)})`;
    counterHost.hidden = false;
  } else {
    counterHost.hidden = true;
  }

  // Rotation rail — only when there's a genuinely repeated recipe to
  // re-log, otherwise the whole section stays out of the way.
  const entries = summary.rotation || [];
  if (!entries.length) {
    rotationHost.hidden = true;
    return;
  }
  let recipes;
  try {
    recipes = await getBaselineRecipes();
  } catch {
    rotationHost.hidden = true;
    return;
  }
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const cards = entries
    .map((entry) => {
      const recipe = byId.get(entry.recipe_id);
      return recipe ? rotationCard(recipe, entry) : null;
    })
    .filter(Boolean);
  if (!cards.length) {
    rotationHost.hidden = true;
    return;
  }
  runOrDeferDuringSwipe(() => {
    rotationHost.hidden = false;
    el("discover-rotation-strip").replaceChildren(...cards);
  });
}

// A rotation card reuses the shared card look but its tap RE-LOGS the recipe
// (one standard serving) rather than opening the detail sheet — the whole
// point of the rail is friction-free re-logging of a meal you cook often.
function rotationCard(recipe, entry) {
  const card = buildCard({
    imageUrl: wikimediaThumb(recipe.image_url, CARD_IMAGE_WIDTH),
    icon: recipe.icon,
    name: recipe.name,
    meta: t("discover.rotationCookedTimes", { count: entry.times_cooked }),
    badge: t("discover.kcalBadge", { calories: Math.round(recipe.calories) }),
    onClick: () => relogRotationRecipe(recipe, card),
  });
  card.classList.add("discover-rotation-card");
  card.setAttribute("aria-label", t("discover.rotationRelogAria", { name: recipe.name }));
  return card;
}

async function relogRotationRecipe(recipe, card) {
  if (card.dataset.busy) return;
  card.dataset.busy = "1";
  card.classList.add("is-logging");
  try {
    // persistRecipeLog already fires Ollie's reaction and, through the
    // after-log hook set in initDiscover, refreshes the dashboard and
    // re-renders this rail.
    await persistRecipeLog(recipe, scaleServing(recipe, 1));
    showToast(t("discover.rotationRelogged"), "success");
  } catch (err) {
    showToast(err.message || t("discover.recipeLogFailed"), "error");
  } finally {
    // The rail may have been rebuilt underneath us by renderActivity — a
    // no-op on a now-detached node, which is fine.
    card.classList.remove("is-logging");
    delete card.dataset.busy;
  }
}

// ---------------------------------------------------------------------------
// M8 — Weekly challenge ("The Payoff"). One rotating goal per ISO week
// (backend/data/discover_data.py's DISCOVER_CHALLENGES), scored live by
// GET /discover/challenge from this week's daily_logs. Completing it heals
// one Ollie heart + banks a badge — but that reward is applied SERVER-SIDE
// by the pet sweep (backend/services/pet_scheduler.py); this card is a
// read-only progress view and never touches hearts / the adherence streak
// itself. Fetched once per Discover open and again right after a recipe log;
// session-cached so a repeat open is cheap. Best-effort: any failure
// (offline, a backend without the migration) just leaves the card hidden,
// never a toast — it's a payoff ornament, not a core surface.
// ---------------------------------------------------------------------------
let challengeState = null;
let challengeInFlight = null;
let lastChallengePaintKey = null;

async function renderChallenge({ force = false } = {}) {
  if (force) {
    challengeState = null;
    lastChallengePaintKey = null;
  }
  if (!challengeState && !challengeInFlight) {
    challengeInFlight = api
      .getDiscoverChallenge()
      .then((data) => {
        challengeState = data;
      })
      .catch(() => {
        /* leave whatever's painted — no challenge card this time */
      })
      .finally(() => {
        challengeInFlight = null;
      });
  }
  await challengeInFlight;
  paintChallenge();
}

function paintChallenge() {
  const host = el("discover-challenge");
  const s = challengeState;
  if (!s) {
    host.hidden = true;
    return;
  }
  // Once the backend has stamped completed_at, honour that even if a later
  // live progress recompute reads lower (a Discover log deleted after the
  // fact) — the heal isn't clawed back, so the bar shouldn't half-empty.
  const done = s.completed ? s.target : Math.min(s.progress, s.target);
  const ratio = s.completed ? 1 : s.target > 0 ? clamp01(s.progress / s.target) : 0;
  const status = !s.completed
    ? ""
    : s.heart_awarded
      ? t("discover.challengeCompleteHealed")
      : t("discover.challengeCompletePending");
  // Anti-flash guard: skip a rebuild that would produce byte-identical
  // markup (an unrelated re-render / repeated tab open) so the fill's
  // grow-in transition never replays. Language is in the key because the
  // title/description come back already localized from the backend.
  const paintKey = [
    getLanguage(),
    s.challenge_key,
    s.progress,
    s.target,
    s.completed ? 1 : 0,
    s.heart_awarded ? 1 : 0,
    s.earned_badge_count,
  ].join("|");
  if (paintKey === lastChallengePaintKey && !host.hidden) return;
  lastChallengePaintKey = paintKey;

  const badges =
    s.earned_badge_count > 0
      ? `<span class="discover-challenge-badges">${escapeHtml(
          t("discover.challengeBadgeCount", { count: s.earned_badge_count }),
        )}</span>`
      : "";
  runOrDeferDuringSwipe(() => {
    host.hidden = false;
    host.innerHTML = `
      <div class="discover-challenge-card${s.completed ? " is-complete" : ""}">
        <div class="discover-challenge-head">
          <span class="discover-challenge-eyebrow">${TROPHY_ICON}<span>${escapeHtml(t("discover.challengeEyebrow"))}</span></span>
          ${badges}
        </div>
        <p class="discover-challenge-title">${escapeHtml(s.title)}</p>
        <p class="discover-challenge-desc">${escapeHtml(s.description)}</p>
        <div class="discover-challenge-track"><div class="discover-challenge-fill"></div></div>
        <div class="discover-challenge-foot">
          <span class="discover-challenge-progress mono">${escapeHtml(t("discover.challengeProgress", { done, target: s.target }))}</span>
          <span class="discover-challenge-status">${escapeHtml(status)}</span>
        </div>
      </div>`;
    if (s.earned_badge_count > 0) {
      host
        .querySelector(".discover-challenge-badges")
        ?.setAttribute("title", t("discover.challengeBadgeCountAria", { count: s.earned_badge_count }));
    }
    host.querySelector(".discover-challenge-fill").style.transform = `scaleX(${ratio})`;
  });
}

// ===========================================================================
// M4 — Cook Mode: a full-screen, one-step-at-a-time cooking guide with a
// live portion scaler (rescales ingredient amounts + macro totals together)
// and per-step timers. 100% client-side; reuses the shared sheet infra
// (openSheet/closeSheet) for the scroll-lock + [data-close] plumbing.
// ===========================================================================
let cookRecipe = null;
// 0 = the ingredients/"get ready" panel, 1..N = instruction steps,
// N+1 = the finish/log panel.
let cookStep = 0;
let cookServings = 1;
const COOK_SERVING_OPTIONS = [0.5, 1, 2, 3, 4];
let cookWakeLock = null;
let cookTimer = null; // { remaining, total, id, done }

const COOK_CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const COOK_TIMER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="8" stroke="currentColor" stroke-width="1.7"/><path d="M12 9v4l2.5 2M9 2h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

const NICE_FRACTIONS = [
  [0.125, "⅛"],
  [0.25, "¼"],
  [1 / 3, "⅓"],
  [0.5, "½"],
  [2 / 3, "⅔"],
  [0.75, "¾"],
];

// Render a scaled quantity readably: whole-ish numbers as integers, small
// values as a unicode fraction where one lands close, otherwise ≤2 decimals
// with trailing zeros trimmed. Cooking amounts aren't lab-precise, so this
// leans toward "looks like a recipe" over exactness.
function formatAmount(value) {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  let fracGlyph = "";
  for (const [f, glyph] of NICE_FRACTIONS) {
    if (Math.abs(frac - f) < 0.06) {
      fracGlyph = glyph;
      break;
    }
  }
  if (fracGlyph) return whole > 0 ? `${whole}${fracGlyph}` : fracGlyph;
  if (value >= 10) return String(Math.round(value));
  const rounded = Math.round(value * 100) / 100;
  return String(rounded).replace(/\.?0+$/, "");
}

// Scale every standalone quantity in one ingredient line by `mult`.
// Handles integers, decimals, `a/b` fractions and `a-b` ranges; leaves
// non-quantity numbers (rare in ingredient lines) and unit words alone.
function scaleIngredientLine(line, mult) {
  if (mult === 1) return line;
  return line.replace(
    /(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)/g,
    (_match, fn, fd, r1, r2, n) => {
      if (fn !== undefined) return formatAmount((parseFloat(fn) / parseFloat(fd)) * mult);
      if (r1 !== undefined) return `${formatAmount(parseFloat(r1) * mult)}-${formatAmount(parseFloat(r2) * mult)}`;
      return formatAmount(parseFloat(n) * mult);
    },
  );
}

// Pull the first cook-time out of a step ("simmer 25 minutes",
// "3-4 minutes per side", "1.5-2 hours") → seconds, using the upper end of
// a range so nothing is under-cooked. Returns null when there's no usable
// duration or it's implausibly long/short for a kitchen timer.
function parseStepDuration(text) {
  const m = text.match(
    /(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/i,
  );
  if (!m) return null;
  const value = parseFloat(m[2] || m[1]);
  const unit = m[3].toLowerCase();
  const secs = unit.startsWith("h") ? value * 3600 : unit.startsWith("s") ? value : value * 60;
  if (secs < 30 || secs > 4 * 3600) return null;
  return Math.round(secs);
}

function cookMacroChips(p) {
  return `
    <div class="cook-macros">
      <span class="cook-macro cook-macro-cal">${p.calories}<small>${escapeHtml(t("discover.macroCalories"))}</small></span>
      <span class="cook-macro cook-macro-p">${formatAmount(p.protein)}g<small>${escapeHtml(t("discover.macroProtein"))}</small></span>
      <span class="cook-macro cook-macro-c">${formatAmount(p.carbs)}g<small>${escapeHtml(t("dashboard.macroAbbrCarbs"))}</small></span>
      <span class="cook-macro cook-macro-f">${formatAmount(p.fats)}g<small>${escapeHtml(t("dashboard.macroAbbrFats"))}</small></span>
    </div>`;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

async function acquireCookWakeLock() {
  try {
    cookWakeLock = (await navigator.wakeLock?.request("screen")) || null;
  } catch {
    cookWakeLock = null; // denied / unsupported / low battery — never fatal
  }
}
function releaseCookWakeLock() {
  cookWakeLock?.release?.().catch(() => {});
  cookWakeLock = null;
}
// Registered once (initDiscover), not per open — screen wake locks are
// auto-dropped when the tab is hidden, so re-take it when the user comes
// back to a still-open Cook Mode. No-ops entirely when the sheet is closed.
function onCookVisibility() {
  if (document.visibilityState === "visible" && !el("cook-mode-sheet").hidden && !cookWakeLock) acquireCookWakeLock();
}

function stopCookTimer() {
  if (cookTimer?.id) clearInterval(cookTimer.id);
  cookTimer = null;
}

function openCookMode(recipe) {
  cookRecipe = recipe;
  cookStep = 0;
  cookServings = 1;
  stopCookTimer();
  closeSheet("recipe-detail-sheet");
  el("cook-mode-name").textContent = recipe.name;
  renderCookPanel();
  openSheet("cook-mode-sheet");
  acquireCookWakeLock();
}

function closeCookMode() {
  stopCookTimer();
  releaseCookWakeLock();
  closeSheet("cook-mode-sheet");
  cookRecipe = null;
}

function cookGoto(step) {
  const total = cookRecipe?.instructions.length || 0;
  cookStep = Math.max(0, Math.min(total + 1, step));
  stopCookTimer(); // a timer belongs to the step it was started on
  renderCookPanel();
  el("cook-mode-stage").scrollTop = 0;
}

function renderCookPanel() {
  const recipe = cookRecipe;
  if (!recipe) return;
  const stage = el("cook-mode-stage");
  const nav = el("cook-mode-nav");
  const total = recipe.instructions.length;
  const servingMult = cookServings; // recipe fields are per single serving
  const batchMult = recipe.servings ? cookServings / recipe.servings : cookServings;

  // progress: ingredients(0) → steps(1..total) → finish(total+1)
  el("cook-mode-bar").style.transform = `scaleX(${(cookStep / (total + 1)).toFixed(4)})`;
  el("cook-mode-progress").textContent =
    cookStep === 0
      ? t("discover.cookGetReady")
      : cookStep > total
        ? t("discover.cookFinishLabel")
        : t("discover.cookStepCounter", { current: cookStep, total });

  if (cookStep === 0) {
    const p = scaleServing(recipe, servingMult);
    stage.innerHTML = `
      <div class="cook-panel">
        <p class="cook-kicker">${escapeHtml(t("discover.cookGetReady"))}</p>
        <div class="cook-portion">
          <span class="cook-portion-label">${escapeHtml(t("discover.cookYourPortion"))}</span>
          <div class="cook-portion-opts" role="group">
            ${COOK_SERVING_OPTIONS.map(
              (v) =>
                `<button type="button" class="cook-portion-opt${v === cookServings ? " is-active" : ""}" data-servings="${v}">${v === 0.5 ? "½" : v}</button>`,
            ).join("")}
          </div>
        </div>
        ${cookMacroChips(p)}
        <p class="cook-amounts-note">${escapeHtml(t("discover.cookAmountsFor"))}</p>
        <ul class="cook-ingredients">
          ${recipe.ingredients
            .map((line) => `<li>${escapeHtml(scaleIngredientLine(line, batchMult))}</li>`)
            .join("")}
        </ul>
      </div>`;
    nav.hidden = false;
    el("cook-mode-prev").hidden = true;
    el("cook-mode-next").textContent = t("discover.cookStart");
    return;
  }

  if (cookStep > total) {
    const p = scaleServing(recipe, servingMult);
    stage.innerHTML = `
      <div class="cook-panel cook-finish">
        <span class="cook-finish-icon">${COOK_CHECK_ICON}</span>
        <p class="cook-finish-title">${escapeHtml(t("discover.cookDoneTitle"))}</p>
        <p class="cook-finish-sub">${escapeHtml(t("discover.cookDoneSub"))}</p>
        ${cookMacroChips(p)}
        <button type="button" class="btn btn-primary btn-block cook-log-btn" id="cook-mode-log">${escapeHtml(
          t("discover.cookLogBtn", { servings: formatAmount(cookServings) }),
        )}</button>
        <button type="button" class="btn btn-ghost-sm cook-finish-close">${escapeHtml(t("common.close"))}</button>
      </div>`;
    nav.hidden = true;
    el("cook-mode-stage").querySelector(".cook-finish-close").onclick = closeCookMode;
    el("cook-mode-log").onclick = logCookedRecipe;
    return;
  }

  // An instruction step
  const text = recipe.instructions[cookStep - 1];
  const duration = parseStepDuration(text);
  stage.innerHTML = `
    <div class="cook-panel cook-step">
      <span class="cook-step-num mono">${cookStep}</span>
      <p class="cook-step-text">${escapeHtml(text)}</p>
      ${
        duration
          ? `<div class="cook-timer" id="cook-timer">
               <button type="button" class="cook-timer-btn" id="cook-timer-btn">${COOK_TIMER_ICON}<span id="cook-timer-label">${escapeHtml(
                 t("discover.cookStartTimer", { time: formatClock(duration) }),
               )}</span></button>
             </div>`
          : ""
      }
    </div>`;
  if (duration) el("cook-timer-btn").onclick = () => toggleCookTimer(duration);
  nav.hidden = false;
  el("cook-mode-prev").hidden = false;
  el("cook-mode-prev").textContent = t("discover.cookBack");
  el("cook-mode-next").textContent = cookStep === total ? t("discover.cookFinish") : t("discover.cookNext");
}

// One timer per step (see cookGoto's stopCookTimer). Cycles:
// idle → running → paused → running … and, once it fires, done → restart.
function toggleCookTimer(durationSeconds) {
  const label = el("cook-timer-label");
  const wrap = el("cook-timer");

  // Running → pause.
  if (cookTimer?.id && !cookTimer.done) {
    clearInterval(cookTimer.id);
    cookTimer.id = null;
    wrap.classList.remove("is-running");
    label.textContent = t("discover.cookResumeTimer", { time: formatClock(cookTimer.remaining) });
    return;
  }

  // Start fresh, resume from a pause, or restart after it finished.
  const remaining = cookTimer && !cookTimer.done && cookTimer.remaining > 0 ? cookTimer.remaining : durationSeconds;
  cookTimer = { remaining, total: durationSeconds, id: null, done: false };
  wrap.classList.remove("is-done");
  wrap.classList.add("is-running");
  label.textContent = formatClock(remaining);
  cookTimer.id = setInterval(() => {
    cookTimer.remaining -= 1;
    if (cookTimer.remaining <= 0) {
      clearInterval(cookTimer.id);
      cookTimer = { ...cookTimer, id: null, remaining: 0, done: true };
      wrap.classList.remove("is-running");
      wrap.classList.add("is-done");
      label.textContent = t("discover.cookTimerDone");
      try {
        navigator.vibrate?.([200, 100, 200, 100, 200]);
      } catch {
        /* no haptics API — the visual state change is enough */
      }
      return;
    }
    label.textContent = formatClock(cookTimer.remaining);
  }, 1000);
}

async function logCookedRecipe() {
  const btn = el("cook-mode-log");
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = t("discover.loggingRecipe");
  try {
    await persistRecipeLog(cookRecipe, scaleServing(cookRecipe, cookServings));
    showToast(t("discover.recipeLogged"), "success");
    closeCookMode();
  } catch (err) {
    showToast(err.message || t("discover.recipeLogFailed"), "error");
    btn.disabled = false;
    btn.textContent = original;
  }
}

// ---------------------------------------------------------------------------
// Eager media pre-fetch — see sw.js's "ironlog:warm-media-cache" message
// handler for the actual fetch/cache/evict logic (kept in one place, not
// duplicated here). This function's only job is deciding *which* photos are
// worth warming proactively: the curated POPULAR_EXERCISES thumbnails (an
// empty-query call to /discover/exercises/search returns exactly that list —
// see backend/routers/discover.py's own docstring), so a gym-basement/
// low-signal offline visit to Discover's exercise tab never opens onto a
// wall of blank cards, even on the very first time that tab is ever opened.
// Recipe/workout-plan photos are deliberately left to the "lazy" half of the
// strategy (the service worker's fetch-interception caches those the first
// time they're actually viewed online) rather than eagerly warmed here too —
// there's no equivalent "this is the default view" list for those the way
// POPULAR_EXERCISES is one for exercises.
//
// Fire-and-forget and fully best-effort: no loading state, no error surfaced
// to the user, and it's safe to call every app boot — an already-warm URL is
// a cheap cache.match() no-op on the service worker side, not a re-fetch.
// ---------------------------------------------------------------------------
async function warmDiscoverMediaCache() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.ready;
    const controller = navigator.serviceWorker.controller;
    if (!controller) return; // no SW controlling this page yet (e.g. very first load pre-reload) — next boot will catch it
    const exercises = await api.searchExercises({});
    // The card-thumbnail variant specifically (same wikimediaThumb transform
    // the exercise grid applies before setting an <img src>) — warming the raw,
    // untransformed image_url instead would cache a URL the grid never
    // actually requests, missing the point of pre-warming.
    const urls = exercises.map((ex) => wikimediaThumb(ex.image_url, CARD_IMAGE_WIDTH)).filter(Boolean);
    if (urls.length) controller.postMessage({ type: "ironlog:warm-media-cache", urls });
  } catch {
    // Network unavailable, SW unsupported/failed, etc. — never block or
    // surface an error for what's purely a background enhancement.
  }
}

// ---------------------------------------------------------------------------
export function initDiscover({ onDataChanged: onChanged } = {}) {
  onDataChanged = onChanged;
  warmDiscoverMediaCache();

  // A recipe log from React (the detail sheet) or from here (cook mode, the
  // rotation) refreshes the dashboard, then the cooked counter, the rotation
  // and the challenge bar (the cook may have advanced it; the server
  // recomputes it live).
  setRecipeHooks({
    afterLog: async () => {
      await onDataChanged?.();
      renderActivity({ force: true });
      renderChallenge({ force: true });
    },
    openCookMode,
  });

  // The React parts (src/discover/) load their lists on their first visit.
  mountDiscover().catch(() => showToast(t("common.openFailed"), "error"));
  wirePillTabs("discover-type-tabs", (type) => {
    ["recipes", "workouts", "products"].forEach((t) => (el(`discover-panel-${t}`).hidden = t !== type));
    showDiscoverPanel(type);
  });

  // Cook Mode (M4) — the sheet markup is static in index.html; wire its
  // chrome once here.
  el("cook-mode-close").addEventListener("click", closeCookMode);
  // #cook-mode-sheet carries .sheet-overlay, so app.js's generic
  // backdrop-click handler would hide it through closeSheet() alone — which
  // skips closeCookMode()'s teardown and leaks the screen wake lock + the
  // running step timer. A backdrop tap only lands on the overlay itself in
  // the scrim strip above the 100dvh sheet (visible while the mobile URL
  // bar is up); route that through the real close path too.
  el("cook-mode-sheet").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeCookMode();
  });
  el("cook-mode-prev").addEventListener("click", () => cookGoto(cookStep - 1));
  el("cook-mode-next").addEventListener("click", () => cookGoto(cookStep + 1));
  el("cook-mode-stage").addEventListener("click", (e) => {
    const opt = e.target.closest(".cook-portion-opt");
    if (!opt) return;
    cookServings = Number(opt.dataset.servings) || 1;
    renderCookPanel();
  });
  document.addEventListener("visibilitychange", onCookVisibility);

  // Recipes are localized server-side (src/discover/recipes.ts) — a language
  // switch means whatever's already rendered is now in the wrong language, so
  // force a re-fetch rather than relying on the usual "only load if empty"
  // lazy-load check. The React parts follow the language themselves.
  onLanguageChange(() => {
    // Repaint the cooked counter / rotation rail against the cached summary
    // — the counter copy and each rotation card's text run through t().
    if (!el("discover-panel-recipes").hidden) paintActivity();
    // The challenge title/description are localized server-side, so a
    // language switch needs a real refetch, not just a repaint.
    if (!el("discover-challenge").hidden) renderChallenge({ force: true });
    if (cookRecipe && !el("cook-mode-sheet").hidden) renderCookPanel();
  });

  // First real load happens when the Discover tab is actually opened (see
  // app.js's switchView), not here at boot — same lazy-load-on-first-visit
  // convention progress.js's data already follows, most sessions may never
  // open this tab at all.
}

export function onDiscoverTabOpened() {
  // The recipe shelves (React) load on the first open; a later one only
  // retries a catalog that never arrived.
  discoverTabOpened();
  // "X of N cooked" + "Your rotation" — session-cached, so this repaints
  // instantly on a repeat open and only hits the network the first time.
  renderActivity();
  // The weekly challenge bar ("The Payoff") — same session-cache pattern.
  renderChallenge();
}
