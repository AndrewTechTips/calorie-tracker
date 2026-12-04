// The Progress tab's entry (UPGRADE_PLAN.md Phase 3.4e; was js/progress.js,
// now deleted). js/app.js lazy-imports this and calls the same five functions
// it always did: initProgress once, renderProgress on every open (and the
// boot warm-up), syncLiveTotals on every food-log change, setPulsePet when
// Ollie's mood moves, resetProgress at sign-out.
//
// Everything on the tab is React now (mount.tsx). What is left here is the
// data: fetching the week, keeping the trends in step with the app's live
// food logs, and publishing into the stores the islands read. The shared
// detail sheet's shell (which section shows, its title, the info button) is
// still driven from here until it moves to React with analytics in 3.4f.
import { api } from "../../js/api.js";
import { setContext as setAiCoachContext } from "../../js/aiCoach.js";
import { t } from "../../js/i18n.js";
import { computeWeightForecast } from "../../js/nutritionMath.js";
import { computeStreakWithFreeze } from "../../js/streakFreeze.js";
import { initSuggestions } from "../../js/suggestions.js";
import { closeSheet, fadeOutSkeleton, openSheet, runOrDeferDuringSwipe, showSkeleton, showToast, vibrate } from "../../js/ui.js";
import { cacheSessionUser } from "../data/persist";
import { getCachedSessions, loadWorkoutSessions } from "../train/index";
import { type BentoTile, setBentoHooks } from "./bentoHooks";
import { getBody, remeasureBodyCharts, resetBody, setBodyHooks, setMeasurements, setWeights, subscribeBody } from "./bodyStore";
import { openCardInfo } from "./cardInfo";
import { consistencyScore, milestoneStats } from "./milestonesMath";
import { resetMilestones, setMilestoneStats } from "./milestonesStore";
import { resetPulse, setPulseMood } from "./pulse";
import { TARGET_TOLERANCE, type TrendDay, type TrendLog, type TrendTargets } from "./trendsMath";
import { remeasureTrendCharts, resetTrends, setTrends, setTrendsHooks } from "./trendsStore";
import { maybeSnapshotWeek, setWeekHistoryOwner } from "./weekHistory";

type Targets = (TrendTargets & { daily_water_ml?: number | null }) | null;
interface Trends {
  days: TrendDay[];
}
interface SavedMeal {
  id: string;
}

const el = (id: string) => document.getElementById(id);

// Kept so a weigh-in, a live log or a language switch repaints from what is
// already here instead of refetching.
let currentTargets: Targets = null;
let lastTrends: Trends | null = null;
let lastLogs: TrendLog[] | null = null;
let lastSavedMeals: SavedMeal[] | null = null;
/** The islands are mounted: the skeleton may go. Before that, fading it
 *  would show an empty tab for a moment. */
let islandsReady = false;

// Lifetime taps on Ollie, written by ollie3d.js into this same key (see its
// OLLIE_TAP_COUNT_KEY for why a shared key and not an import): the
// ollieFirstHello and ollieDevotedFriend milestones.
const OLLIE_TAP_COUNT_KEY = "ollieTapCount";
function getOllieTapCount(): number {
  try {
    return Number(localStorage.getItem(OLLIE_TAP_COUNT_KEY) || "0");
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// The shared detail sheet's shell (#progress-detail-sheet). A bento tile
// opens it on its domain; the sections themselves are React.
// ---------------------------------------------------------------------------

const DETAIL_CONFIG: Record<BentoTile, { titleKey: string; infoKey: string }> = {
  calories: { titleKey: "progress.calorieTrendTitle", infoKey: "calories" },
  macros: { titleKey: "progress.macroHeatmapTitle", infoKey: "macros" },
  weight: { titleKey: "progress.weightSectionTitle", infoKey: "weight" },
  training: { titleKey: "progress.groupTraining", infoKey: "workout" },
};

/** The section on screen, if the sheet is open: a live log keeps it current. */
function detailSheetOpenKey(): string | null {
  if (el("progress-detail-sheet")?.hidden !== false) return null;
  return document.querySelector<HTMLElement>("#progress-detail-sheet .progress-detail-section:not([hidden])")?.dataset.section ?? null;
}

/** The React sections render from their stores; an open only has to let the
 *  charts and lists measure the width the sheet is laid out at. */
function renderDetailSection(key: string) {
  if (!lastTrends) return;
  if (key === "calories" || key === "macros") remeasureTrendCharts();
  else if (key === "weight") remeasureBodyCharts();
}

// js/app.js refreshes the analytics blocks (adaptive goals in Calories, the
// forecast in Weight) when their sheet opens.
let onDetailSheetOpenCb: ((key: string) => void) | null = null;

function openProgressDetail(key: BentoTile) {
  const cfg = DETAIL_CONFIG[key];
  if (!cfg) return;
  for (const section of document.querySelectorAll<HTMLElement>("#progress-detail-sheet .progress-detail-section")) {
    section.hidden = section.dataset.section !== key;
  }
  const title = el("progress-detail-title");
  if (title) title.textContent = t(cfg.titleKey);
  const info = el("progress-detail-info-btn");
  if (info) info.dataset.infoKey = cfg.infoKey;
  openSheet("progress-detail-sheet");
  // Synchronous: openSheet lays the sheet out in this same task, so the
  // content is on screen from the entrance's first frame; measured once more
  // when layout has settled.
  renderDetailSection(key);
  requestAnimationFrame(() => renderDetailSection(key));
  onDetailSheetOpenCb?.(key);
}

function initDetailSheet() {
  setBentoHooks({
    openDetail: (key) => {
      openProgressDetail(key);
      vibrate(8);
    },
    // The header gear's own button, so its "targets not loaded yet" retry is
    // not duplicated.
    openTargets: () => el("settings-btn")?.click(),
  });
  el("progress-detail-info-btn")?.addEventListener("click", () => {
    const key = el("progress-detail-info-btn")?.dataset.infoKey;
    if (key) openCardInfo(key);
  });
  // "Open Diary" navigates to a full-screen view (src/train/): close the
  // sheet first so it is not left open behind it. Capture phase, so this runs
  // before that opener locks scroll again.
  el("progress-detail-sheet")?.addEventListener(
    "click",
    (e) => {
      if ((e.target as Element | null)?.closest("#workout-diary-open-btn")) closeSheet("progress-detail-sheet");
    },
    true,
  );
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

function renderFromCache() {
  if (!lastTrends) return;
  if (islandsReady) fadeOutSkeleton("progress-skeleton");
  const days = lastTrends.days;
  // The streak is still computed (milestones, the consistency score, the
  // history's frozen day); Momentum is a separate, more forgiving read of the
  // same days.
  const { streak, freezeAppliedDate } = computeStreakWithFreeze(days);
  // Record the week if a new one has begun (a no-op except once a week).
  setWeekHistoryOwner(cacheSessionUser());
  maybeSnapshotWeek(days, currentTargets);
  const body = getBody();
  setMilestoneStats(
    milestoneStats({
      days,
      targets: currentTargets,
      logs: lastLogs,
      streak,
      weighInsCount: body.weights?.length || 0,
      measurementsCount: body.measurements?.length || 0,
      savedMealsCount: lastSavedMeals?.length || 0,
      sessions: getCachedSessions(),
      ollieTapCount: getOllieTapCount(),
    }),
    consistencyScore(days, streak),
  );
  // The hero, the Calories and Macros sections and the retention note read
  // these. The store copies the days (syncLiveTotals patches them in place)
  // and ignores a paint that changes nothing.
  setTrends({ days, targets: currentTargets, logs: lastLogs, frozenDate: freezeAppliedDate });
  const openDetail = detailSheetOpenKey();
  if (openDetail) renderDetailSection(openDetail);
}

/** Keeps the week's per-day totals in step with a food log added, edited or
 *  deleted for ANY day in the window, from the app's own state.logs (already
 *  the whole window), with the same per-date sums and ±10% adherence as the
 *  backend's compute_trends. A no-op until the tab has data. */
export function syncLiveTotals(logs: TrendLog[]): void {
  lastLogs = logs;
  if (!lastTrends) return;
  const targetCalories = currentTargets?.daily_calories || 0;
  const byDate = new Map<string, { calories: number; protein: number; carbs: number; fats: number }>();
  for (const log of logs) {
    const acc = byDate.get(log.log_date) || { calories: 0, protein: 0, carbs: 0, fats: 0 };
    acc.calories += log.calories;
    acc.protein += log.protein;
    acc.carbs += log.carbs;
    acc.fats += log.fats;
    byDate.set(log.log_date, acc);
  }
  for (const day of lastTrends.days) {
    const acc = byDate.get(day.date);
    day.calories = acc?.calories || 0;
    day.protein = acc?.protein || 0;
    day.carbs = acc?.carbs || 0;
    day.fats = acc?.fats || 0;
    day.adherent = byDate.has(day.date) && Math.abs(day.calories - targetCalories) <= targetCalories * TARGET_TOLERANCE;
  }
  renderFromCache();
}

/** `logs`/`savedMeals`: app.js's own state, so nothing is fetched twice.
 *  `silent` (the boot warm-up): no error toast for a tab nobody opened. */
export async function renderProgress(
  targets?: Targets,
  logs?: TrendLog[] | null,
  savedMeals?: SavedMeal[] | null,
  { silent = false } = {},
): Promise<void> {
  if (targets) currentTargets = targets;
  if (logs) lastLogs = logs;
  if (savedMeals) lastSavedMeals = savedMeals;

  const hadCache = !!lastTrends;
  // Cache first, and synchronously: a swipe toward this tab reaches here in a
  // microtask before the first frame, so the incoming pane already carries
  // real data the first time it is visible. Deferring it once made the pane
  // slide in reading 0 and broke the hero's entrance.
  renderFromCache();

  try {
    const [trends, weights, measurements] = await Promise.all([
      api.getTrends() as Promise<Trends>,
      api.listWeight(),
      api.listMeasurements(),
      loadWorkoutSessions(),
    ]);
    lastTrends = trends;
    setWeights(weights);
    setMeasurements(measurements);
    // The fetch may land mid-swipe: queued until the drag settles. The live
    // logs go back on top, because GET /trends can lag an optimistic add the
    // client already shows.
    runOrDeferDuringSwipe(() => (lastLogs ? syncLiveTotals(lastLogs) : renderFromCache()));
  } catch (err) {
    // A cache hit means the user is looking at last-known-good data: no
    // toast over it, and never for the silent boot warm-up.
    if (!hadCache && !silent) showToast((err as Error).message || t("toast.someDataFailed"), "error");
  }
}

/** Ollie's effective mood, from app.js's syncPet(). */
export function setPulsePet(pet: { mood?: string | null } | null | undefined): void {
  setPulseMood(pet?.mood);
}

// Pauses this tab's backdrop blur while it scrolls (style.css's
// `#view-progress.progress-scrolling`): ~9 stacked blur surfaces resampling
// content moving under them every frame. #app is the scroll container.
let scrollSettleTimer = 0;
function initScrollBlurPause() {
  const app = el("app");
  const view = el("view-progress");
  if (!app || !view) return;
  app.addEventListener(
    "scroll",
    () => {
      if (view.hidden) return;
      view.classList.add("progress-scrolling");
      clearTimeout(scrollSettleTimer);
      scrollSettleTimer = window.setTimeout(() => view.classList.remove("progress-scrolling"), 150);
    },
    { passive: true },
  );
}

/** Sign-out: everything here belongs to the account that is leaving. The
 *  tab paints its cache before refetching, so without this the next account
 *  would see this one's first. The skeleton covers the tab again. */
export function resetProgress(): void {
  currentTargets = null;
  lastTrends = null;
  lastLogs = null;
  lastSavedMeals = null;
  // Otherwise the next account's first shelf would "newly earn" every
  // milestone this one did not have.
  resetMilestones();
  resetPulse();
  resetBody();
  resetTrends();
  setWeekHistoryOwner(null);
  setAiCoachContext({ weightForecast: null });
  showSkeleton("progress-skeleton");
}

export function initProgress({
  onDayClick,
  onLogSuggestedMeal,
  onDetailSheetOpen,
}: {
  onDayClick?: (day: TrendDay) => void;
  onLogSuggestedMeal?: (meal: SavedMeal) => void;
  onDetailSheetOpen?: (key: string) => void;
} = {}): void {
  onDetailSheetOpenCb = onDetailSheetOpen || null;
  initScrollBlurPause();
  initDetailSheet();
  // app.js owns logging a saved meal; this only finds it by id.
  initSuggestions({
    onLogFood: (mealId: string) => {
      const meal = (lastSavedMeals || []).find((m) => m.id === mealId);
      if (meal) onLogSuggestedMeal?.(meal);
    },
  });
  // A Daily History row opens that day's entries (app.js's day-detail sheet).
  setTrendsHooks({ onDayClick });
  // A weigh-in or measurement saved reloads the tab; every change to the
  // weigh-ins keeps the AI Coach's forecast current, sheet open or not.
  setBodyHooks({ refresh: () => renderProgress() });
  let forecastFor: unknown = null;
  subscribeBody(() => {
    const { weights } = getBody();
    if (!weights || weights === forecastFor) return;
    forecastFor = weights;
    setAiCoachContext({ weightForecast: computeWeightForecast([...weights].reverse()) });
  });
  import("./mount")
    .then((m) => {
      m.mountTop();
      m.mountBody();
      m.mountTrends();
      m.mountBento();
      m.mountMilestones();
    })
    .catch(() => showToast(t("common.openFailed"), "error"))
    .finally(() => {
      islandsReady = true;
      if (lastTrends) fadeOutSkeleton("progress-skeleton");
    });
}
