import { api, warmBackend } from "./api.js";
import { initAuth } from "./auth.js";
import { isBackdropTap } from "./backdrop.js";
import { supabaseClient } from "./supabaseClient.js";
import { localDateStr } from "./dates.js";
import {
  clearDraft as clearScanDraft,
  initScan,
  openScanSheetFresh,
  setDayLockContext as setScanDayLockContext,
  wasScanSheetOpenBeforeReload,
} from "../src/log/scan";
import { refreshThumbnailCache, replaceScanThumbnail } from "../src/log/scanThumbs";
import {
  clearManualDraft,
  getManual,
  getManualTargetDate,
  hasWorkoutTag,
  manualIngredients,
  openManual,
  resetManual,
  setManualBusy,
  setManualHooks,
} from "../src/log/manualStore";
import { mountManualForm } from "../src/log/manualMount";
import { initBackButton } from "./backButton.js";
import { destinationFromParam, takeBootDestination } from "../src/router/routes";
// perf audit Phase 2 — the Progress tab (src/progress/index.ts) and its analytics (src/progress/analytics.ts), src/coach/coachInsight.ts, src/coach/coachSheet.ts,
// mealSuggester.js and discover.js are no longer statically
// imported here. Each is dynamically import()'d the first time its own
// screen is actually opened — see the "Code-split modules" section below
// (loadProgressModule/loadDiscoverModule/loadMealSuggesterModule/
// loadCoachChatModule) for the loaders, and each of
// those functions' own comments for exactly which UI action triggers it.
// src/train/index.ts (was js/workouts/index.js) stays static below despite
// being on the original "defer this" list: it wires the always-visible
// dashboard routine banner and the Progress tab's training card, and
// loadWeeklyPlan() (src/train/weeklyPlan.ts, a small module with no React) is
// called unconditionally from this file's core loadAll(). src/log/IngredientsView.tsx (further
// below) stays static for the same class of reason: src/log/scan.ts, the core
// photo-scan flow, needs it unconditionally.
import {
  initTrain,
  loadWorkoutSessions,
  onTrainTabOpened,
  prewarmTrain,
  resetTrain,
  setOpenTrainTab,
} from "../src/train/index";
import { loadWeeklyPlan } from "../src/train/weeklyPlan";
import {
  canOfferReminders,
  initNotifications,
  loadNotificationState,
  resetNotificationState,
  turnOnDailyReminder,
} from "./notifications.js";
import { PetHud, resetPet } from "../src/coach/petModel";
import { maybeTriggerDamageControl, resetDamageControl, setDamageControlHooks } from "../src/coach/damageModel";
import { putBack } from "../src/data/undo";
import { initDay, showDay } from "../src/dashboard/day";
import { correctLog, deleteLog, findLog, finishDeletes, initFoodLogs, logFood, showChanged, unlog, withUnsent } from "../src/log/foodLogs";
import { initDayDetail, isDayOpen, logsPainted, openDay, resetDayDetail, shortDate } from "../src/log/dayDetail";
import { askHowToSave, closeSaveChoice, initSaveMeal, saveMeal } from "../src/log/saveMeal";
import { oneServing, servingsIn } from "../src/log/servings";
import { initCustomFood, openCustomFood, resetCustomFood } from "../src/pantry/customFood";
import { initPullToRefresh } from "../src/shell/pullRefresh";
import { initShell, setAddOpen, shellHost } from "../src/shell/shellHost";
import { initTabSwipe } from "../src/shell/tabSwipe";
import { initViews, runWithViewTransition, switchView } from "../src/shell/views";
import { showHeader } from "../src/shell/whoIsIn";
import { initWriteQueue, sendQueue, showQueue } from "../src/data/writeQueue";
import { cardKey, initJournal, leaveCard, showJournal } from "../src/dashboard/journal";
import { addWater, initWater, showWater, WATER_GLASS_ML } from "../src/dashboard/water";
import { readAccountItem, setAccount, writeAccountItem } from "../src/data/accountStorage";
import { openFastingSheet } from "../src/coach/fastingModel";
import {
  clearAllSavedMealStats,
  forgetSavedMealStat,
  loadSavedMealStats,
  recordSavedMealUse,
} from "./savedMealStats.js";
import {
  clearAllSavedMealPhotos,
  detachPhoto,
  reconcile as reconcileSavedMealPhotos,
  refreshSavedMealPhotos,
} from "./savedMealPhotos.js";
import { initScrollProgress } from "./scrollProgress.js";
import {
  animateItemRemoval,
  closeAllSheets,
  closeSheet,
  computeDailyTotals,
  deleteWithUndo,
  dropPendingDeletes,
  fadeOutSkeleton,
  initNumericInputGuards,
  initSheetDragToDismiss,
  openSheet,
  showToast,
  vibrate,
} from "./ui.js";
import { applyStaticTranslations, initI18n, onLanguageChange, registerDictionary, t } from "./i18n.js";
import { asImplicitIngredient } from "../src/log/ingredientsModel";
import {
  cacheFoodNames,
  getCachedFoodNames,
  clearDashboardSnapshot,
  clearWorkoutSessionsCache,
  currentQueueOwner,
  setQueueOwner,
} from "./db.js";
import { queryClient } from "../src/data/queryClient.ts";
import { initInstallPrompt } from "../src/settings/installPrompt.ts";
import { initTheme, resolvedTheme, setTheme } from "../src/settings/theme.ts";
import { registerTipsReset } from "../src/settings/tipsReset.ts";
import { registerStreakSource } from "../src/settings/streakSource.ts";
import { targetsPayload } from "../src/settings/targetsPayload.ts";
import {
  doneOnDevice as onboardingDoneOnDevice,
  markDoneOnDevice as markOnboardingDoneOnDevice,
  needsOnboarding,
  resumableDraft as onboardingResumable,
  valid as validOnboardingAnswer,
  waterFor as onboardingWaterFor,
} from "../src/onboarding/model.ts";
import {
  activateFirstSteps,
  enableTips,
  resetTips,
  showsFirstSteps,
  showsWhatsNew,
  tipPending,
  unhideFirstSteps,
} from "../src/onboarding/firstStepsModel.ts";
import { endCacheSession, startCacheSession } from "../src/data/persist.ts";
import {
  adoptCachedSlice,
  cachedBootSlice,
  fetchBootSlice,
  onExternalUpdate,
  publishLegacyState,
  resetBridge,
} from "../src/data/legacyBridge.ts";
import { fireConfetti } from "./confetti.js";
import { initPhotoStore, purgeStalePhotos } from "./photoStore.js";
import { initPhotoLightbox, openPhotoLightbox } from "./photoLightbox.js";
import { initPdfArchiveStore } from "./pdfArchiveStore.js";

const el = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Code-split modules — perf audit Phase 2
// ---------------------------------------------------------------------------
// the Progress tab (src/progress/, analytics included), the Discover tab, src/coach/mealSuggester.ts, src/coach/coachSheet.ts,
// and src/coach/coachInsight.ts are no longer statically imported by this
// file — each is fetched via a dynamic import() the first time its own
// screen is actually needed, instead of being parsed as part of the same
// synchronous bundle the dashboard's own critical path is in. Two trigger
// patterns:
//   1. A handler this file already owns (a nav-btn click, the FAB's
//      "Suggest a meal" option, the boot-time background warm-up below,
//      the sign-in flow) just `await`s or `.then()`s the loader inline.
//   2. loadCoachChatModule is different: src/coach/coachSheet.ts wires its OWN click
//      listeners on #ai-coach-btn/#status-banner internally, so there's no
//      "before proceeding" moment in THIS file to hook — see that loader's
//      own comment for the bootstrap-then-redispatch pattern it uses
//      instead.
// Every loader is memoized (a module-level `*LoadPromise`) so a second
// trigger reuses the same in-flight/settled promise rather than importing
// twice — and since each module's initX() is only ever called from inside
// that same memoization guard, there's no path to it running (and
// double-attaching its own click listeners) more than once.
//
// *ContextBridge below solves a different problem: render() (below) pushes
// fresh context into several of these modules on EVERY state mutation, not
// just while their screen is open — setAiCoachContext in particular feeds
// src/coach/petModel.ts's dashboard-triggered feed/hydrate celebration, which can
// fire before the user has ever opened AI Coach. A bridge queues the
// latest context in a plain variable while the target module isn't loaded
// yet, and forwards it to the module's real setContext() the moment that
// module finally loads — so a deferred module's first real render already
// has current context, not nothing. hasPushed (not just truthiness of
// `latest`) is what lets a legitimately falsy context value (e.g. a plain
// `false`/`0`) still forward correctly on bind.
function makeContextBridge() {
  let latest;
  let hasPushed = false;
  let realSetter = null;
  return {
    push(ctx) {
      latest = ctx;
      hasPushed = true;
      if (realSetter) realSetter(ctx);
    },
    bind(setter) {
      realSetter = setter;
      if (hasPushed) realSetter(latest);
    },
  };
}
const aiCoachContextBridge = makeContextBridge();
const discoverContextBridge = makeContextBridge();
const mealSuggesterContextBridge = makeContextBridge();
const mealSuggesterDayLockBridge = makeContextBridge();
const analyticsContextBridge = makeContextBridge();

// Set once loadProgressModule() resolves — lets render() (below) skip
// the Progress tab's syncLiveTotals() entirely while the module isn't loaded
// yet, rather than forcing it to load just to receive a data-sync call.
// Safe to skip: its own renderProgress() already does a full
// resync from scratch every time the Progress tab opens (see that
// function's own comment) — skipping the live sync before the module has
// ever loaded just means its first-ever render does a full resync instead
// of a live-synced one, exactly what always happened before this live sync
// existed.
let progressModuleRef = null;

let progressLoadPromise = null;
// Triggered by: the boot-time background warm-up (loadAll, below — fire-
// and-forget, unchanged from before this split, see its own comment for
// why), the Progress nav-btn (switchView), and the Progress-direction tab
// swipe's pre-drag preload. Bundles the analytics module in too — Adaptive Goal
// insights render inside the Progress tab, right alongside the Progress tab's
// own content (see switchView's existing "both fire together" comment,
// unchanged from before this split).
function loadProgressModule() {
  if (!progressLoadPromise) {
    progressLoadPromise = Promise.all([
      import("../src/progress/index"),
      import("../src/progress/analytics"),
      import("./i18n-chunks/progress-strings.js"),
      import("./i18n-chunks/analytics-strings.js"),
    ]).then(([progressMod, analyticsMod, progressDict, analyticsDict]) => {
      registerDictionary(progressDict);
      registerDictionary(analyticsDict);
      applyStaticTranslations();
      progressModuleRef = progressMod;
      analyticsContextBridge.bind(analyticsMod.setContext);
      progressMod.initProgress({
        onDayClick: openDay,
      });
      return { progressMod, analyticsMod };
    });
    progressLoadPromise.catch(() => {
      progressLoadPromise = null;
    });
  }
  return progressLoadPromise;
}

let discoverLoadPromise = null;
// The Pantry (src/pantry/): set once loadPantryModule() resolves.
let pantryModuleRef = null;
let pantryLoadPromise = null;

// Ready now's inputs (src/pantry/readyNow.ts): what is left of today's budget
// and the saved meals. Kept here so the Pantry module gets the latest the
// moment it loads, and pushed on every render that changes either. Either
// field may be omitted; the other keeps its last value.
let readyNowContext = { remaining: null, savedMeals: [] };
function setSuggestionsContext({ remaining, savedMeals } = {}) {
  if (remaining !== undefined) readyNowContext = { ...readyNowContext, remaining };
  if (savedMeals !== undefined) readyNowContext = { ...readyNowContext, savedMeals };
  pantryModuleRef?.setReadyNowContext(readyNowContext);
}
// Triggered by: the boot-time background warm-up (loadAll, below), the
// Discover nav-btn (switchView), and the Discover-direction tab swipe's
// pre-drag preload.
function loadDiscoverModule() {
  if (!discoverLoadPromise) {
    discoverLoadPromise = Promise.all([import("../src/discover/index"), import("./i18n-chunks/discover-strings.js")]).then(
      ([discoverMod, discoverDict]) => {
        registerDictionary(discoverDict);
        applyStaticTranslations();
        discoverContextBridge.bind(discoverMod.setDiscoverContext);
        discoverMod.initDiscover({ onDataChanged: loadAll });
        return discoverMod;
      }
    );
    discoverLoadPromise.catch(() => {
      discoverLoadPromise = null;
    });
  }
  return discoverLoadPromise;
}

let mealSuggesterLoadPromise = null;
// Triggered by the FAB add-sheet's "Suggest a meal" option (src/coach/
// mealSuggester.ts). Its strings register before the sheet mounts.
function loadMealSuggesterModule() {
  if (!mealSuggesterLoadPromise) {
    mealSuggesterLoadPromise = Promise.all([
      import("../src/coach/mealSuggester"),
      import("./i18n-chunks/mealSuggester-strings.js"),
    ]).then(async ([mealSuggesterMod, mealSuggesterDict]) => {
      registerDictionary(mealSuggesterDict);
      applyStaticTranslations();
      mealSuggesterContextBridge.bind(mealSuggesterMod.setContext);
      mealSuggesterDayLockBridge.bind(mealSuggesterMod.setDayLocked);
      await mealSuggesterMod.initMealSuggester({ logSuggestion: logMealSuggestion });
      return mealSuggesterMod;
    });
    // A failed chunk load (offline) may be retried by the next tap.
    mealSuggesterLoadPromise.catch(() => {
      mealSuggesterLoadPromise = null;
    });
  }
  return mealSuggesterLoadPromise;
}

// The Weekly Recap sheet (src/recap/) is also reached from the coach sheet,
// but the notification deep-link needs to open it WITHOUT dragging in Ollie
// 3D / PetHud / the whole coach sheet, so it is imported on its own here.
// Its React island mounts once, on whichever first open gets there first.
function openWeeklyRecap() {
  return import("../src/recap/index")
    .then((mod) => mod.openWeeklyRecapSheet())
    .catch(() => {});
}

// Deep links (Phase 2.3, src/router/routes.ts). Where this launch was asked
// to land — `#/progress` from a reload, or `?view=…` from a notification (the
// backend sends `?view=weekly_recap` on the Sunday recap push, see
// notification_scheduler.py) — is read once, here at module load, before
// backButton.js starts mirroring the current view into the address bar and
// before the login screen can rewrite it. `?view=` is stripped right away so
// a manual refresh doesn't repeat it. It is used by the FIRST sign-in of
// this page only: a different account signing in later starts at home.
let bootDestination = takeBootDestination();

function goToDestination(destination) {
  if (!destination) return;
  if (destination.kind === "view") switchView(destination.view);
  else if (destination.sheet === "weekly_recap") openWeeklyRecap();
}

// The app was already open when the notification was tapped: sw.js focuses
// the tab and postMessages { type: "ironlog:notification-navigate", view }
// instead of reloading it.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type !== "ironlog:notification-navigate") return;
    // Only act once the user is actually signed in (state.targets is set by
    // loadAll() after sign-in) — otherwise the sheet's own fetch would just
    // 401 behind the login screen.
    if (!state.targets) return;
    const destination = destinationFromParam(event.data.view);
    // A screen change must not land under a sheet the user is looking at.
    if (destination?.kind === "view") closeAllSheets();
    goToDestination(destination);
  });
}

let coachChatLoadPromise = null;
// The AI Coach's sheet, opened from the header's Ollie and the dashboard's
// status line.
function loadCoachChatModule() {
  if (!coachChatLoadPromise) {
    coachChatLoadPromise = Promise.all([import("../src/coach/coachSheet"), import("../src/coach/coachInsight")]).then(
      ([coachChatMod, aiCoachMod]) => {
        aiCoachContextBridge.bind(aiCoachMod.setContext);
        coachChatMod.initCoachChat();
        return coachChatMod;
      }
    );
    // A failed chunk load (offline) may be retried by the next tap.
    coachChatLoadPromise.catch(() => {
      coachChatLoadPromise = null;
    });
  }
  return coachChatLoadPromise;
}
// Fired immediately on script load, well before sign-in — see api.js for why
// this returns a promise instead of being pure fire-and-forget.
const backendWarmup = warmBackend();

export let state = {
  targets: null,
  logs: [],
  water: { total_ml: 0, target_ml: 3000, entries: [] },
  savedMeals: [],
  // Saved > My Foods (public.custom_foods). Loaded lazily the first time
  // that tab is opened, never on boot — it is a management screen, not
  // something the dashboard needs. `customFoodsLoaded` distinguishes "never
  // fetched" from "fetched and genuinely empty", which the empty state
  // depends on to avoid flashing "nothing saved yet" during the first load.
  customFoods: [],
  customFoodsLoaded: false,
  dayState: null, // { date, ended } — see backend/routers/day.py
  editingLogId: null, // set when the manual sheet is being used to correct an existing entry
  pet: { hearts: 4, mood: "happy", max_hearts: 4 }, // Ollie's health (backend/routers/pet.py) — hunger/hydration are computed live in render(), not stored here
};

// Snapshot of the log being edited, captured when the sheet opens — lets a
// weight-only edit compute the same rescale the backend would (see
// backend/routers/logs.py) and apply it instantly, instead of waiting on a
// round trip for what's ultimately just arithmetic.
let editingLogSnapshot = null;

// The day a NEW manual entry goes into lives in src/log/manualStore.ts
// (getManualTargetDate(): null = today, a date = a past day), with the rest
// of the manual sheet's form state.

// Set when the manual sheet is being used to edit an existing SAVED meal
// (Saved tab → edit icon) rather than a daily log — mutually exclusive with
// state.editingLogId. Shares the same weight-rescale/fiber-formula handling
// as editing a daily log (see openManualSheet below), since a saved meal has
// the identical {weight_g, calories, protein, carbs, fats, fiber} shape.
let editingSavedMealId = null;

// Set (to "meal" | "product") only when the manual sheet is being used to
// create a brand-new saved meal directly from the Saved tab's "+ New"/"+ Add"
// button — as opposed to logging food for today. Submitting in this mode
// calls api.saveMeal() only: it never touches daily_logs/today's calories,
// and never shows the "also save as favorite" checkbox (saving as a
// favorite/template *is* the whole point already, in this mode). Defaults to
// whichever kind the Pantry is filtered to (src/pantry/'s newSavedType), so the
// new item lands in "that specific zone" the user was actually looking at.
let creatingSavedMealType = null;

// The manual sheet's draft (a fresh entry surviving the OS discarding the
// page mid-typing) lives in src/log/manualStore.ts. A deliberate dismissal
// (Cancel, the backdrop) forgets it, and also abandons any photo a Smart Tools
// detour captured but never applied (see pendingSmartToolPhoto): a stale file
// reference from an edit given up on could otherwise attach itself to
// whichever unrelated entry is edited and saved next.
function dismissManualSheet() {
  clearManualDraft();
  pendingSmartToolPhoto = null;
}


// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
// Drives the whole live dashboard (ring, macro bars, status banner, visible
// log list). "Today" is whatever local date
// GET /day resolved (backend/routers/day.py, timezone-aware — see
// daytime_service.py), matched against each log's own log_date. Ending the
// day no longer clears this: there's no forward-moving boundary anymore, so
// the list keeps showing everything logged today for the rest of the real
// day — "End day" only blocks *new* logging (see the 409 handling baked into
// the optimistic-insert rollback below), it doesn't hide what's already
// there. Falls back to the browser's own local date before the first
// successful /day fetch resolves.
function todaysLogs(logs) {
  const targetDate = state.dayState?.date || localDateStr();
  return logs.filter((log) => log.log_date === targetDate);
}

// TODAY's calorie goal — profiles.daily_calories, unless "Trim tomorrow"
// (Damage Control) set a one-day override that's now in effect. The backend
// is the source of truth (services/effective_targets.py) and hands the
// resolved number down as targets.effective_daily_calories; this is just the
// null-safe read of it. Used for the dashboard ring / "calories left" / the
// coach banner / Damage Control's own trigger check — every surface that
// means "how am I doing against today's goal". NOT used for the historical
// adherence/streak math (computeWeekAdherence / trends), which deliberately
// stays on the persistent daily_calories so "an adherent day" keeps one
// stable definition.
function effectiveCalorieTarget() {
  return state.targets?.effective_daily_calories ?? state.targets?.daily_calories ?? 0;
}

// state.targets with daily_calories swapped for today's effective value —
// what the ring and the status line are given, so they reflect a live trim
// without needing to know the override exists. Only daily_calories
// changes; protein/carbs/fats targets are untouched by a trim.
function effectiveTargets() {
  if (!state.targets) return state.targets;
  return { ...state.targets, daily_calories: effectiveCalorieTarget() };
}

// Hands today to the top of the dashboard (src/dashboard/Hero.tsx).
function paintDay() {
  showDay({ targets: effectiveTargets(), logs: todaysLogs(state.logs), ended: !!state.dayState?.ended });
}

// Hands today's food to the journal (src/dashboard/JournalList.tsx).
function paintJournal(highlightId) {
  showJournal(todaysLogs(state.logs), highlightId);
}

// Feeds the AI Coach's dashboard context (setAiCoachContext below) —
// deliberately reuses state.logs (already the full retention window, not
// just today) instead of a separate GET /trends call. The weekly-recap PUSH
// notification used to read this too (frontend/js/reminders.js, before it
// was rewritten into js/notifications.js) — that computation now lives
// server-side in backend/services/notification_service.py::compute_week_adherence,
// a deliberate line-for-line port of the logic below, so a background recap
// and this dashboard always agree. 10% tolerance matches
// backend/services/trends_service.py's own ADHERENCE_TOLERANCE exactly, so
// "on target" here means the same thing it does in Progress.
const WEEK_ADHERENCE_TOLERANCE = 0.1;

function computeWeekAdherence() {
  const targetCalories = state.targets?.daily_calories || 0;
  if (!targetCalories) return { adherentDays: 0, loggedDays: 0 };
  const caloriesByDate = new Map();
  state.logs.forEach((log) => {
    caloriesByDate.set(log.log_date, (caloriesByDate.get(log.log_date) || 0) + log.calories);
  });
  let adherentDays = 0;
  caloriesByDate.forEach((calories) => {
    if (Math.abs(calories - targetCalories) <= targetCalories * WEEK_ADHERENCE_TOLERANCE) adherentDays++;
  });
  return { adherentDays, loggedDays: caloriesByDate.size };
}

// A lightweight, always-available streak for the AI coach (src/coach/coachInsight.ts) —
// deliberately NOT the freeze-aware one progress.js computes
// (src/progress/streakFreeze.ts::computeStreakWithFreeze), because that one only exists
// once Progress has been opened at least once this session (it's derived
// from GET /trends, fetched lazily — see progress.js's renderProgress). The
// coach's avatar lives on the dashboard and must answer "what's my streak"
// correctly even in a session that never visits Progress, so this mirrors
// the same reversed-loop/skip-today algorithm directly against state.logs
// (already the full retention window) instead. The two can rarely disagree
// by one day, exactly when a freeze is actively bridging a gap — an
// accepted, minor inconsistency in exchange for not requiring a Progress
// visit (or a speculative extra /trends fetch on every dashboard load)
// before the coach can answer this question at all.
export function computeSimpleStreak() {
  const targetCalories = state.targets?.daily_calories || 0;
  if (!targetCalories) return 0;
  const caloriesByDate = new Map();
  state.logs.forEach((log) => {
    caloriesByDate.set(log.log_date, (caloriesByDate.get(log.log_date) || 0) + log.calories);
  });
  const cursor = new Date(`${state.dayState?.date || localDateStr()}T00:00:00`);
  let streak = 0;
  for (let i = 0; i < 30; i++) {
    const calories = caloriesByDate.get(localDateStr(cursor)) || 0;
    if (i === 0 && calories === 0) {
      cursor.setDate(cursor.getDate() - 1);
      continue;
    }
    if (calories <= 0 || Math.abs(calories - targetCalories) > targetCalories * WEEK_ADHERENCE_TOLERANCE) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// "What's driving my calories today" — the single highest-calorie entry
// among today's logs, not an aggregate across duplicate names (today's list
// is short enough that this is a fine reading of "top food" without needing
// progress.js's own by-name aggregation, computeTopFoods, which looks across
// the whole retention window for a different purpose).
function computeTopFoodToday(logs) {
  if (!logs.length) return null;
  return logs.reduce((top, log) => (log.calories > (top?.calories || 0) ? log : top), null);
}

const LAST_SYNCED_TZ_KEY = "ironlog_synced_timezone";

// Pushes the browser's detected IANA timezone to the backend (PUT
// /day/timezone) once per session, and only when it's actually different
// from the last value we know we sent — everything server-side that means
// "today"/"midnight" for this user is computed from this (see
// backend/services/daytime_service.py). Best-effort: a failure here just
// means "today" keeps using whatever timezone the profile already has
// (defaults to UTC for a brand-new account) until this succeeds later.
async function syncTimezoneIfNeeded() {
  let detected;
  try {
    detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return; // no Intl support — extremely rare, just keep whatever's already stored
  }
  if (!detected || readAccountItem(LAST_SYNCED_TZ_KEY, { adopt: false }) === detected) return;
  try {
    await api.updateTimezone(detected);
    writeAccountItem(LAST_SYNCED_TZ_KEY, detected);
  } catch {
    /* try again next load */
  }
}

// Turns a saved snapshot's epoch-ms timestamp into "5m ago"/"2h ago"/"3d ago"
// for the offline-snapshot toast below — deliberately coarse (no seconds
// granularity), since the point is "roughly how stale is this", not a precise
// duration.
function formatRelativeSnapshotAge(savedAt) {
  const minutes = Math.max(0, Math.round((Date.now() - savedAt) / 60000));
  if (minutes < 1) return t("time.justNow");
  if (minutes < 60) return t("time.minutesAgo", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hoursAgo", { count: hours });
  return t("time.daysAgo", { count: Math.round(hours / 24) });
}

const RETRY_TOAST_MS = 20000;

async function loadAll() {
  // Wait for the reachability ping fired at script load (see api.js's
  // warmBackend()) before firing the real batch below. On a healthy backend
  // this resolves immediately, so it costs nothing; while the backend is
  // briefly restarting (a deploy) it keeps the batch from failing against a
  // server that is seconds from answering. Only surface a toast if the wait
  // is actually noticeable. The copy says what is true — "still connecting"
  // — not the old "waking up, can take a minute", which described a
  // scale-to-zero host this app left months ago and told a user with a real
  // outage to wait for something that was never going to happen.
  const wakeToastTimer = setTimeout(() => showToast(t("toast.connectingServer"), "default"), 3000);
  await backendWarmup;
  clearTimeout(wakeToastTimer);

  // This account's cached dashboard is restored from disk at sign-in (see
  // onSignedIn). Wait for it so the offline fallback below can use it, and
  // so a fresh response is never overwritten by an older restored one.
  await cacheReady;

  // No-ops (a single localStorage read) once already synced, so this never
  // adds perceptible latency to a normal load — only the first load ever, or
  // right after the device's timezone actually changes, does a real PUT.
  // Awaited before the batch below so this load's own GET /day already
  // reflects the right timezone instead of one stale load behind.
  await syncTimezoneIfNeeded();

  // Before the batch below, so its GET /logs already reflects them.
  await finishDeletes();

  // Promise.allSettled (not .all): one flaky endpoint must not discard the
  // others that succeeded. Previously any single rejection (e.g. a slow
  // /water/today) meant targets/logs/savedMeals were thrown away too, leaving
  // state.targets permanently null — which is exactly what made the settings
  // button look "frozen" (its click handler no-ops while targets is null).
  // refreshThumbnailCache and purgeStalePhotos are both IndexedDB/OPFS-only
  // (no network), so they cost nothing extra here — by the time render()
  // runs below, Today's Journal's photo lookups already have real data
  // instead of falling back to placeholders for one frame and
  // self-correcting later via onThumbnailsUpdated. purgeStalePhotos is
  // internally guarded to do real work at most once per page load (see its
  // own comment), so calling it on every loadAll() (pull-to-refresh etc.),
  // not just the first boot, is still cheap.
  // One request for the whole batch (GET /bootstrap, UPGRADE_PLAN.md 2.5):
  // one round trip and one token check instead of seven. A slice the server
  // could not produce comes back null and named in `failed`; it rejects here
  // exactly as its own request failing used to, so the settled handling
  // below is unchanged. A backend that predates the route answers 404 (the
  // frontend and backend deploy separately), and then each slice is fetched
  // on its own as before.
  const boot = api.getBootstrap().catch((err) => {
    if (err?.status === 404 || err?.status === 405) return null;
    throw err;
  });
  const bootSlice = (key, fetchAlone) =>
    boot.then((body) => {
      if (body === null) return fetchAlone();
      if (body[key] == null) throw new Error(`bootstrap: ${key} unavailable`);
      return body[key];
    });
  const asked = Date.now();
  const [targetsR, logsR, waterR, savedMealsR, dayStateR, petStateR] = await Promise.allSettled([
    // Through the shared query cache (src/data/legacyBridge.ts): a second
    // caller for the same slice while this batch is in flight joins it
    // rather than sending its own request.
    fetchBootSlice("targets", () => bootSlice("targets", () => api.getTargets())),
    fetchBootSlice("logs", () => bootSlice("logs", () => api.listLogs())),
    fetchBootSlice("water", () => bootSlice("water", () => api.getTodayWater())),
    fetchBootSlice("savedMeals", () => bootSlice("saved_meals", () => api.listSavedMeals())),
    fetchBootSlice("dayState", () => bootSlice("day", () => api.getDayState())),
    fetchBootSlice("pet", () => bootSlice("pet", () => api.getPetState())),
    refreshThumbnailCache(),
    purgeStalePhotos(),
    // Weekly Plan Builder's dashboard prompt ("Today is X") — loadWeeklyPlan()
    // catches its own errors (not-yet-migrated project, offline boot) and
    // just leaves the banner hidden, so it doesn't need its own settled-result
    // slot the way targets/logs/water above do.
    // A failed or unmigrated plan is null in the bootstrap: no plan, as before.
    loadWeeklyPlan(boot.then((body) => (body === null ? api.getWeeklyPlan() : body.weekly_plan), () => [])),
  ]);

  if (targetsR.status === "fulfilled") state.targets = targetsR.value;
  if (logsR.status === "fulfilled") state.logs = await withUnsent(logsR.value, asked);
  if (waterR.status === "fulfilled") state.water = waterR.value;
  if (savedMealsR.status === "fulfilled") state.savedMeals = savedMealsR.value;
  // A failed day-state fetch shouldn't break the whole dashboard — falling
  // back to "day 1, boundary now" just means today's totals show as-is
  // (equivalent to plain midnight-based filtering) until the next successful
  // load, same graceful-degradation spirit as the other endpoints here.
  if (dayStateR.status === "fulfilled") state.dayState = dayStateR.value;
  // A failed pet-state fetch just leaves Ollie at the last-known/default
  // hearts for this load — cosmetic only, never blocks the real dashboard.
  if (petStateR.status === "fulfilled") {
    state.pet = petStateR.value;
    PetHud.setHearts(state.pet);
  }

  // Fully offline on a cold start — the three core calls all failed AND
  // there's no in-memory data from an earlier successful load this session
  // either (so this only fires on a genuine cold/offline boot, never on a
  // pull-to-refresh that transiently fails while good data is already
  // showing). Falls back to the last successfully-synced snapshot
  // (db.js::saveDashboardSnapshot, written below on every successful load)
  // instead of leaving the dashboard blank.
  // That snapshot is this account's persisted query cache (src/data/
  // persist.ts), kept current by render() after every change. It replaced
  // db.js's single device-wide snapshot, which showed a second account
  // signing in offline the previous account's dashboard.
  const allCoreCallsFailed = [targetsR, logsR, waterR].every((r) => r.status === "rejected");
  let snapshotAge = null;
  if (allCoreCallsFailed && !state.targets) {
    const cachedTargets = cachedBootSlice("targets");
    if (cachedTargets) {
      let newest = 0;
      for (const slice of ["targets", "logs", "water", "savedMeals", "dayState", "pet"]) {
        const cached = cachedBootSlice(slice);
        if (!cached) continue;
        state[slice] = cached.data;
        adoptCachedSlice(slice);
        newest = Math.max(newest, cached.updatedAt);
      }
      state.logs = await withUnsent(state.logs, asked);
      PetHud.setHearts(state.pet);
      snapshotAge = formatRelativeSnapshotAge(newest);
    }
  }

  render();

  // Fire-and-forget, not awaited — warms Progress's own data (trends/weight/
  // measurements/workouts) right here at boot, the same moment
  // targets/logs/water/savedMeals above load for Dashboard/Saved, instead of
  // waiting for the user to actually open or swipe to that tab for the
  // first time. Before this, Progress was the one tab that could still show
  // its skeleton-then-pop-in on a swipe even on an otherwise-instant, already-
  // warm session — jarring specifically because every OTHER tab is already
  // sitting there fully rendered by the time the user can react. By the time
  // a human actually navigates away from the dashboard they just landed on,
  // this has almost always long since resolved.
  // Perf audit Phase 2 — the Progress tab and its analytics are now dynamically
  // imported (loadProgressModule, top of file) rather than statically
  // bundled, so this warm-up now ALSO covers fetching+parsing their code,
  // not just their data — still fire-and-forget, still starts at this exact
  // boot moment, so the "almost always long since resolved by the time a
  // human actually navigates there" property above holds just as well as it
  // did when only the data fetch was async. This is deliberately NOT
  // reverted to a static import: a dynamic import here still keeps
  // the Progress tab's and its analytics' code out of the SAME synchronous parse the
  // dashboard's own critical path is in, even though in practice it starts
  // fetching only moments after that critical path finishes.
  loadProgressModule().then(({ progressMod, analyticsMod }) => {
    progressMod.renderProgress(state.targets, state.logs, state.savedMeals, { silent: true });
    // Seed the Pulse Ollie with the SAME effective mood the 3D one shows
    // (hearts combined with today's real hunger/hydration — see syncPet).
    progressMod.setPulsePet({ ...state.pet, mood: PetHud.getMood() });
    // Same boot-time warm-up as renderProgress above — a passive card
    // fetched fresh every time (see src/progress/analytics.ts), never
    // gated behind a Progress-tab visit so it's already sitting there
    // rendered by the time a user actually navigates to it.
    analyticsMod.renderAnalyticsInsights();
  }).catch(() => {}); // opening the tab tries again, and says so
  // Discover gets the same boot-time warm-up now, for the same reason —
  // only its baseline (unfiltered) recipe grid + the remaining-macros
  // recommended strip, i.e. exactly what onDiscoverTabOpened() already
  // lazy-loads on first visit; a filtered/searched query still only ever
  // starts once the user actually types/taps one. This runs after
  // discoverContextBridge.push() above (inside render()), so remainingMacros
  // is already real by this point, not the pre-any-data null it'd be if
  // this ran earlier. onDiscoverTabOpened()'s own DOM-mutating renders route
  // through runOrDeferDuringSwipe (ui.js) same as always; here, at boot,
  // there's no swipe in progress so they just apply immediately — to a
  // still-`hidden` view, same as Progress's warm-up above. Perf audit
  // Phase 2 — same dynamic-import-but-still-fire-and-forget-at-boot
  // reasoning as loadProgressModule() just above.
  loadDiscoverModule().then((discoverMod) => discoverMod.onDiscoverTabOpened()).catch(() => {});
  // The Pantry's island, mounted ahead of the first visit for the same
  // reason (src/pantry/, Phase 3.5a).
  loadPantryModule().catch(() => {});

  // AI Coach's <model-viewer> library + assets/ollie_model.glb, warmed once
  // the browser is genuinely idle — fixes the reported "occasional
  // lag/stutter opening AI Coach". Root cause: modelViewerLoader.js's
  // lazyLoadModelViewer() was only ever kicked off from src/coach/coachSheet.ts's
  // openCoachSheet(), the instant the sheet's own open animation starts —
  // on the very first tap in a session, that one call was doing the CDN
  // script fetch, model-viewer custom-element upgrade, WebGL context
  // creation, AND the GLB fetch+parse all at once, right as the backdrop-
  // filter/opacity entrance animation was trying to hit 60fps, which is
  // exactly the kind of main-thread contention that reads as a stutter.
  // requestIdleCallback (not a plain setTimeout/eager static import) is
  // what keeps Perf audit Phase 0's own intent intact: this only ever
  // fires once the browser has nothing more urgent left to do, so it never
  // competes with the dashboard's own critical rendering path above, and a
  // session that never reaches idle (or closes the tab first) simply never
  // pays this cost — openCoachSheet()'s own call is still there as the
  // fallback and remains correct either way, since lazyLoadModelViewer() is
  // memoized (see its own comment) and safe to call twice. The
  // <model-viewer> tag itself is already static markup in index.html
  // (inside the hidden #ai-coach-sheet), so once this script registers the
  // custom element, the browser upgrades it immediately regardless of the
  // sheet's own hidden/visible state — that upgrade (and the GLB fetch it
  // triggers) is what this is actually front-loading to idle time.
  // Imports modelViewerLoader.js directly, NOT src/coach/ollie3d.ts — that is
  // statically imported by src/coach/coachSheet.ts and petModel.ts, so a dynamic import of
  // it here would pull in that whole merged AI-Coach chunk instead of just
  // this loader (confirmed via Rollup's own INEFFECTIVE_DYNAMIC_IMPORT
  // build warning when this was first tried against ollie3d directly);
  // modelViewerLoader.js has no other static importers, so it genuinely
  // splits into its own small chunk, and this warm-up stays scoped to
  // exactly the CDN script + GLB it's meant to prefetch.
  const idleWarmup = window.requestIdleCallback || ((fn) => setTimeout(fn, 2000));
  idleWarmup(() => {
    // The Train tab is React (src/train/TrainTab.tsx) in a lazy chunk; mounted
    // here, into its still-hidden view, so the first visit shows a filled
    // Today card instead of an empty tab while the chunk loads.
    prewarmTrain();
    import("./modelViewerLoader.js").then((mod) => mod.lazyLoadModelViewer()).catch(() => {}); // the sheet tries again when opened
    // The model's BYTES only, into the HTTP cache. It is no longer attached
    // to the element until the coach sheet first opens (see src/coach/ollie3d.ts's
    // init()): decoding it here blocked the main thread for 1.6 s right
    // after boot, for a sheet most sessions never open.
    const modelSrc = document.getElementById("ollie-3d-model")?.dataset.src;
    if (modelSrc) fetch(modelSrc, { priority: "low" }).catch(() => {});
    // Same root-cause fix as the model-viewer warm-up right above, for the
    // OTHER half of what a first tap on #ai-coach-btn used to pay for: unlike
    // the Progress and Discover tabs (fire-and-forget imported the instant the
    // dashboard's own data resolves, see loadProgressModule()/
    // loadDiscoverModule() above), src/coach/coachSheet.ts's chunk (+ its own static
    // imports — src/coach/coachInsight.ts, src/coach/ollie3d.ts, src/coach/petModel.ts) had NO warm-up at all
    // before this: coachChatBootstrap (below) only ever started that
    // import() reactively, on the click itself. On a real device that
    // fetch+parse+eval is real main-thread time landing in the same tick as
    // the tap — and since coachChatBootstrap plays no press-feedback of its
    // own (only the real handler src/coach/coachSheet.ts goes on to attach does), the
    // button visibly did nothing for that whole stall, then the
    // vibrate+pulse+220ms-open sequence all fired back-to-back right as the
    // (now-loaded) real handler finally ran — read by a user as "the app
    // froze, then flashed and opened".
    //
    // Deliberately a bare prefetch — import()ing the same two specifiers
    // again, NOT calling loadCoachChatModule() itself — so this never
    // touches #ai-coach-btn/#status-banner's listeners. The dynamic-import
    // module map is keyed by resolved URL and shared with whatever
    // loadCoachChatModule() does later, so this fetch+parse+eval only ever
    // happens once; a later real loadCoachChatModule() call (from
    // coachChatBootstrap, on the actual tap) resolves against that same
    // cached module instantly. Calling loadCoachChatModule() itself here was
    // tried first and reverted: it removes the bootstrap listeners the
    // moment it's invoked, before the import it kicks off has resolved —
    // any tap landing in that in-flight window hit no listener at all
    // (bootstrap already gone, initCoachChat()'s real one not attached yet)
    // and was silently swallowed, which is worse than the stutter this is
    // fixing. Prefetching bytes only, and leaving the listener swap to
    // coachChatBootstrap's own existing (already-correct) sequencing, avoids
    // that gap entirely.
    Promise.all([import("../src/coach/coachSheet"), import("../src/coach/coachInsight")]);
  });

  if (snapshotAge) {
    showToast(t("toast.showingOfflineSnapshot", { time: snapshotAge }), "default");
  } else {
    const firstFailure = [targetsR, logsR, waterR, savedMealsR].find((r) => r.status === "rejected");
    if (firstFailure) {
      // A failure with nothing to fall back on used to be a dead end: an
      // error toast over an empty dashboard, and no way forward but knowing
      // to pull to refresh. The toast now carries the retry itself.
      showToast(
        firstFailure.reason?.message || t("toast.someDataFailed"),
        "error",
        { label: t("common.retry"), onClick: () => loadAll() },
        // 20 s, not the 6 s undo window: this button is the only way out of
        // an empty dashboard short of knowing to pull to refresh. Measured
        // 2026-11-15: at 6 s it could vanish before the network came back.
        { durationMs: RETRY_TOAST_MS },
      );
    }
  }

  // No snapshot write here any more: every slice that loaded is already in
  // the query cache, which persists itself (src/data/persist.ts), and a
  // slice that failed keeps its previous cached value rather than being
  // overwritten by a partial load.

  // Whether this load heard from the server about the account itself (and
  // not only from the offline cache): the first-run check needs that.
  return { fresh: targetsR.status === "fulfilled" && logsR.status === "fulfilled" };
}

// Resolves once this account's cached dashboard has been restored from disk
// (startCacheSession, from onSignedIn). loadAll() waits on it.
let cacheReady = Promise.resolve();

// A boot slice written to the shared cache by something other than this
// file — a React island saving new targets, say — lands in `state` and is
// rendered like any other change. Writes made by this file are recognised
// by the bridge and never echo back here.
onExternalUpdate((slice, data) => {
  state[slice] = data;
  if (slice === "pet") PetHud.setHearts(state.pet);
  render();
});

// What the Pantry list shows and in what order is src/pantry/pantryModel.ts's
// (Phase 3.5a).

// Smart food-name suggestions for the manual-entry and scan-result-review
// name fields (see their shared #food-name-options datalist in index.html) —
// still a plain free-text field, this only offers what's already known to be
// relevant: saved-meal names plus the last 7 days of distinct logged names
// (state.logs is already the full retention window, not just today — see
// todaysLogs() below for the narrower one), merged with any global
// popular-foods suggestions already fetched (see syncPopularFoodOptions in
// the Phase 5 backend section). Capped so a heavy user's datalist doesn't
// balloon to hundreds of entries.
const FOOD_NAME_OPTIONS_LIMIT = 40;
let popularFoodNames = [];

// IndexedDB-backed fallback source (db.js's foodNames store) — hydrated once
// near boot (see the call below) so a cold OFFLINE start still has real
// suggestions before any of the network sources above have ever resolved,
// e.g. a fresh app open with no signal at all. Lowest-priority merge input:
// live sources (saved meals, recent logs, popular foods) always take the
// same-name slot first since Map.set() below is first-occurrence-wins.
let cachedFoodNames = [];
getCachedFoodNames().then((names) => {
  cachedFoodNames = names;
  syncFoodNameOptions();
});

// The Pantry's use tally (savedMealStats.js) — read once into its in-memory
// mirror at boot, exactly like the cached food names above, because every
// read of it happens inside the synchronous render path. Repainting once it
// lands is what makes the wear tints and bands appear on a cold start rather
// than only after the first state change. Never rejects (db.js's contract), so
// a device without IndexedDB just renders the flat, unworn list.
loadSavedMealStats().then(() => renderPantry());
// Saved-meal photos (savedMealPhotos.js) — same boot-time hydrate-then-repaint
// as the tally above, and for the same reason: the Pantry's cards read the
// photo URL synchronously while they render.
refreshSavedMealPhotos().then(() => renderPantry());

function syncFoodNameOptions() {
  const names = new Map(); // lowercase key -> original casing (first occurrence wins)
  const add = (raw) => {
    const trimmed = (raw || "").trim();
    const key = trimmed.toLowerCase();
    if (key && !names.has(key)) names.set(key, trimmed);
  };
  state.savedMeals.forEach((m) => add(m.name));
  state.logs.forEach((log) => add(log.food_name));
  popularFoodNames.forEach(add);
  cachedFoodNames.forEach(add);

  const allNames = [...names.values()];
  const datalist = el("food-name-options");
  datalist.replaceChildren(
    ...allNames.slice(0, FOOD_NAME_OPTIONS_LIMIT).map((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      return opt;
    }),
  );

  // Fire-and-forget: keeps the offline fallback source above fresh for next
  // time, capped to the same visible set so the cache doesn't grow unbounded
  // with names that would never make the datalist's own limit anyway.
  cacheFoodNames(allNames.slice(0, FOOD_NAME_OPTIONS_LIMIT));
}

// Perf audit Sprint 4 (RND-1) — the dirty-flag vocabulary for render() below.
//
// Every value render() paints derives from one of four pieces of state, so
// "what changed" is answerable in four words. A caller that knows passes the
// subset it touched; a caller that does not pass anything gets all four, which
// is exactly the behaviour render() has always had.
const RENDER_DOMAINS = ["logs", "water", "targets", "savedMeals"];

/**
 * Repaints the app.
 *
 * @param highlightId  a log id to flash in the journal, as before.
 * @param changed      which domains actually changed — any of RENDER_DOMAINS.
 *                     OMIT IT to repaint everything; that is the safe default
 *                     and what all but the hot paths still do.
 *
 * The default matters more than the optimisation. render() is called from 21
 * places and a missed domain is a silently stale screen, which is a far worse
 * bug than a redundant repaint — so narrowing is opt-in, per call site, only
 * where the set of touched state is obvious from a few lines above the call.
 *
 * What each domain gates is listed inline below rather than in a table here, so
 * a future edit to a block sees the reason next to the code it constrains.
 */
export function render(highlightId, changed) {
  // Every mutation ends here, so this is where the shared query cache (React
  // islands, the offline cache) learns about it. Reference checks only; a
  // slice is not published until this session has loaded real data for it.
  publishLegacyState({
    targets: state.targets,
    logs: state.logs,
    water: state.water,
    savedMeals: state.savedMeals,
    dayState: state.dayState,
    pet: state.pet,
  });
  if (!state.targets) return;
  // A misspelled domain is the one failure mode of this design that is silent
  // AND total: `["wter"]` matches nothing, so every dirty() check below returns
  // false and the render paints nothing at all, with no error. Cheap to catch,
  // and worth catching loudly rather than shipping a screen that just stops
  // updating. Logged rather than thrown so a typo degrades to "renders
  // everything" — the pre-RND-1 behaviour — instead of breaking the app.
  if (changed) {
    const unknown = changed.filter((d) => !RENDER_DOMAINS.includes(d));
    if (unknown.length) {
      console.error(`render(): unknown domain(s) ${unknown.join(", ")} — expected ${RENDER_DOMAINS.join(", ")}`);
      changed = undefined; // fall back to a full render
    }
  }
  const dirty = (...domains) => !changed || domains.some((d) => changed.includes(d));
  // First successful render with real data — reveal the dashboard and drop
  // the skeleton shimmer shown until now (a brief fade, not an instant cut —
  // see fadeOutSkeleton's own comment in ui.js). Idempotent (safe to call
  // again on every later render), so no extra "have we already done this"
  // flag is needed.
  fadeOutSkeleton("dashboard-skeleton");
  const logs = todaysLogs(state.logs);
  // The dashboard card's two halves are now independent (ui.js) — a water
  // quick-add no longer recomputes the day's totals, re-animates the calorie
  // ring or re-runs the status banner, and a food log no longer recomputes the
  // capsule's wave geometry.
  if (dirty("logs", "targets")) paintDay();
  if (dirty("water", "targets")) showWater(state.water);
  if (dirty("logs")) paintJournal(highlightId);
  // The Pantry renders saved meals and custom foods; the datalist behind the
  // manual-entry name field is built from the same two lists.
  if (dirty("savedMeals")) {
    renderPantry();
    syncFoodNameOptions();
  }
  if (dirty("logs")) logsPainted(highlightId); // the past day on screen
  // Keeps Progress's own Daily History rollup (and everything derived from
  // it there — the calorie chart, macro consistency, streak, milestones) in
  // sync with every mutation here too, not just today's dashboard/day-detail
  // list above — see src/progress/index.ts's syncLiveTotals for why this used to only
  // catch up on the next full Progress-tab visit. progressModuleRef is null
  // until loadProgressModule() resolves (perf audit Phase 2) — skipped
  // rather than forced to load just for this; see that variable's own
  // comment for why skipping it is always safe.
  //
  // Reads state.logs only — Progress has no water surface fed from here (its
  // own renderProgress() does a full resync when the tab opens).
  if (dirty("logs") && progressModuleRef) progressModuleRef.syncLiveTotals(state.logs);
  const weekAdherence = computeWeekAdherence();
  const topFood = computeTopFoodToday(logs);
  const todayTotals = computeDailyTotals(logs);
  // "How am I doing against TODAY's goal" — respects a live "Trim tomorrow"
  // override (see effectiveCalorieTarget). The streak/adherence reads below
  // deliberately keep using the raw daily_calories.
  const effCalTarget = effectiveCalorieTarget();
  // Ollie's hunger/hydration meters and his mood (src/coach/petModel.ts) — see
  // syncPet()'s own comment for why this is a named helper rather than an
  // inline call here.
  syncPet();
  aiCoachContextBridge.push({
    caloriesLeft: (effCalTarget || 0) - todayTotals.calories,
    targetCalories: effCalTarget || 0,
    streak: computeSimpleStreak(),
    weekAdherentDays: weekAdherence.adherentDays,
    weekLoggedDays: weekAdherence.loggedDays,
    waterMl: state.water.total_ml,
    waterTargetMl: state.water.target_ml,
    topFoodName: topFood?.food_name || null,
    topFoodCalories: topFood?.calories || 0,
    proteinLeft: (state.targets.daily_protein || 0) - todayTotals.protein,
    proteinTarget: state.targets.daily_protein || 0,
    loggedToday: logs.length > 0,
  });
  const remainingMacros = {
    calories: (effCalTarget || 0) - todayTotals.calories,
    protein: (state.targets.daily_protein || 0) - todayTotals.protein,
    carbs: (state.targets.daily_carbs || 0) - todayTotals.carbs,
    fats: (state.targets.daily_fats || 0) - todayTotals.fats,
  };
  discoverContextBridge.push({
    remaining: remainingMacros,
    goalType: state.targets.goal_type || "maintain",
    // "Did they train today?" — any of today's food logs tagged as a pre/
    // post-workout meal is the only training signal this module can see
    // (workout sessions live in src/train/'s query cache, not here). Good
    // enough to let Discover's pick lean toward a post-workout refuel.
    trainedToday: logs.some((l) => l.workout_tag && l.workout_tag !== "regular"),
    loggedToday: logs.length > 0,
  });
  // Ready now (src/pantry/readyNow.ts) is fed from the already-live
  // state.logs on every render, like every other reactive surface here; it
  // once came from GET /trends on a Progress visit and went stale after a
  // log made from the band itself.
  //
  // Gated (perf audit Sprint 4, RND-1) because this one is not a plain context
  // push like the bridges around it — setSuggestionsContext re-ranks and
  // re-renders Ready now. Its inputs are remaining
  // macros and the saved-meal list; water appears in neither, so a quick-add
  // was re-ranking the whole list to produce identical output.
  if (dirty("logs", "targets", "savedMeals")) {
    setSuggestionsContext({ remaining: remainingMacros, savedMeals: state.savedMeals });
  }
  mealSuggesterContextBridge.push({
    remainingCalories: (effCalTarget || 0) - todayTotals.calories,
    remainingProtein: (state.targets.daily_protein || 0) - todayTotals.protein,
    remainingCarbs: (state.targets.daily_carbs || 0) - todayTotals.carbs,
    remainingFats: (state.targets.daily_fats || 0) - todayTotals.fats,
  });
  showHeader(state.targets);
  // Pushed on every render so src/log/scan.ts's and the meal suggester's own internal
  // day-lock guards (see their own comments) can never see a stale value —
  // same "fed by app.js, no direct state access" pattern as every other
  // setXContext call above.
  setScanDayLockContext(state.dayState);
  mealSuggesterDayLockBridge.push(state.dayState?.ended);
}

// ---------------------------------------------------------------------------
// Live midnight rollover — "today" is computed server-side from the user's
// stored timezone (backend/services/daytime_service.py), but a tab left open
// across a real local midnight won't see the new date until something
// re-fetches /day. A 60s interval (cheap: one date-string check, no network
// call unless the browser's own local date changed too) plus a
// visibilitychange listener for the "phone was locked overnight" case catch
// it without waiting on the user to act. This is a heuristic trigger, not
// the source of correctness — log_date/the day-lock are enforced
// server-side regardless of whether this fires.
// ---------------------------------------------------------------------------
let lastSeenDateStr = new Date().toDateString();

async function checkForDayRollover() {
  const nowStr = new Date().toDateString();
  if (nowStr === lastSeenDateStr) return;
  lastSeenDateStr = nowStr;
  if (!state.targets) return; // not signed in / nothing loaded yet — nothing to refresh

  try {
    const [dayState, water] = await Promise.all([api.getDayState(), api.getTodayWater()]);
    state.dayState = dayState;
    state.water = water;
  } catch {
    // Keep showing what we have — todaysLogs() still falls back to the
    // browser's own local date even without a fresh /day response, and the
    // next successful check (interval or focus) will catch up.
  }
  render();
}

setInterval(checkForDayRollover, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForDayRollover();
});
initWater({
  get: () => state.water,
  set: (next) => {
    state.water = next;
    render(undefined, ["water"]); // nothing else on the screen reads it
  },
  dayEnded: () => !!state.dayState?.ended,
  queueChanged: showQueue,
});
initDay({
  openCoach: () => shellHost.openCoach(),
  endDay: () => setDayState(() => api.endDay()),
  reopenDay: () => setDayState(() => api.reopenDay()),
});
async function setDayState(request) {
  const next = await request();
  if (!state.targets) return; // signed out meanwhile
  state.dayState = next;
  render();
}
// From the first moment, not once data is in: the skeleton covers it until
// then, and it should be ready underneath.
import("../src/dashboard/mount").then((m) => m.mountDashboard()).catch((err) => console.error("The dashboard failed to load", err));

// Ollie's live state — the hunger/hydration meters AND the mood that both
// the 3D model and the Progress tab's 2D Ollie read.
//
// Pulled out of render() and given a name because render() is NOT the only
// thing that changes what it computes. A delete
// deliberately skips the full render() (see its own long comment on why —
// the card has already collapsed, so re-rendering four lists is pure waste),
// and that fast path is exactly where a deletion used to vanish from Ollie's
// point of view: the hunger meter kept the deleted meal's calories and his
// face kept the mood they had earned, until some unrelated later render
// happened to catch up. Any path that mutates state.logs or state.water
// without a full render() must call this.
//
// Everything it needs is derived from state at call time — there is no
// parameter to pass and no way for a caller to hand it stale totals.
function syncPet() {
  if (!state.targets) return;
  const todayTotals = computeDailyTotals(todaysLogs(state.logs));
  const effCalTarget = effectiveCalorieTarget();
  // Clamped to 100: eating/drinking past target still just reads as "full",
  // not an overflowed bar. And null, not 0, when a target isn't set at all:
  // an unset goal means the meter measures nothing, and PetHud must not read
  // that as "you've had nothing" and drop Ollie's mood for it (see
  // needMoodFor in src/coach/petModel.ts).
  PetHud.render({
    caloriesPct: effCalTarget ? Math.min(100, (todayTotals.calories / effCalTarget) * 100) : null,
    waterPct: state.water.target_ml ? Math.min(100, (state.water.total_ml / state.water.target_ml) * 100) : null,
  });
  // The Progress tab's Ollie is fed PetHud's EFFECTIVE mood, not state.pet's
  // raw hearts-only string. Those two disagree the moment hunger/hydration
  // pull the face down (see src/coach/petModel.ts's _syncMood), and two instances of the
  // same character wearing two different expressions on two tabs is worse
  // than either being wrong on its own.
  progressModuleRef?.setPulsePet?.({ ...state.pet, mood: PetHud.getMood() });
}

// ---------------------------------------------------------------------------
// Food logs (src/log/foodLogs.ts): every way of logging, deleting or editing
// one shows at once and is sent after.
// ---------------------------------------------------------------------------
const todayDate = () => state.dayState?.date || localDateStr();
initFoodLogs({
  get: () => state.logs,
  set: (logs) => {
    state.logs = logs;
  },
  paint: (highlightId) => render(highlightId),
  today: todayDate,
  queueChanged: showQueue,
});

// Reward-aware log toast: instead of a flat "Logged!" every time, call out
// the moment a log actually pushes today's protein or fiber from under its
// target to at/over it — celebrating the specific action that earned it
// rather than just confirming the save happened, so hitting a macro goal
// feels like progress, not a pass/fail check. Checked in this order
// (protein, then fiber) since only one reward toast should ever show per
// log — whichever crosses first wins, instead of stacking two at once.
// Computed against today's totals *before* this item is added, so it only
// fires on the log that actually crosses the line, not every one after.
function loggedFoodToastMessage(macros) {
  const totals = computeDailyTotals(todaysLogs(state.logs));
  const targets = state.targets || {};

  const proteinTarget = targets.daily_protein || 0;
  if (proteinTarget > 0 && totals.protein < proteinTarget && totals.protein + (macros.protein || 0) >= proteinTarget) {
    fireConfetti(el("bar-protein"));
    return t("toast.proteinGoalReached");
  }

  const fiberTarget = targets.daily_fiber || 0;
  if (fiberTarget > 0 && totals.fiber < fiberTarget && totals.fiber + (macros.fiber || 0) >= fiberTarget) {
    fireConfetti(el("bar-fiber"));
    return t("toast.fiberGoalReached");
  }

  return t("toast.loggedSuccess");
}

// The "it's saved" toast for a NEW food entry from any form that can target a
// past day (manual entry, and the scan sheet via initScan's announceLogged).
// A past day gets its own message rather than loggedFoodToastMessage's: that
// one measures against TODAY's totals, so a backdated meal could otherwise
// fire "protein goal reached" and confetti for a day it never touched. And
// since a past day is not on the dashboard the user is looking at, the toast
// offers to show it — unless that day's own sheet is already open underneath,
// where the new row is already highlighted in place.
function announceLoggedFood(payload) {
  const date = payload.log_date;
  if (!date || date === (state.dayState?.date || localDateStr())) {
    showToast(loggedFoodToastMessage(payload), "success");
    return;
  }
  const dayAlreadyOpen = isDayOpen(date);
  showToast(
    t("dayDetail.loggedToDate", { date: shortDate(date) }),
    "success",
    dayAlreadyOpen ? null : { label: t("logDay.viewDay"), onClick: () => openDay({ date }) }
  );
}

// "Damage Control" trigger check — shared by every fresh-log path below
// (manual/scan/describe/barcode via submitNewLog, saved-meal quick-log via
// logSavedMeal, and a logged Meal Suggester idea, which itself
// goes through submitNewLog). The trigger decision fires off `state.logs` as
// it stands the instant AFTER the optimistic insert (same "trust the
// optimistic update" philosophy every other post-log side effect follows).
// `whenPersisted` is the create-log network promise: the card shows
// immediately, but Damage Control (src/coach/damageModel.ts) waits on it before fetching the plan, so
// the backend's daily_calorie_summary / daily_logs both already include the
// triggering meal by the time it reads them. Skipped entirely for a
// backdated entry — "the rest of today" is meaningless for a past day.
function checkDamageControl(loggedPayload, whenPersisted) {
  const todayDate = state.dayState?.date || localDateStr();
  if (loggedPayload.log_date !== todayDate) return;
  const todayTotals = computeDailyTotals(todaysLogs(state.logs));
  maybeTriggerDamageControl({
    mealCalories: loggedPayload.calories,
    todayTotalCalories: todayTotals.calories,
    targetCalories: effectiveCalorieTarget(),
    whenPersisted,
  });
}

// ---------------------------------------------------------------------------
// End Day lock — interceptive guard, not a hidden/disabled button. Every
// entry point that can create a NEW log for today (FAB menu options, Saved
// Meals' instant-log action, Meal Suggester's "Log this Meal", and the two
// functions those all eventually funnel through below) calls this FIRST,
// before any optimistic UI update, toast, or network/AI call — see the
// individual call sites for why each one needed its own guard rather than
// relying solely on submitNewLog's (several show their own "Logged!" toast
// or start a camera/AI request before ever reaching submitNewLog). Mirrors
// the backend's own rule exactly (routers/day.py::get_day_context's `ended`
// flag only ever applies to today's date) — a backdated entry (Daily
// History "add to a past day", or a Smart Tools edit) is never blocked here,
// same as it's never blocked server-side.
function isDayLockedFor(logDate = state.dayState?.date || localDateStr()) {
  return Boolean(state.dayState?.ended) && logDate === state.dayState?.date;
}

function blockIfDayLocked(logDate) {
  if (!isDayLockedFor(logDate)) return false;
  showToast(t("day.addBlockedToast"), "error");
  return true;
}

function logNow(entry, send) {
  const logged = logFood(entry, send);
  // Now that it is on its way: the card can show at once, but the plan it
  // fetches waits until the server has this meal.
  checkDamageControl(logged.log, logged.sent);
  return logged;
}

async function submitNewLog(payload, { favoriteName, favoriteType, onFavoriteSaved } = {}) {
  if (blockIfDayLocked(payload.log_date)) return undefined;
  const { sent } = logNow(payload);

  const favoritePromise = favoriteName
    ? api
        .saveMeal({
          name: favoriteName,
          weight_g: payload.weight_g,
          calories: payload.calories,
          protein: payload.protein,
          carbs: payload.carbs,
          fats: payload.fats,
          fiber: payload.fiber,
          sugar: payload.sugar,
          sodium: payload.sodium,
          ingredients: payload.ingredients || undefined,
          type: favoriteType || "meal",
        })
        .then(async (saved) => {
          // Handed to the caller BEFORE the list reload, so a caller that
          // wants to decorate the new favourite (src/log/scan.ts, attaching the photo
          // it just captured) can do so and have the reload paint the result.
          await onFavoriteSaved?.(saved?.id ? saved : null);
          return reloadSavedMeals(saved);
        })
        .catch((err) => {
          // Load-bearing: src/log/scan.ts waits on this callback to know whether a
          // favourite exists to attach its photo to, and it waits for the
          // thumbnail write in the same Promise.all. Skipping the callback on
          // failure would leave that gather pending forever and silently lose
          // the scan's thumbnail AND hero photo — a much worse failure than
          // the one being reported. Exactly one call, on every path.
          onFavoriteSaved?.(null);
          showToast(err.message || t("toast.loggedButFavoriteFailed"), "error");
        })
    : Promise.resolve();

  // The saved row, or undefined if it was refused or waits for the network.
  const [createdLog] = await Promise.all([sent, favoritePromise]);
  return createdLog;
}

// One portion as it was saved. The server writes it from its own copy; the
// entry itself is only sent if it had to wait for the network.
function logSavedMeal(meal) {
  return logNow({ ...oneServing(meal), saved_meal_id: meal.id }, () => api.logSavedMeal(meal.id));
}

// Smart Meal Suggester's "Log this Meal" action (src/coach/MealSuggesterSheet.tsx's
// logSuggestion callback) — a suggestion is already a complete, known
// {name, weight_g, calories, protein, carbs, fats, fiber, sugar, sodium,
// ingredients} snapshot (see backend/models.py's MealSuggestion), rescaled to
// whatever per-ingredient weights the user dialed in, so this is just
// submitNewLog with source "ai" (Gemini-originated data, same spirit as a
// photo scan) — no separate optimistic/rollback logic needed, it already
// gets that from submitNewLog itself.
function logMealSuggestion(suggestion) {
  // Guarded here too, not just inside submitNewLog: this function shows its
  // own "Logged!" toast BEFORE calling submitNewLog, which would otherwise
  // fire and immediately be contradicted by the day-locked toast.
  if (blockIfDayLocked()) return;
  const payload = {
    food_name: suggestion.name,
    weight_g: suggestion.weight_g,
    calories: suggestion.calories,
    protein: suggestion.protein,
    carbs: suggestion.carbs,
    fats: suggestion.fats,
    fiber: suggestion.fiber || 0,
    sugar: suggestion.sugar || 0,
    sodium: suggestion.sodium || 0,
    source: "ai",
    ingredients: suggestion.ingredients,
  };
  showToast(loggedFoodToastMessage(payload), "success");
  submitNewLog(payload);
}

// ---------------------------------------------------------------------------
// Getting around (src/shell/): what each screen needs, and what the header's
// buttons and the + menu do.
// ---------------------------------------------------------------------------
// Most sessions never open Progress or Discover, so their code and data come
// when they are asked for (usually warmed by loadAll() long before).
initViews({
  load(view) {
    if (view === "progress") {
      return loadProgressModule().then(({ progressMod, analyticsMod }) => {
        progressMod.renderProgress(state.targets, state.logs, state.savedMeals);
        // Not waited for: a request of its own, on every visit.
        analyticsMod.renderAnalyticsInsights();
      });
    }
    if (view === "discover") return loadDiscoverModule().then((mod) => void mod.onDiscoverTabOpened());
    return undefined;
  },
  opening(view) {
    if (view === "train") onTrainTabOpened();
    if (view === "saved") {
      loadCustomFoods();
      sweepOrphanedSavedMealPhotos();
    }
  },
  shown(view) {
    maybeShowTabTip(view);
    if (view !== "saved") return;
    // Coming in is the one moment the Pantry may re-rank itself: later it
    // would move the card being reached for.
    const enter = (mod) => {
      mod.onPantryEntered();
      renderPantry();
    };
    if (pantryModuleRef) enter(pantryModuleRef);
    else {
      loadPantryModule()
        .then(enter)
        .catch(() => showToast(t("common.openFailed"), "error"));
    }
  },
});

// The menu is closed by now. On a day that is ended there is nothing to add
// to, and no sheet, camera or AI request may start.
async function addFood(choice) {
  if (blockIfDayLocked()) return;
  if (choice === "manual") openManualSheet();
  else if (choice === "saved") switchView("saved");
  else if (choice === "scan") {
    if (openScanSheetFresh()) openSheet("scan-sheet");
  } else {
    const account = currentQueueOwner();
    try {
      const mod = await loadMealSuggesterModule();
      if (account === currentQueueOwner()) mod.openMealSuggesterSheet();
    } catch {
      showToast(t("common.openFailed"), "error");
    }
  }
}

const couldNotOpen = () => showToast(t("common.openFailed"), "error");
initShell({
  openCoach: () => loadCoachChatModule().then((mod) => mod.openCoachSheet(), couldNotOpen),
  openFasting: () => openFastingSheet().catch(couldNotOpen),
  openSettings: () => loadSettingsModule().then(openSettingsFromModule).catch(couldNotOpen),
  add: addFood,
}).then((there) => {
  if (!there) showToast(t("common.openFailed"), "error", { label: t("common.retry"), onClick: () => location.reload() }, { durationMs: RETRY_TOAST_MS });
});

// Generic close-on-backdrop + [data-close] buttons
document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => closeSheet(btn.dataset.close));
});
document.querySelectorAll(".sheet-overlay").forEach((overlay) => {
  overlay.addEventListener("click", (e) => {
    // Must go through closeSheet() (not overlay.hidden = true directly) — it
    // also clears #app's no-scroll lock. Dismissing via backdrop click used
    // to skip that, leaving page scroll stuck locked until some other sheet
    // was opened and closed "properly" through a button.
    if (isBackdropTap(e)) closeSheet(overlay.id);
  });
  // Backdrop touch interception: #app's no-scroll lock (ui.js's
  // lockAppScroll(), engaged by openSheet()) already stops the page itself
  // from moving, but without this, a drag starting directly on the scrim
  // (not on the .sheet card) still gets treated as a touch gesture the
  // browser has to resolve, occasionally reading as a stray rubber-band
  // flash at the very edges of the viewport on iOS before the lock "wins".
  // Scoped to e.target === overlay exactly like the click handler
  // above, so it never touches drags that start on the sheet content
  // itself (which must stay perfectly scrollable) or on the drag-handle
  // (which has its own pointer-based drag-to-dismiss in ui.js).
  overlay.addEventListener(
    "touchmove",
    (e) => {
      if (e.target === overlay) e.preventDefault();
    },
    { passive: false }
  );
});

// ---------------------------------------------------------------------------
// Manual entry sheet (also reused for editing an existing log, editing an
// existing saved meal, and — via newSavedMealType — creating a brand-new
// saved meal that's never logged to today at all).
// ---------------------------------------------------------------------------
// Perf audit Sprint 3 (NET-1) — fetches ONE log's per-ingredient breakdown,
// which GET /logs no longer sends (see backend/models.py's DailyLogListItem).
//
// `ingredients` on a log row is now tri-state, and the distinction is the whole
// point: an ARRAY means the breakdown is known (either it came from a route
// that still sends it, or this function already fetched it); `undefined` means
// "not fetched yet"; `null` means fetched and this entry genuinely has none —
// a manual single-food entry. Only `undefined` triggers a request, so a log the
// user opens twice costs one round trip, and one with no breakdown never
// re-asks.
//
// The row inside state.logs is mutated in place rather than replaced so every
// existing reference (editingLogSnapshot, the caller's own `log`, the array
// entry) sees the result without any of them needing to be re-looked-up.
//
// Never throws: a failed fetch resolves to the un-hydrated log, and every
// caller already handles a log with no breakdown by treating it as one
// implicit ingredient — the exact behaviour a manual entry has always had.
async function hydrateLogIngredients(log) {
  if (!log?.id || log.id.startsWith("temp-") || log.ingredients !== undefined) return log;
  try {
    const full = await api.getLog(log.id);
    const ingredients = full?.ingredients?.length ? full.ingredients : null;
    log.ingredients = ingredients;
    const row = state.logs.find((l) => l.id === log.id);
    if (row && row !== log) row.ingredients = ingredients;
  } catch {
    /* offline or a deleted row — leave it undefined so a later open retries */
  }
  return log;
}

// The manual sheet: a new entry (today or a past day), editing a logged entry
// or a saved meal, or composing a saved meal (newSavedMealType, from the
// Pantry's "+ New", which never logs anything to today). Its title, day
// picker, Smart Tools and form are React (src/log/ManualForm.tsx); their
// state is src/log/manualStore.ts, which decides from the mode what shows:
// the day only for a new entry (an edit never moves an entry between days),
// the timing only for a logged entry (a saved meal is a template that could
// be eaten pre- or post-workout each time), "also save as a favorite" only
// for a new entry, and the Smart Tools everywhere but a template in progress
// (a scan always merges into, or creates, a real entry).
function openManualSheet(existingLog = null, targetDate = null, existingSavedMeal = null, newSavedMealType = null) {
  state.editingLogId = existingLog?.id || null;
  editingSavedMealId = existingSavedMeal?.id || null;
  creatingSavedMealType = existingLog || existingSavedMeal ? null : newSavedMealType;
  const source = existingLog || existingSavedMeal;
  editingLogSnapshot = source;
  const mode = existingLog ? "editLog" : existingSavedMeal ? "editMeal" : creatingSavedMealType ? "newMeal" : "new";
  // Saved meals use `name`, daily logs use `food_name`; the rest is the same
  // shape. A source with its own breakdown is seeded as-is; one with only
  // aggregate fields becomes a single implicit ingredient, which renders flat
  // with the sheet's own name field as its name (the submit handler syncs it).
  mountManualForm();
  openManual({
    mode,
    name: (existingSavedMeal ? existingSavedMeal.name : existingLog?.food_name) || "",
    workoutTag: existingLog?.workout_tag,
    ingredients: source?.ingredients?.length ? source.ingredients : source ? [asImplicitIngredient(source)] : [],
    // Today's own date normalizes to null (Daily History can open "Today"
    // too), so a target date always means a past day.
    targetDate,
    todayDate: state.dayState?.date || localDateStr(),
    locked: state.dayState?.ended,
  });
  // Perf audit Sprint 3 (NET-1). The sheet has just been seeded from whatever
  // is known right now — for a log opened from the dashboard that is the single
  // implicit row, because GET /logs no longer carries the breakdown. Fetch it
  // and re-seed, WITHOUT blocking the open: this sheet is on the app's most
  // common interaction and it has always appeared instantly, so awaiting a
  // round trip in front of it would trade a payload win for a worse-feeling
  // edit. Same optimistic-first principle as submitNewLog/addWaterOptimistic.
  //
  // The snapshot guard is what makes re-seeding safe. setIngredients() would
  // overwrite whatever is in the editor, so it only runs if nothing has changed
  // since the seed above: still the same log, and the rows still byte-identical
  // to what was just written. A user who starts typing inside that window keeps
  // their input and simply edits the entry as a single row, exactly as they did
  // before this existed.
  if (existingLog && existingLog.ingredients === undefined) {
    const seededId = existingLog.id;
    const seeded = JSON.stringify(manualIngredientsEditor.getIngredients());
    hydrateLogIngredients(existingLog).then((full) => {
      if (!full.ingredients?.length) return;
      if (state.editingLogId !== seededId) return; // sheet closed, or moved to another entry
      if (JSON.stringify(manualIngredientsEditor.getIngredients()) !== seeded) return; // user already typing
      manualIngredientsEditor.setIngredients(full.ingredients);
    });
  }
  openSheet("manual-sheet");
}

// Hands off from the manual-entry modal to #scan-sheet in one specific mode
// — see index.html's #manual-smart-tools comment for why this routes to the
// scan sheet's own mature camera/barcode/quota/voice logic rather than
// duplicating any of it here. The manual sheet's day (getManualTargetDate(), set by openManualSheet when
// backdating a past day) carries over automatically via openScanSheetFresh's
// own targetDate param, so the eventual scan result logs to the same day the
// user was already adding to, not to today. runWithViewTransition gives this
// sheet-to-sheet swap the same cross-fade+drift switchView() uses for tab
// changes (see its own comment) instead of a hard cut between two sheets.
// Not a clearManualDraft() call: closeSheet() alone (unlike the sheet's own
// Cancel/backdrop handlers) leaves any in-progress manual draft recoverable,
// in case the user backs out of the scan sheet without submitting and wants
// to return to what they'd already typed.
// Built fresh on every Smart Tools tap from whatever manual-sheet is
// currently editing (state.editingLogId / editingSavedMealId /
// editingLogSnapshot — all set by openManualSheet) — null for a genuinely
// new entry (fresh or backdated), in which case src/log/scan.ts's confirm handler
// falls back to its normal create-a-new-entry behavior unchanged. Existing
// ingredients always resolve to a real array (an implicit one-row wrap for
// an older entry that predates the ingredients feature — see
// asImplicitIngredient), never null/undefined, so src/log/scan.ts's own merge
// (`[...existingIngredients, ...ingredients]`) never needs its own guard.
function buildScanEditContext() {
  const src = editingLogSnapshot;
  if (!src) return null;
  if (state.editingLogId) {
    return {
      kind: "log",
      id: state.editingLogId,
      existingFoodName: src.food_name,
      existingIngredients: src.ingredients?.length ? src.ingredients : [asImplicitIngredient(src)],
    };
  }
  if (editingSavedMealId) {
    return {
      kind: "savedMeal",
      id: editingSavedMealId,
      existingFoodName: src.name,
      existingIngredients: src.ingredients?.length ? src.ingredients : [asImplicitIngredient({ ...src, food_name: src.name })],
      type: src.type || "meal",
      servings: src.servings || 1,
    };
  }
  return null;
}

async function openSmartTool(mode) {
  const targetDate = getManualTargetDate();
  // Perf audit Sprint 3 (NET-1). buildScanEditContext() below reads the entry's
  // per-ingredient breakdown to hand the scan sheet something to merge INTO,
  // and falls back to one implicit ingredient when there isn't one. That
  // fallback is correct for an entry that genuinely has no breakdown and wrong
  // for one whose breakdown simply has not arrived yet — the difference being a
  // multi-ingredient meal silently collapsing to a single row when the scan
  // result merges back.
  //
  // openManualSheet() already started this fetch when the sheet opened, so in
  // practice it has long since resolved and this await returns synchronously
  // (hydrateLogIngredients short-circuits on anything but `undefined`). It
  // exists for the user who taps a Smart Tool within a few hundred ms of
  // opening the sheet, which is the one window where it would not have.
  //
  // Gated on editingLogId because editingLogSnapshot can also hold a SAVED
  // MEAL, whose ingredients arrive complete from GET /meals and whose id would
  // just 404 against GET /logs/{id}.
  if (state.editingLogId) await hydrateLogIngredients(editingLogSnapshot);
  const editContext = buildScanEditContext();
  runWithViewTransition(() => {
    closeSheet("manual-sheet");
    if (!openScanSheetFresh(mode, targetDate, editContext)) return;
    openSheet("scan-sheet");
  });
}

// A NEW photo captured via the AI Photo tool while editing (see
// buildScanEditContext/returnToEditWithMergedIngredients below) — held here
// rather than applied immediately on return, since the user hasn't actually
// saved anything yet at that point and might still cancel out of manual-
// sheet without confirming. Consumed (the entry's thumbnail replaced, then
// this cleared) only once that edit actually succeeds — see the
// state.editingLogId submit branch further down. Describe/barcode edits (no
// new photo) and every saved-meal edit (saved meals have no photo concept
// in the Journal) leave this null, which is exactly what preserves an
// entry's existing hero photo completely untouched when no new one was
// captured — see index.html's #manual-smart-tools comment for the full
// "forgot to log Bread" scenario this exists for.
let pendingSmartToolPhoto = null;

// src/log/scan.ts's onReturnToEdit — called once the user confirms a Smart Tools
// scan while editing an existing entry (see buildScanEditContext). Re-opens
// the exact same edit context manual-sheet was already in via
// openManualSheet's own existing log/saved-meal edit path (food name/type/
// servings unchanged), then overrides just the ingredient list with the
// merged one. The actual save afterward still goes through
// openManualSheet's completely unchanged submit handler below — this
// detour only ever changes what's pre-filled in the form, never how saving
// itself works, so there's no second, parallel "apply this update" code
// path that could drift out of sync with the real one.
function returnToEditWithMergedIngredients(editContext, mergedIngredients, photoFile) {
  pendingSmartToolPhoto = editContext.kind === "log" ? photoFile || null : null;
  runWithViewTransition(() => {
    if (editContext.kind === "log") {
      openManualSheet(findLog(editContext.id));
    } else {
      openManualSheet(null, null, state.savedMeals.find((m) => m.id === editContext.id));
    }
    manualIngredientsEditor.setIngredients(mergedIngredients);
  });
}

// Called right after a log edit actually succeeds (both the direct-edit and
// food-name-change submit branches below) — replaces that entry's Journal
// thumbnail with the just-captured photo, or does nothing at all if none was
// captured this round (the common case: a describe/barcode append, or a
// plain manual edit with no Smart Tools involved). See replaceScanThumbnail
// (src/log/scanThumbs.ts) for why this always deletes the old thumbnail first rather than
// adding alongside it.
function consumePendingSmartToolPhoto(logId, foodName, calories) {
  if (!pendingSmartToolPhoto) return;
  const file = pendingSmartToolPhoto;
  pendingSmartToolPhoto = null;
  const loggedAt = state.logs.find((l) => l.id === logId)?.logged_at;
  replaceScanThumbnail(logId, file, foodName, calories, loggedAt, () => render());
}


// ---------------------------------------------------------------------------
// Saved > My Foods: src/pantry/customFood.ts.
// ---------------------------------------------------------------------------
initCustomFood({
  changed: (food) => {
    state.customFoods = state.customFoods.map((f) => (f.id === food.id ? food : f));
    renderPantry();
  },
  forget: (food) => deleteCustomFood(food),
});

async function deleteCustomFood(food) {
  await animateItemRemoval("saved-meals-list", food.id);
  vibrate(10);
  // deleteWithUndo, not a confirmation dialog — the same pattern saved meals
  // and journal entries already use, and the right one here: forgetting a
  // saved food is recoverable in the sense that matters (the next log just
  // falls back to USDA/AI), so an undo window beats an extra tap on every
  // deletion. Snapshot taken AFTER the removal animation, matching
  // deleteJournalEntry's own comment on why.
  const previous = state.customFoods;
  deleteWithUndo({
    removeNow: () => {
      state.customFoods = state.customFoods.filter((f) => f.id !== food.id);
      renderPantry();
    },
    restore: () => {
      state.customFoods = putBack(state.customFoods, previous, food.id);
      renderPantry();
    },
    callDelete: () => api.deleteCustomFood(food.id),
    removedToastKey: "customFoods.forgotten",
    revertToastKey: "customFoods.forgetFailed",
  });
}

// The manual sheet's rows, read and re-seeded here (src/log/manualStore.ts
// owns them; ManualForm.tsx renders them with "Scale from label" and the
// provenance badges, both of which earn their place on this sheet: it is the
// one with no seeded baseline to rescale from, and where a user actually
// interrogates a number).
const manualIngredientsEditor = {
  setIngredients: (list) => manualIngredients.setIngredients(list),
  getIngredients: () => manualIngredients.getIngredients(),
  getAggregate: () => manualIngredients.getAggregate(),
};

// The backdrop is the static overlay's; Cancel is ManualForm's own.
el("manual-sheet").addEventListener("click", (e) => {
  if (isBackdropTap(e)) dismissManualSheet();
});
setManualHooks({
  submit: () => submitManualSheet(),
  openSmartTool: (mode) => openSmartTool(mode),
  close: () => {
    pendingSmartToolPhoto = null;
  },
});

async function submitManualSheet() {
  const form = getManual();
  // Still this form, not closed and opened on something else while a save ran.
  const here = () => getManual().session === form.session;
  const foodName = form.name.trim();
  const ingredients = manualIngredientsEditor.getIngredients();
  // A solo-ingredient entry (the flat/default case — see src/log/IngredientsView.tsx's
  // isFlat) never shows its own per-ingredient name field, only this form's
  // one top-level name field, so that field is authoritative for the sole
  // ingredient's name too — keeps them from ever silently diverging now that
  // there's only one name to type in the common case.
  if (ingredients.length === 1) ingredients[0] = { ...ingredients[0], food_name: foodName };
  const payload = {
    food_name: foodName,
    ...manualIngredientsEditor.getAggregate(),
    ingredients,
    // Harmless on the saved-meal branches below (editingSavedMealId's
    // savedMealPayload and saveMeal() both build their own explicit
    // field list and never read this key off `payload`) — only the new-log
    // and edit-existing-log branches actually forward it.
    workout_tag: hasWorkoutTag(form.mode) ? form.workoutTag : undefined,
  };
  // The backend requires weight_g > 0 (DailyLogCreate/SavedMealCreate) —
  // previously enforced by the flat form's own `required min="1"` weight
  // input, which the per-ingredient editor replaced. Guard it here instead,
  // with a friendly localized message, rather than letting an all-zero
  // ingredient list reach the server and bounce back as a raw validation
  // error after the optimistic UI has already shown (and then has to undo)
  // the entry.
  if (payload.weight_g <= 0) {
    showToast(t("toast.needsWeight"), "error");
    return;
  }

  if (editingSavedMealId) {
    const mealId = editingSavedMealId;
    setManualBusy("updating");
    try {
      // type/servings are carried over from the snapshot, unchanged — this
      // form doesn't expose a meal/product re-categorize control or a
      // servings-count field, only the macro fields (saved_meals uses
      // `name`, not `food_name`, for the label). PUT /meals/{id} is a full
      // replace (see backend/routers/meals.py), so omitting servings here
      // would silently reset any multi-serving recipe back to 1 rather than
      // leaving it alone.
      const savedMealPayload = {
        name: payload.food_name,
        weight_g: payload.weight_g,
        calories: payload.calories,
        protein: payload.protein,
        carbs: payload.carbs,
        fats: payload.fats,
        fiber: payload.fiber,
        sugar: payload.sugar,
        sodium: payload.sodium,
        ingredients: payload.ingredients,
        type: editingLogSnapshot?.type || "meal",
        servings: editingLogSnapshot?.servings || 1,
      };
      const updated = await api.updateSavedMeal(mealId, savedMealPayload);
      state.savedMeals = state.savedMeals.map((m) => (m.id === mealId ? updated : m));
      renderPantry();
      // This edit can change exactly what the Suggestions card's food
      // ranking cares about (calories/macros) — bypasses render() (only the
      // saved-meals list itself needs a full repaint here), so it needs its
      // own push. `remaining` is omitted: it hasn't changed, and
      // setSuggestionsContext keeps whatever render() last set for it.
      setSuggestionsContext({ savedMeals: state.savedMeals });
      showToast(t("toast.updated"), "success");
      if (here()) closeSheet("manual-sheet");
    } catch (err) {
      showToast(err.message || t("toast.couldNotUpdateEntry"), "error");
    } finally {
      if (here()) setManualBusy(null);
    }
    return;
  }

  // Creating a brand-new saved meal from the Saved tab's "+ New" button —
  // this must NEVER create a daily_logs row / touch today's calories, only
  // ever a saved_meals row. Refused, it must stay one for the next try.
  if (creatingSavedMealType) {
    const type = creatingSavedMealType;
    setManualBusy("saving");
    const succeeded = await saveMeal(payload, type);
    if (here()) setManualBusy(null);
    // Only close on success — same as every other form here, a failed save
    // must leave the sheet open with what the user already typed still in
    // it, not silently discard it behind an error toast.
    if (succeeded && here()) closeSheet("manual-sheet");
    return;
  }

  if (state.editingLogId) {
    const editId = state.editingLogId;
    const nameChanged = payload.food_name && payload.food_name !== editingLogSnapshot?.food_name;

    if (nameChanged) {
      // A food-name change needs the backend's text-only AI re-estimate (see
      // estimate_macros_for_food_name in gemini_service.py) — we genuinely
      // don't know the new macros client-side, so this can't be faked
      // optimistically. Show a clear "working on it" state instead of letting
      // the button just sit there for the second or two that call can take.
      setManualBusy("updating");
      try {
        const saved = await correctLog(editId, {
          food_name: payload.food_name,
          weight_g: payload.weight_g,
          workout_tag: payload.workout_tag,
        });
        showToast(t("toast.updated"), "success");
        if (here()) closeSheet("manual-sheet");
        showChanged(editId, saved);
        consumePendingSmartToolPhoto(saved.id, saved.food_name, saved.calories);
      } catch (err) {
        showToast(err.message || t("toast.couldNotUpdateEntry"), "error");
      } finally {
        if (here()) setManualBusy(null);
      }
      return;
    }

    // Direct edit: whatever is in the form — weight, calories, protein,
    // carbs, fats — is exactly what gets saved, verbatim. (Previously this
    // only ever sent food_name/weight_g to the backend, silently discarding
    // any macro fields the user had actually changed by hand — editing
    // anything but the weight had no visible effect.) It's already fully
    // known client-side, so apply it immediately and reconcile in the
    // background.
    const previous = editingLogSnapshot;
    showChanged(editId, payload);
    closeSheet("manual-sheet");
    showToast(t("toast.updated"), "success");
    vibrate(12);

    try {
      const saved = await correctLog(editId, payload);
      showChanged(editId, saved);
      consumePendingSmartToolPhoto(saved.id, saved.food_name, saved.calories);
      // The backend just turned this correction into a reusable per-100g fact
      // for this user (public.custom_foods) — tell them, because otherwise the
      // single most valuable thing the app does with their input is invisible.
      // Without this, a user re-corrects the same branded product every day,
      // never learning that they only needed to do it once.
      //
      // Read straight off the server's own `custom_food_saved` flag rather
      // than inferred here: whether a save actually happened depends on rules
      // that live in custom_food_service (a minimum portion weight, a complete
      // macro set, per-field bounds), and guessing at them client-side would
      // eventually promise "we'll remember this" for a correction the backend
      // declined.
      //
      // This deliberately supersedes the optimistic "Updated!" toast fired a
      // moment ago — it already implies the edit landed, and two stacked
      // toasts for one action is worse than one that says more.
      if (saved.custom_food_saved) showToast(t("toast.customFoodSaved"), "learned");
    } catch (err) {
      showChanged(editId, previous);
      showToast(err.message || t("toast.couldNotUpdateEntryReverted"), "error");
    }
    return;
  }

  // New manual entry — every value is already known client-side, so log it
  // immediately rather than waiting on the round trip.
  const wantsFavorite = form.saveFavorite;
  const newLogPayload = { ...payload, source: "manual" };
  const targetDate = getManualTargetDate();
  if (targetDate) newLogPayload.log_date = targetDate;
  // Guarded here too (not just inside submitNewLog): this form shows its
  // own "Logged!" toast below before ever calling it, and the sheet can
  // still be open from before a rapid End Day toggle in another tab.
  if (blockIfDayLocked(newLogPayload.log_date)) return;
  announceLoggedFood(newLogPayload);
  closeSheet("manual-sheet");
  clearManualDraft();
  submitNewLog(newLogPayload, {
    favoriteName: wantsFavorite ? payload.food_name : undefined,
    favoriteType: form.favoriteType,
  });
}

// ---------------------------------------------------------------------------
// Today's Journal (src/dashboard/JournalList.tsx): what its cards do.
// ---------------------------------------------------------------------------
initJournal({
  edit: (log) => openManualSheet(log),
  remove: (log) => deleteLog(log, () => leaveCard(cardKey(log))),
  saveAsMeal: (log) => {
    askHowToSave(log);
  },
  openPhoto: openPhotoLightbox,
  // The empty journal's own way in: the + sheet's "Scan", straight in a mode.
  scan: (mode) => {
    if (blockIfDayLocked()) return;
    if (!openScanSheetFresh(mode)) return;
    openSheet("scan-sheet");
  },
});

// ---------------------------------------------------------------------------
// Keeping an entry as a saved meal (src/log/saveMeal.ts), and a past day's
// sheet (src/log/dayDetail.ts).
// ---------------------------------------------------------------------------
initSaveMeal({
  withIngredients: (log) => hydrateLogIngredients(log),
  added: (meal) => reloadSavedMeals(meal),
});
initDayDetail({
  logs: () => state.logs,
  savedMeals: () => state.savedMeals,
  locked: (date) => blockIfDayLocked(date),
  add: (date) => openManualSheet(null, date),
  edit: (log) => openManualSheet(log),
  log: (entry) => logNow(entry),
});

// ---------------------------------------------------------------------------
// Saved meals list — instant log / delete
// ---------------------------------------------------------------------------
// `created`: one just saved. It shows even if the list cannot be read again;
// that is no reason to say it was not saved.
async function reloadSavedMeals(created) {
  const owner = currentQueueOwner();
  let meals = [created, ...state.savedMeals.filter((m) => m.id !== created.id)];
  try {
    meals = await api.listSavedMeals();
  } catch {
    /* as above */
  }
  if (owner !== currentQueueOwner()) return; // signed out meanwhile
  state.savedMeals = meals;
  renderPantry();
  // A new candidate for Ready now.
  setSuggestionsContext({ savedMeals: state.savedMeals });
}

// The Pantry screen itself is React (src/pantry/, Phase 3.5a). This file keeps
// the library (state.savedMeals, state.customFoods) and the writes; the screen
// gets the data through publishPantry and reaches the writes through the hooks
// loadPantryModule() hands it.
// Loaded at boot after the dashboard's data (so the screen is mounted before
// anyone opens it), and on the first entry to the screen.
function loadPantryModule() {
  if (!pantryLoadPromise) {
    pantryLoadPromise = import("../src/pantry/index").then(async (mod) => {
      await mod.initPantry({
        logMeal: (meal) => logSavedItemWithUndo(meal),
        editMeal: (meal) => openManualSheet(null, null, meal),
        deleteMeal: (id) => deleteSavedMeal(id),
        editCustomFood: (food) => openCustomFood(food),
        deleteCustomFood: (food) => deleteCustomFood(food),
        // "+ New" creates a saved meal directly; it never logs anything to
        // today (see openManualSheet's creatingSavedMealType).
        newSaved: (type) => openManualSheet(null, null, null, type),
        addSavedMeal: (meal) => reloadSavedMeals(meal),
        // The Pantry has no nav button: back is the dashboard, where the Add
        // Food sheet that opened it lives.
        back: () => switchView("dashboard"),
      });
      pantryModuleRef = mod;
      mod.setReadyNowContext(readyNowContext);
      renderPantry();
      return mod;
    });
    // A failed chunk load (offline) may be retried by the next entry.
    pantryLoadPromise.catch(() => {
      pantryLoadPromise = null;
    });
  }
  return pantryLoadPromise;
}

// One entry point for every caller that changed the library (a favourite
// added, a meal deleted, the tally or photos loaded). Skipped while the screen
// is off: it is re-derived on every log, and switchView repaints it on entry
// unconditionally, so painting a hidden screen would be cost with no product.
function renderPantry() {
  if (!pantryModuleRef || el("view-saved").hidden) return;
  pantryModuleRef.publishPantry({ savedMeals: state.savedMeals, logs: state.logs, customFoods: state.customFoods });
}

// My Foods is fetched lazily — it is a rarely-touched management list, so it
// is not worth a request at app boot. It IS now part of the default (unfiltered)
// view rather than hidden behind its own tab, so the trigger moved from "the
// custom tab was opened" to "the Saved view was opened" (see switchView). Same
// one-request-ever cost, just for a view the user actually navigated to.
// Drops any stored saved-meal photo whose meal no longer exists. The explicit
// detachPhoto on the delete path is the normal route; this is what makes the
// guarantee hold when that route was never taken — a delete that failed
// mid-flight, an account reset (which wipes saved meals server-side), or a
// meal deleted on another device. Once per session, on opening the tab that
// shows them, and only ever with a genuinely loaded meal list: sweeping
// against an empty state.savedMeals would delete every photo the user has.
let sweptPhotosThisSession = false;
async function sweepOrphanedSavedMealPhotos() {
  if (sweptPhotosThisSession || !state.savedMeals.length) return;
  sweptPhotosThisSession = true;
  const dropped = await reconcileSavedMealPhotos(state.savedMeals.map((m) => m.id));
  if (dropped) renderPantry();
}

async function loadCustomFoods() {
  if (state.customFoodsLoaded) return;
  const owner = currentQueueOwner();
  try {
    const foods = await api.listCustomFoods();
    if (owner !== currentQueueOwner()) return; // signed out meanwhile
    state.customFoods = foods;
    state.customFoodsLoaded = true;
  } catch (err) {
    if (owner !== currentQueueOwner()) return;
    // A management list failing to load is not worth blocking the Saved view
    // over — saved meals still render. Surface it and leave it empty rather
    // than half-rendered.
    showToast(err.message || t("customFoods.loadFailed"), "error");
    return;
  }
  renderPantry();
}

// ---------------------------------------------------------------------------
// Tap-to-log, with a real undo window.
//
// The card is the tap target now, not a 17px bolt button inside it, which
// makes an accidental log meaningfully more likely — a thumb landing slightly
// off while scrolling a list used to hit dead space and now logs 1,835 kcal of
// "Meal prep". This is the counterweight, and it is why the whole-card tap is
// safe to ship.
//
// Deliberately NOT deleteWithUndo's shape (hold the write back for 5s, cancel
// it if undone). That is right for a delete — worst case the row survives —
// but inverted for a log: it would leave a window where the user has been told
// "Logged" and nothing has been persisted, so a phone locked two seconds later
// silently loses the entry. In a tracker a lost log is worse than a wasted
// round trip, so the write goes out immediately and Undo deletes it.
// ---------------------------------------------------------------------------
// Returns the calorie figure it actually logged, so a caller that wants to
// show the user what just landed (the Pantry's +kcal chip) does not have to
// re-derive the one-serving rule below and drift from it. Returns null when
// nothing was logged, which is the only case a caller must not celebrate.
function logSavedItemWithUndo(meal) {
  if (blockIfDayLocked()) return null;

  // A multi-serving recipe logs ONE portion, not the whole stored batch — the
  // snapshot in saved_meals is the batch, and POST /meals/{id}/log always
  // writes it verbatim, so the scaling has to happen client-side here and go
  // through the ordinary create path instead.
  const entry = { ...oneServing(meal), saved_meal_id: meal.id };
  const recipe = servingsIn(meal) > 1;

  // The one place a saved item's use is counted. First: logging it repaints.
  recordSavedMealUse(meal.id, new Date());

  const { log } = recipe ? logNow(entry) : logSavedMeal(meal);

  showToast(loggedFoodToastMessage(entry), "success", {
    // common.undoAction, not common.undo: the latter reads "Anulează ștergerea"
    // ("cancel the deletion") in Romanian, which is right for deleteWithUndo
    // and nonsense on a toast that just said something was logged.
    label: t("common.undoAction"),
    onClick: () => unlog(log),
  });

  return Math.round(entry.calories);
}

async function deleteSavedMeal(id) {
  await animateItemRemoval("saved-meals-list", id);
  vibrate(10);
  // See deleteJournalEntry's comment on why this snapshot is taken after
  // the animation await, not before it.
  const previousSavedMeals = state.savedMeals;
  deleteWithUndo({
    removeNow: () => {
      state.savedMeals = state.savedMeals.filter((m) => m.id !== id);
      renderPantry();
      // Removing (or, on undo below, restoring) a favorite can remove the
      // exact meal the Ready Now shelf was showing — without this it kept
      // suggesting an already-deleted meal until the next full refetch.
      setSuggestionsContext({ savedMeals: state.savedMeals });
    },
    restore: () => {
      state.savedMeals = putBack(state.savedMeals, previousSavedMeals, id);
      renderPantry();
      setSuggestionsContext({ savedMeals: state.savedMeals });
    },
    // Only once the undo window has closed and the delete is real — doing it
    // in removeNow() would throw the count away on a delete the user then
    // undid, and it is not recoverable from anywhere else.
    callDelete: async () => {
      await api.deleteSavedMeal(id);
      await forgetSavedMealStat(id);
      // Only once the delete is real, for the same reason as the tally above:
      // doing it in removeNow() would destroy the photo on a delete the user
      // then undid, and the source scan it was copied from may already have
      // aged out, so there would be nothing left to copy back.
      await detachPhoto(id);
    },
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteMealRestored",
  });
}

// The recipe builder (Saved meals → "+ Recipe") is React:
// src/pantry/ReadyNowBand.tsx's RecipeSheet (Phase 3.5b).

// ---------------------------------------------------------------------------
// Settings / targets
// ---------------------------------------------------------------------------
// PUT /targets resets every field a request leaves out, so a partial update
// resends the rest as saved (src/settings/targetsPayload.ts). Used at boot by
// the analytics macro lock (src/progress/analytics.ts), which works without Settings ever being opened.
export function currentTargetsPayload() {
  return targetsPayload(state.targets);
}

// Settings is a React sheet (src/settings/SettingsSheet.tsx) in the same lazy
// chunk as the account sheets, fetched on the first tap of the gear and
// mounted on the first open.
let settingsLoadPromise = null;
function loadSettingsModule() {
  settingsLoadPromise ??= import("../src/settings/mount.tsx");
  settingsLoadPromise.catch(() => {
    settingsLoadPromise = null;
  });
  return settingsLoadPromise;
}

async function openSettingsFromModule(mod) {
  // Never a silent no-op: if the targets have not loaded (still loading, or
  // the first load failed), fetch them here rather than leaving a dead tap.
  if (!state.targets) {
    showToast(t("toast.loadingData"), "default");
    try {
      const account = currentQueueOwner();
      const targets = await api.getTargets();
      if (account !== currentQueueOwner()) return; // signed out meanwhile
      state.targets = targets;
      render();
    } catch (err) {
      showToast(err.message || t("toast.couldNotLoadTargets"), "error");
      return;
    }
  }
  mod.openSettings();
}

// ---------------------------------------------------------------------------
// About & Legal — Privacy Policy / Terms of Service / Disclaimers, in one
// React sheet (src/settings/AccountSheets.tsx) rendered from js/legalContent.js,
// the same content as the public privacy.html/terms.html/disclaimers.html.
// Loaded on the first open, so the texts are not part of the first load.
// Also opened from the sign-up consent checkbox's two links.
// ---------------------------------------------------------------------------
function loadAccountSheets() {
  return import("../src/settings/mount.tsx").then((mod) => {
    mod.ensureAccountSheets();
    return mod;
  });
}

function openLegalSheet(docId) {
  loadAccountSheets()
    .then((mod) => mod.openLegal(docId))
    .catch(() => showToast(t("common.openFailed"), "error"));
}

document.querySelectorAll("[data-legal-doc]").forEach((btn) => {
  btn.addEventListener("click", () => openLegalSheet(btn.dataset.legalDoc));
});

// stopPropagation: both links sit inside the checkbox's own <label>, which
// would otherwise toggle the checkbox when a link is tapped.
const consentTermsLink = document.getElementById("signup-consent-terms-link");
const consentPrivacyLink = document.getElementById("signup-consent-privacy-link");
if (consentTermsLink) {
  consentTermsLink.addEventListener("click", (e) => {
    e.stopPropagation();
    openLegalSheet("terms");
  });
}
if (consentPrivacyLink) {
  consentPrivacyLink.addEventListener("click", (e) => {
    e.stopPropagation();
    openLegalSheet("privacy");
  });
}



// Theme: src/settings/theme.ts (shared with Settings → Preferences, which is
// React). Applied here, before the app's first paint.
initTheme();

// ---------------------------------------------------------------------------
// Auth screen — pull-string lamp theme toggle. Deliberately reuses
// src/settings/theme.ts rather than a second parallel theme system, so a choice made here
// before signing in is already reflected the moment Settings' own switcher
// is opened, and vice versa. Only ever writes an explicit "light"/"dark" —
// toggling relative to whatever's currently *resolved* (not the raw stored
// choice) means a "system" or "amoled" user who pulls the cord lands on the
// sensible opposite of what they're actually seeing, instead of being
// force-reset to a fixed default.
// ---------------------------------------------------------------------------
const lampToggle = el("lamp-toggle");
if (lampToggle) {
  const syncLampState = () => {
    const isLight = resolvedTheme() === "light";
    lampToggle.dataset.lampState = isLight ? "on" : "off";
    lampToggle.setAttribute("aria-pressed", String(isLight));
  };
  // "Try me ✨" hint (style.css's .lamp-hint) — a one-time nudge, not a
  // recurring nag: dismissed for good, via localStorage, the first time the
  // cord is actually pulled. Never shown again after that, even across
  // reloads/reinstalls of this same browser profile.
  const LAMP_HINT_SEEN_KEY = "ironlog_lamp_hint_seen";
  const lampHint = el("lamp-hint");
  const dismissLampHint = () => {
    if (!lampHint || lampHint.hidden) return;
    localStorage.setItem(LAMP_HINT_SEEN_KEY, "1");
    lampHint.classList.add("hint-dismissed");
    setTimeout(() => {
      lampHint.hidden = true;
    }, 450); // matches .hint-dismissed's own opacity/transform transition duration
  };
  if (lampHint && localStorage.getItem(LAMP_HINT_SEEN_KEY)) lampHint.hidden = true;
  lampToggle.addEventListener("click", () => {
    setTheme(resolvedTheme() === "light" ? "dark" : "light");
    syncLampState();
    dismissLampHint();
    vibrate(15);
    // Same classList remove/reflow/add idiom as the FAB/settings-gear tap
    // flourishes elsewhere in this file — replays the CSS pull animation on
    // every tap instead of only the first.
    lampToggle.classList.remove("pulling");
    void lampToggle.offsetWidth;
    lampToggle.classList.add("pulling");
  });
  syncLampState();
}

// Static labels (data-i18n) are handled by setLanguage() itself; anything
// computed from live app state needs its own resync here so a language
// switch never leaves stale English/Romanian text sitting next to freshly
// translated labels.
onLanguageChange(() => {
  showQueue();
  render();
  // The bottom nav's own sliding indicator used to need a resync here too
  // ("Progress"/"Progres" etc. aren't the same width in both languages, so
  // a label swap changed the active button's geometry) — moot now that the
  // nav is icon-only (see style.css's .nav-btn): every button is a fixed
  // 44px regardless of language, so the indicator's position/size no longer
  // depends on which language is active at all.
});

// ---------------------------------------------------------------------------
// PWA install prompt — Chrome/Edge/Android support the real programmatic
// prompt (captured here and replayed on button click); Safari/iOS has no such
// API at all, so that path just shows the manual "Add to Home Screen" steps.
// Hidden entirely once already running standalone (installed), on either
// platform, since there's nothing left to offer at that point.
// ---------------------------------------------------------------------------
initInstallPrompt(() => showToast(t("install.installedToast"), "success"));

// Data export and the PDF archive: src/settings/DataSettings.tsx.

// ---------------------------------------------------------------------------
// PWA — installable app shell caching (see sw.js). Registered after the
// page's own load event so it never competes with the initial render for
// bandwidth/CPU; feature-detected so browsers without service worker
// support (rare) just silently skip this.
//
// sw.js's install handler calls self.skipWaiting() unconditionally and
// activate() calls self.clients.claim() — together those make a newly
// fetched SW take control of this tab immediately, without waiting for
// every other open tab/instance to close first. But "takes control" only
// means *future* fetch()es from this tab go through the new worker; the
// JS modules already loaded and running in memory (this very script
// included) are untouched until something reloads the page. On a home-
// screen-installed mobile PWA that's rarely a full browser tab close/
// reopen — the OS just suspends/resumes the same process — so without an
// explicit reload-on-update below, a user could sit on stale in-memory JS
// (pointing at a since-decommissioned backend URL, old i18n strings, etc.)
// indefinitely even though the SW/cache underneath it is fully current.
// This was the actual bug behind "stuck on old version, uninstall/reinstall
// fixes it": reinstalling was really just forcing the one thing this does
// automatically now — a fresh page load under the new controller.
// ---------------------------------------------------------------------------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js")
      .then((registration) => {
        // A browser that blocks service workers (Playwright's
        // serviceWorkers: "block") resolves with no registration.
        if (!registration) return;
        // Standalone/installed PWAs can stay resident for days without a
        // real navigation, and browsers only auto-check a SW script for
        // updates on navigation (or at most every 24h) — neither happens
        // reliably here. Proactively re-check whenever the app regains
        // focus (covers the common "was backgrounded, user switches back
        // to it" resume path on mobile) and on a coarse timer as a
        // backstop for a session that's simply left open/foregrounded for
        // a long stretch. registration.update() is a no-op network-wise if
        // sw.js is byte-identical to what's already installed.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") registration.update().catch(() => {});
        });
        setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
      })
      .catch(() => {
        /* offline-caching is a nice-to-have, never a requirement — fail silently */
      });

    // Fires once a new SW has installed (skipWaiting) and activated
    // (clients.claim) and actually taken over this tab's requests — the
    // signal that whatever's currently loaded in memory is now stale.
    // Guarded with a one-shot flag: per spec this can also fire once on a
    // brand-new install (no previous controller → first controller), which
    // just costs a first-time visitor one harmless extra reload, not a
    // loop — the guard is what prevents an actual loop if it ever fired
    // more than once.
    let reloadedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloadedForUpdate) return;
      reloadedForUpdate = true;
      window.location.reload();
    });
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
initI18n(); // must run before anything else renders text, including the auth screen
initScan({
  logNewFood: submitNewLog,
  announceLogged: announceLoggedFood,
  // Re-paints Today's Journal once a just-confirmed scan's thumbnail is
  // actually ready in src/log/scanThumbs.ts's cache — the log itself already appeared
  // (the optimistic insert), just without a photo yet until this fires.
  onThumbnailsUpdated: () => render(),
  onReturnToEdit: returnToEditWithMergedIngredients,
});
// Perf audit Phase 2 — initProgress/initCoachChat/
// initMealSuggester/initDiscover all used to run unconditionally right here,
// at boot. Each now runs from inside its own loadXModule() (top of file)
// instead, the first time that module is actually dynamically imported —
// see each loader's own comment for exactly when that is. initTrain stays
// here (still statically imported — see the import block's comment).
initTrain();
// src/train/ must not import switchView (app.js imports IT, so that would
// close a cycle) — the one route it needs is injected here instead.
setOpenTrainTab(() => switchView("train"));
// analyticsContextBridge (not a direct setAnalyticsContext call) — the
// analytics module isn't loaded yet at this point in a cold boot; the bridge
// queues this and forwards it the moment loadProgressModule() loads it
// (see that loader's own comment).
analyticsContextBridge.push({
  getTargetsPayload: () => (state.targets ? currentTargetsPayload() : null),
  onTargetsUpdated: (updated) => {
    state.targets = updated;
    showHeader(state.targets);
  },
});
initNotifications();
// Damage Control's two side-effecting actions, injected here so the module
// stays decoupled from app state and the Workout Diary:
//   - "Move it": logs a duration-based cardio session (backend computes the
//     burn — POST /workouts/sessions {activity, duration_minutes}),
//     optimistic with an Undo toast, then refreshes the diary's own cache.
//   - "Trim tomorrow": folds the one-day override response into state.targets
//     so the dashboard ring retargets on the next render, no full reload.
setDamageControlHooks({
  openWorkout: async ({ activity, durationMinutes }) => {
    try {
      const session = await api.createWorkoutSession({ activity, duration_minutes: durationMinutes });
      await loadWorkoutSessions();
      showToast(t("damageControl.moveItLogged", { minutes: durationMinutes }), "success", {
        label: t("damageControl.moveItUndo"),
        onClick: async () => {
          try {
            await api.deleteWorkoutSession(session.id);
            await loadWorkoutSessions();
          } catch {
            /* best-effort — the diary refetches on its next open anyway */
          }
        },
      });
    } catch {
      showToast(t("damageControl.moveItError"), "error");
    }
  },
  onTrim: (res) => {
    if (!state.targets) return;
    // Keep local state in sync with what the server now holds. The override
    // is for TOMORROW, so today's dashboard is unchanged — the trimmed
    // effective_daily_calories arrives on the next GET /targets (loadAll on
    // the first open tomorrow). No render() needed here today.
    state.targets = {
      ...state.targets,
      temp_calorie_override: res.temp_calorie_override,
      temp_override_date: res.temp_override_date,
    };
  },
});
// Zero backend dependency (localStorage-only) — doesn't need to wait for
// loadAll()/sign-in like every other dashboard card here, so it's wired up
// directly in the boot sequence rather than from onSignedIn below.
initSheetDragToDismiss();
// System back closes the top sheet, then returns to the dashboard, then
// leaves — see backButton.js. After the sheets are wired, before sign-in.
initBackButton({ closeSheet });
initTabSwipe();
initPhotoStore();
initPhotoLightbox();
initPdfArchiveStore();
// This is a pure document-level event delegation
// setup (see its own comment in ui.js), so it belongs in the boot sequence
// rather than gated behind sign-in.
initNumericInputGuards();
// Pure DOM/scroll wiring, needed before the auth
// screen's own scroll even happens.
initScrollProgress();

initPullToRefresh(el("view-dashboard"), loadAll);

// The offline banner, and sending what waited (src/data/writeQueue.ts).
initWriteQueue();

// ---------------------------------------------------------------------------
// First run (UPGRADE_PLAN.md Phase 2.6, src/onboarding/). A new account sees
// the onboarding: goal, body, activity, then the day's numbers, saved as its
// targets; then its first real log and an optional daily reminder. After it
// (or a skip) the dashboard shows the "First steps" card until its four steps
// are done or it is hidden, and Progress, Discover and Train each explain
// themselves once (tabTips.ts). The onboarding and the card are React
// islands loaded on demand: a returning user downloads neither.
// ---------------------------------------------------------------------------

let firstRunGeneration = 0;
let firstRunUserId = null;
let removeOnboarding = null;
let removeFirstSteps = null;

function loadFirstRunModule() {
  return import("../src/onboarding/mount.tsx");
}

// After a sign-in's first load. `signInRun` drops a check that finished
// after a sign-out or a different sign-in.
async function startFirstRun(userId, boot, signInRun) {
  if (!userId || !state.targets || signInRun !== firstRunGeneration) return;
  // A draft parked after its targets were saved (the app was closed on the
  // first-log or reminder step) resumes there, even from the cache.
  const resumable = onboardingResumable(userId);
  const isNew =
    (boot?.fresh === true || resumable) &&
    needsOnboarding({
      onboardingCompletedAt: state.targets.onboarding_completed_at,
      daysLogged: state.targets.days_logged ?? 0,
      hasLogs: state.logs.length > 0,
      completedOnDevice: onboardingDoneOnDevice(userId),
      resumable,
    });
  if (!isNew) {
    if (showsWhatsNew(userId, state.targets.onboarding_completed_at)) showWhatsNew(userId, signInRun);
    else showFirstSteps(userId, signInRun);
    return;
  }
  const mod = await loadFirstRunModule();
  if (signInRun !== firstRunGeneration || removeOnboarding) return;
  // Both ways out end the same: done on this device, done on the server
  // (idempotent; already sent at the payoff when that was reached), and the
  // dashboard's First steps and the tab tips switched on.
  const wrapUp = () => {
    markOnboardingDoneOnDevice(userId);
    api.completeOnboarding().catch(() => {});
    activateFirstSteps(userId);
    enableTips(userId);
  };
  removeOnboarding = mod.mountOnboarding({
    userId,
    saveTargets: (targets, answers) => saveOnboardingTargets(targets, answers),
    openScan: (mode) => openScanForOnboarding(mode),
    logQuickFood: (food, name) => logOnboardingQuickFood(food, name),
    today: () => ({
      eaten: todaysLogs(state.logs).reduce((sum, log) => sum + (Number(log.calories) || 0), 0),
      target: state.targets?.daily_calories ?? 0,
    }),
    remindersAvailable: canOfferReminders(),
    turnOnReminder: (time) => turnOnDailyReminder(time),
    onSkip: wrapUp,
    onDone: wrapUp,
    onClosed: () => {
      removeOnboarding = null;
      if (signInRun === firstRunGeneration) showFirstSteps(userId, signInRun);
    },
  });
}

// Saves what the onboarding worked out. Throws if the targets could not be
// saved, which keeps the onboarding on its payoff with a retry message.
// `recalc` is an existing account choosing recalculated numbers: its water
// target is left alone (the side-by-side never showed it), the weigh-in is
// logged only if the weight was changed, and nothing is marked complete.
async function saveOnboardingTargets(targets, answers, recalc = null) {
  const manual = answers.manualCalories !== undefined;
  const payload = {
    ...currentTargetsPayload(),
    daily_calories: targets.calories,
    daily_protein: targets.protein,
    daily_carbs: targets.carbs,
    daily_fats: targets.fats,
    goal_type: answers.goal ?? state.targets.goal_type ?? "maintain",
  };
  if (!manual) {
    payload.age = Math.round(validOnboardingAnswer(answers, "age"));
    payload.height_cm = validOnboardingAnswer(answers, "height");
    payload.biological_sex = answers.sex;
    payload.activity_level = answers.activity;
  }
  const water = recalc ? null : onboardingWaterFor(answers);
  if (water) payload.daily_water_ml = water;
  const updated = await api.updateTargets(payload);

  // The rest is best-effort: the targets are what the user came for.
  const weight = validOnboardingAnswer(answers, "weight");
  const weighed = weight === null ? null : Math.round(weight * 10) / 10;
  if (weighed !== null && weighed !== recalc?.weightBefore) api.addWeight(weighed).catch(() => {});
  if (recalc) {
    state.targets = { ...state.targets, ...updated };
    render();
    return;
  }
  // Marked on the server now, so another device never asks again; this
  // device is marked when the flow ends (its draft still resumes until then).
  const marked = await api.completeOnboarding().catch(() => null);
  state.targets = { ...updated, onboarding_completed_at: marked?.onboarding_completed_at ?? null };
  render();
}

// The first real log goes through the app's own scan sheet, so it gets the
// review form, the portion chips and the daily AI quota like any other.
// Resolves when the sheet closes: true if today gained a log meanwhile.
function openScanForOnboarding(mode) {
  return new Promise((resolve) => {
    const sheet = el("scan-sheet");
    if (!sheet || blockIfDayLocked() || !openScanSheetFresh(mode)) {
      resolve(false);
      return;
    }
    const before = todaysLogs(state.logs).length;
    openSheet("scan-sheet");
    const observer = new MutationObserver(() => {
      if (!sheet.hidden) return;
      observer.disconnect();
      resolve(todaysLogs(state.logs).length > before);
    });
    observer.observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
  });
}

// The offline (and no-AI) way: a common food, priced in model.ts. The usual
// optimistic path, so it is queued like any other log when offline.
function logOnboardingQuickFood(food, name) {
  const before = todaysLogs(state.logs).length;
  submitNewLog({
    food_name: name,
    weight_g: food.weight_g,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fats: food.fats,
    fiber: food.fiber,
    source: "manual",
  }).catch(() => {});
  return todaysLogs(state.logs).length > before;
}

// An account that predates the onboarding: one card offering what it added.
async function showWhatsNew(userId, signInRun) {
  const root = el("first-steps-root");
  if (!root || removeFirstSteps) return;
  const mod = await loadFirstRunModule();
  if (signInRun !== firstRunGeneration || removeFirstSteps) return;
  removeFirstSteps = mod.mountWhatsNew(root, {
    userId,
    onRecalc: () => startRecalc(userId, signInRun),
    onTips: () => {
      resetTips(userId);
      showToast(t("tips.resetToast"), "success");
    },
    onClosed: () => {
      removeFirstSteps = null;
    },
  });
}

// The onboarding's flow from the goal on, with this account's profile filled
// in, ending on its current numbers beside the recalculated ones.
async function startRecalc(userId, signInRun) {
  if (removeOnboarding || !state.targets) return;
  const tg = state.targets;
  let weightBefore = null;
  try {
    const weights = await api.listWeight(30);
    const latest = [...(weights || [])].sort((a, b) => String(b.logged_at).localeCompare(String(a.logged_at)))[0];
    if (latest && Number.isFinite(Number(latest.weight_kg))) weightBefore = Math.round(Number(latest.weight_kg) * 10) / 10;
  } catch {
    /* no weigh-in to start from: the field starts empty */
  }
  const text = (v) => (v === null || v === undefined || v === "" ? undefined : String(v));
  const answers = {
    goal: ["cut", "maintain", "bulk"].includes(tg.goal_type) ? tg.goal_type : undefined,
    sex: ["female", "male"].includes(tg.biological_sex) ? tg.biological_sex : undefined,
    age: text(tg.age),
    height: text(tg.height_cm),
    weight: text(weightBefore),
    activity: ["sedentary", "light", "moderate", "active", "very_active"].includes(tg.activity_level)
      ? tg.activity_level
      : undefined,
  };
  const mod = await loadFirstRunModule();
  if (signInRun !== firstRunGeneration || removeOnboarding) return;
  removeOnboarding = mod.mountOnboarding({
    userId,
    recalc: {
      answers,
      current: {
        calories: Number(tg.daily_calories) || 0,
        protein: Number(tg.daily_protein) || 0,
        carbs: Number(tg.daily_carbs) || 0,
        fats: Number(tg.daily_fats) || 0,
      },
    },
    saveTargets: (targets, recalcAnswers) => saveOnboardingTargets(targets, recalcAnswers, { weightBefore }),
    openScan: () => Promise.resolve(false),
    logQuickFood: () => false,
    today: () => ({ eaten: 0, target: 0 }),
    remindersAvailable: false,
    turnOnReminder: () => Promise.resolve("failed"),
    onSkip: () => {},
    onDone: () => showToast(t("tips.targetsUpdated"), "success"),
    onClosed: () => {
      removeOnboarding = null;
    },
  });
}

async function showFirstSteps(userId, signInRun) {
  const root = el("first-steps-root");
  if (!root || removeFirstSteps || !showsFirstSteps(userId)) return;
  const mod = await loadFirstRunModule();
  if (signInRun !== firstRunGeneration || removeFirstSteps) return;
  removeFirstSteps = mod.mountFirstSteps(root, {
    userId,
    actions: {
      meal: () => el("fab-add")?.click(),
      water: () => addWater(WATER_GLASS_ML),
      favourite: () => switchView("saved"),
      ollie: () => shellHost.openCoach(),
    },
    onHidden: () =>
      showToast(t("tips.firstStepsHidden"), "default", {
        label: t("common.undoAction"),
        onClick: () => {
          if (signInRun !== firstRunGeneration) return;
          unhideFirstSteps(userId);
          // The card's own fold may still be running; let it unmount first.
          setTimeout(() => showFirstSteps(userId, signInRun), 600);
        },
      }),
    onClosed: () => {
      removeFirstSteps = null;
    },
  });
}

// Once per tab, for accounts the first run switched tips on for.
let tabTipsModule = null;
function maybeShowTabTip(view) {
  const userId = firstRunUserId;
  tabTipsModule?.hideTabTip();
  if (!userId || removeOnboarding || !tipPending(userId, view)) return;
  const run = firstRunGeneration;
  import("../src/onboarding/tabTips.ts")
    .then((mod) => {
      tabTipsModule = mod;
      return mod.showTabTip(
        userId,
        view,
        () => run === firstRunGeneration && !el(`view-${view}`)?.hidden && !document.querySelector(".sheet-overlay:not([hidden])"),
      );
    })
    .catch(() => {});
}

// Settings → "Show tips again" (src/settings/AppSettings.tsx): each tab
// explains itself once more. False when nobody is signed in.
registerStreakSource(computeSimpleStreak);
registerTipsReset(() => {
  if (!firstRunUserId) return false;
  resetTips(firstRunUserId);
  return true;
});

function endFirstRun() {
  firstRunGeneration += 1;
  firstRunUserId = null;
  tabTipsModule?.hideTabTip();
  removeOnboarding?.();
  removeOnboarding = null;
  removeFirstSteps?.();
  removeFirstSteps = null;
}

initAuth({
  onSignedIn: (session) => {
    // Restore this account's cached dashboard before loadAll() needs it.
    // The recovery-link path signs in without handing over a session, so
    // fall back to asking the client for it.
    resetBridge();
    const signInRun = ++firstRunGeneration;
    const userIdReady = (
      session?.user?.id
        ? Promise.resolve(session.user.id)
        : supabaseClient.auth.getSession().then(({ data }) => data.session?.user?.id)
    ).catch(() => null);
    cacheReady = userIdReady
      .then((userId) => {
        // Offline writes are replayed only for the account that made them
        // (see db.js's setQueueOwner).
        setQueueOwner(userId);
        setAccount(userId);
        return userId ? startCacheSession(queryClient, userId) : endCacheSession(queryClient);
      })
      .catch(() => {});
    // The old device-wide snapshot (see loadAll's offline fallback) is not
    // read any more; delete what an earlier version left on disk.
    clearDashboardSnapshot();
    // Same for the old device-wide copy of the workout sessions: they live in
    // this account's query cache now (src/train/sessionsStore.ts).
    clearWorkoutSessionsCache();
    // Left by the guided tutorial that tabTips.ts replaced (Phase 2.6b).
    try {
      localStorage.removeItem("ironlog_tutorial_seen");
      localStorage.removeItem("ironlog_tutorial_resume_step");
    } catch {
      /* storage blocked: nothing to clean */
    }
    // Checked BEFORE closeAllSheets() below, since that call itself would
    // otherwise look identical to a real dismissal — see src/log/scan.ts's
    // wasScanSheetOpenBeforeReload() docs for why a `hidden` flip alone can't
    // tell "the user closed it" apart from "the sheet was just never
    // reopened yet on this fresh boot".
    const reopenScanSheet = wasScanSheetOpenBeforeReload();
    closeAllSheets(); // guard against a sheet left open by a previous session
    const destination = bootDestination;
    bootDestination = null;
    switchView(destination?.kind === "view" ? destination.view : "dashboard");
    // A brand-new account is shown the first-run onboarding once its data
    // has loaded (startFirstRun decides who that is).
    Promise.all([loadAll(), userIdReady])
      .then(([boot, userId]) => {
        if (signInRun === firstRunGeneration) firstRunUserId = userId ?? null;
        return startFirstRun(userId, boot, signInRun);
      })
      .catch(() => {});
    // Per sign-in, not once at boot — see loadNotificationState's comment.
    loadNotificationState();
    // If this boot came from tapping the Sunday recap push, open that sheet
    // now (after closeAllSheets, so it isn't immediately dismissed). The
    // sheet fetches its own data, so it doesn't need to wait on loadAll().
    if (destination?.kind === "sheet") goToDestination(destination);
    // Catches a queue left over from a previous offline session immediately
    // on sign-in, rather than waiting for the next 'online' event or the
    // 30s safety-net poll (see below) to notice it.
    // After cacheReady: that is where this account becomes the queue's owner.
    cacheReady.then(() => {
      if (navigator.onLine) sendQueue();
      else showQueue();
    });
    // The "WhatsApp bug" fix: an installed PWA getting memory-discarded and
    // reloaded while the AI scan sheet was open (see src/log/scan.ts's DRAFT_KEY
    // comment for the full mechanism) used to leave the user back on a plain
    // dashboard with no indication anything was in progress. Restoring it
    // here — rather than silently losing that context — is what makes the
    // sheet "remain fully intact and visible" across that kind of interruption,
    // not just across a normal open/close.
    if (reopenScanSheet && openScanSheetFresh()) {
      openSheet("scan-sheet");
      showToast(t("scan.restoredInProgress"), "default");
    }
    // Fire-and-forget: a non-critical suggestion source for the food-name
    // datalist (syncFoodNameOptions), not worth blocking or slowing the
    // critical dashboard load in loadAll() above for, and fine to just skip
    // silently if it fails (autocomplete still works from saved meals/recent
    // logs alone).
    api
      .getPopularFoods()
      .then((res) => {
        popularFoodNames = res.names || [];
        syncFoodNameOptions();
      })
      .catch(() => {});
  },
  onSignedOut: () => {
    endFirstRun();
    resetNotificationState();
    // The logger, the diary and any session fetch still in flight belong to
    // the account that is leaving.
    resetTrain();
    // Discover's cooked counter, rotation, challenge and Tonight's pick are
    // this account's too (only if the tab's module was ever loaded).
    discoverLoadPromise?.then((m) => m.resetDiscover()).catch(() => {});
    // So are the Progress tab's trends, weigh-ins, measurements and
    // milestones: it paints its cache before refetching, so without this the
    // next account to sign in would see this one's first.
    progressLoadPromise?.then(({ progressMod }) => progressMod.resetProgress()).catch(() => {});
    // The Pantry's library, filters and order belong to this account too.
    pantryLoadPromise?.then((m) => m.resetPantryScreen()).catch(() => {});
    readyNowContext = { remaining: null, savedMeals: [] };
    // So is Damage Control's card and its "already shown today".
    resetDamageControl();
    // And the meal suggester's ideas, filters and budget.
    mealSuggesterLoadPromise?.then((m) => m.resetMealSuggester()).catch(() => {});
    // And the AI Coach: the conversation (its history would be sent with the
    // next account's first question), Ollie's hearts and what he last saw
    // logged, and the coach's numbers (the Progress tab may have pushed a
    // weight forecast even if the sheet was never opened).
    coachChatLoadPromise?.then((m) => m.resetCoachSheet()).catch(() => {});
    resetPet();
    import("../src/coach/coachInsight").then((m) => m.resetContext()).catch(() => {});
    // The account's cached dashboard is deleted, in memory and on disk: a
    // signed-out device should not keep someone's food log.
    resetBridge();
    dropPendingDeletes();
    setQueueOwner(null);
    setAccount(null);
    showQueue();
    cacheReady = endCacheSession(queryClient, { forget: true }).catch(() => {});
    state = {
      targets: null,
      logs: [],
      water: { total_ml: 0, target_ml: 3000, entries: [] },
      savedMeals: [],
      // Per-user data — must not survive into the next account's session.
      customFoods: [],
      customFoodsLoaded: false,
      dayState: null,
      editingLogId: null,
      // Ollie's hearts are per account too; the next sign-in loads its own.
      pet: { hearts: 4, mood: "happy", max_hearts: 4 },
    };
    paintDay();
    paintJournal();
    showHeader(null);
    setAddOpen(false);
    showWater(state.water); // render() above skips a signed-out screen
    resetManual();
    resetDayDetail();
    closeSaveChoice();
    resetCustomFood();
    editingSavedMealId = null;
    closeAllSheets(); // nothing should render on top of the login screen
    clearScanDraft(); // don't let a stale "reopen the scan sheet" flag survive into the next sign-in
    // The Pantry's two local stores are keyed by saved-meal id and describe ONE
    // account's habits, so they belong to the session exactly like the state
    // object above. Without this the next account signed in on this device
    // starts with the previous account's usage counts and photos still on disk
    // — and unlike `state`, a sign-out does not reload, so the in-memory
    // mirrors would keep serving them too. Fire-and-forget: nothing on the
    // login screen reads either store.
    clearAllSavedMealStats();
    clearAllSavedMealPhotos();
    switchView("dashboard");
  },
});
