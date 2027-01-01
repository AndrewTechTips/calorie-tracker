// The Progress tab's entry. src/app/lazy.ts imports this and calls the same five
// functions it always did: initProgress once, renderProgress on every open (and
// the boot warm-up), syncLiveTotals on every food-log change, setPulsePet when
// Ollie's mood moves, resetProgress at sign-out.
//
// Everything on the tab is React now (mount.tsx). What is left here is the
// data: fetching the week, keeping the trends in step with the app's live
// food logs, and publishing into the stores the islands read, plus what a
// detail sheet does as it opens (measure its charts, refresh its analytics).
import { styled } from "../app/screenStyles";
import { api } from "../api/api";
import { setContext as setAiCoachContext } from "../coach/coachInsight";
import { t } from "../i18n/runtime";
import { computeWeightForecast } from "../lib/nutritionMath";
import { fadeOutSkeleton, showSkeleton } from "../components/skeleton";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { runOrDeferDuringSwipe } from "../shell/swipeState";
import { thisVisit } from "../data/accountStorage";
import { cacheSessionUser } from "../data/persist";
import { localDateStr } from "../lib/dates";
import { ollieTaps } from "../coach/ollieTaps";
import { checkBadges } from "../coach/wardrobe";
import { getCachedSessions, loadWorkoutSessions } from "../train/index";
import { renderAnalyticsInsights, resetAnalytics } from "./analytics";
import { type BentoTile, setBentoHooks } from "./bentoHooks";
import { getBody, remeasureBodyCharts, resetBody, setBodyHooks, setMeasurements, setWeights, subscribeBody } from "./bodyStore";
import { getDetail, openDetail, resetDetail, setDetailOpenedHook } from "./detailStore";
import { consistencyScore, milestoneStats } from "./milestonesMath";
import { resetMilestones, setMilestoneStats } from "./milestonesStore";
import { shellHost } from "../shell/shellHost";
import { resetPulse, setPulseMood } from "./pulse";
import { bestStreak, type DayTotal, dayTotals, onTarget, streakOn, targetOn } from "../dashboard/streak";
import type { TrendDay, TrendLog, TrendTargets } from "./trendsMath";
import { remeasureTrendCharts, resetTrends, setTrends, setTrendsHooks } from "./trendsStore";
import { maybeSnapshotWeek, setWeekHistoryOwner } from "./weekHistory";

type Targets = (TrendTargets & { daily_water_ml?: number | null; recent_days?: readonly DayTotal[] }) | null;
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

// ---------------------------------------------------------------------------
// The shared detail sheet (DetailSheet.tsx). A bento tile opens it on its
// domain; this is what happens as it opens.
// ---------------------------------------------------------------------------

/** The section on screen, if the sheet is open: a live log keeps it current. */
function detailSheetOpenKey(): BentoTile | null {
  const { open, key } = getDetail();
  return open ? key : null;
}

/** The React sections render from their stores; an open only has to let the
 *  charts and lists measure the width the sheet is laid out at. */
function renderDetailSection(key: BentoTile) {
  if (key === "calories" || key === "macros") {
    if (lastTrends) remeasureTrendCharts();
  } else if (key === "weight") {
    // The forecast line measures on this too, with or without the week.
    remeasureBodyCharts();
  }
}

function onDetailOpened(key: BentoTile) {
  // The sheet is already laid out (openSheet ran in this same task), so the
  // content is right from the entrance's first frame; measured once more
  // when layout has settled.
  renderDetailSection(key);
  requestAnimationFrame(() => renderDetailSection(key));
  // Adaptive goals (Calories) and the forecast (Weight) are fetched fresh
  // each time they are opened, as they always were.
  if (key === "calories" || key === "weight") renderAnalyticsInsights();
}

function initDetailSheet() {
  setDetailOpenedHook(onDetailOpened);
  setBentoHooks({
    openDetail: (key) => {
      openDetail(key);
      vibrate(8);
    },
    openTargets: () => shellHost.openSettings("targets"),
  });
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

/** The days behind, with the target each had (src/app/render.ts's too). */
const pastDays = (today: string) => (currentTargets?.recent_days ?? []).filter((day) => day.date < today);

function renderFromCache() {
  if (!lastTrends) return;
  if (islandsReady) fadeOutSkeleton("progress-skeleton");
  const days = lastTrends.days;
  // The streak is still computed (milestones, the consistency score, the
  // history's frozen day); Momentum is a separate, more forgiving read of the
  // same days.
  const today = days[days.length - 1]?.date ?? localDateStr();
  const totals = dayTotals(
    pastDays(today),
    days.map((d) => ({ log_date: d.date, calories: d.calories })),
    currentTargets,
    today,
  );
  const { days: streak, bridged } = streakOn(totals, today);
  // Record the week if a new one has begun (a no-op except once a week).
  setWeekHistoryOwner(cacheSessionUser());
  maybeSnapshotWeek(days, currentTargets);
  const body = getBody();
  const stats = milestoneStats({
    days,
    targets: currentTargets,
    logs: lastLogs,
    bestStreak: bestStreak(totals, today),
    weighInsCount: body.weights?.length || 0,
    measurementsCount: body.measurements?.length || 0,
    savedMealsCount: lastSavedMeals?.length || 0,
    sessions: getCachedSessions(),
    ollieTapCount: ollieTaps(),
  });
  setMilestoneStats(stats, consistencyScore(days, streak));
  // Ollie's clothes: only these days say how the water and the fibre went.
  checkBadges({ measurements: stats.measurementsCount, fiberDays: stats.fiberStreak, waterDays: stats.waterStreak, careDays: stats.petCareStreak });
  // The hero, the Calories and Macros sections and the retention note read
  // these. The store copies the days (syncLiveTotals patches them in place)
  // and ignores a paint that changes nothing.
  setTrends({ days, targets: currentTargets, logs: lastLogs, frozenDate: bridged[0] ?? null });
  const openKey = detailSheetOpenKey();
  if (openKey) renderDetailSection(openKey);
}

/** Keeps the week's per-day totals in step with a food log added, edited or
 *  deleted for ANY day in the window, from the app's own state.logs (already
 *  the whole window), with the same per-date sums and ±10% adherence as the
 *  backend's compute_trends. A no-op until the tab has data. */
export function syncLiveTotals(logs: TrendLog[]): void {
  lastLogs = logs;
  if (!lastTrends) return;
  const had = new Map(pastDays(lastTrends.days[lastTrends.days.length - 1]?.date ?? localDateStr()).map((day) => [day.date, day.target]));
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
    day.adherent = onTarget(day.calories, had.get(day.date) ?? targetOn(currentTargets, day.date, day.calories));
  }
  renderFromCache();
}

/** `logs`/`savedMeals`: the app's own state (src/data/appState.ts), so nothing is fetched twice.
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

  const here = thisVisit();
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
    // Another account's by now: not on its tab, and nothing of it for its Ollie.
    if (!here()) return;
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
    if (here() && !hadCache && !silent) showToast((err as Error).message || t("toast.someDataFailed"), "error");
  }
}

/** Ollie's effective mood, from src/app/render.ts. */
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
  resetAnalytics();
  // closeAllSheets() has already closed it; this forgets which tile it was.
  resetDetail();
  setWeekHistoryOwner(null);
  setAiCoachContext({ weightForecast: null });
  showSkeleton("progress-skeleton");
}

export function initProgress({
  onDayClick,
}: {
  onDayClick?: (day: TrendDay) => void;
} = {}): void {
  initScrollBlurPause();
  initDetailSheet();
  // A Daily History row opens that day's entries (src/log/dayDetail.ts).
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
  styled(import("./mount"))
    .then((m) => {
      m.mountTop();
      m.mountDetail();
      m.mountBento();
      m.mountMilestones();
    })
    .catch(() => showToast(t("common.openFailed"), "error"))
    .finally(() => {
      islandsReady = true;
      if (lastTrends) fadeOutSkeleton("progress-skeleton");
    });
}
