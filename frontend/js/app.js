import { api, isConnectivityError, warmBackend } from "./api.js";
import { initAuth } from "./auth.js";
import {
  clearDraft as clearScanDraft,
  getScanThumbnailUrl,
  initScan,
  openScanSheetFresh,
  refreshThumbnailCache,
  replaceScanThumbnail,
  setDayLockContext as setScanDayLockContext,
  wasScanSheetOpenBeforeReload,
} from "./scan.js";
import { createLogDayPicker } from "./logDayPicker.js";
import { initBackButton } from "./backButton.js";
// perf audit Phase 2 — progress.js, analytics.js, aiCoach.js, coachChat.js,
// mealSuggester.js, discover.js, and tutorial.js are no longer statically
// imported here. Each is dynamically import()'d the first time its own
// screen is actually opened — see the "Code-split modules" section below
// (loadProgressModule/loadDiscoverModule/loadMealSuggesterModule/
// loadCoachChatModule/loadTutorialModule) for the loaders, and each of
// those functions' own comments for exactly which UI action triggers it.
// workouts/index.js and routines.js stay static below despite being on the
// original "defer this" list: routines.js's loadWeeklyPlan() is called
// unconditionally from this file's own core loadAll() (it feeds an
// always-visible dashboard prompt, not something gated behind opening a
// tab), and routines.js itself statically imports workouts/index.js's
// startRoutineToday() — deferring either one would either delay that
// dashboard prompt on every load or require pulling loadWeeklyPlan() out
// into its own tiny module, which is real feature-module surgery, not a
// zero-behavior-change import conversion. ingredientsList.js (further
// below) stays static for the same class of reason: js/scan.js, the core
// photo-scan flow, needs it unconditionally.
import {
  applySyncedWorkoutSession,
  dropUnsyncableWorkoutSession,
  initWorkoutDiary,
  loadWorkoutSessions,
  onTrainTabOpened,
  setOpenTrainTab,
} from "./workouts/index.js";
import { initRoutines, loadWeeklyPlan } from "./workouts/routines.js";
import { initNotifications, loadNotificationState, resetNotificationState } from "./notifications.js";
import { PetHud } from "./petHud.js";
import { initDamageControl, maybeTriggerDamageControl } from "./damageControl.js";
import { initFastingTimer } from "./fastingTimer.js";
import { setSuggestionsContext } from "./suggestions.js";
import {
  bandFor,
  clearAllSavedMealStats,
  forgetSavedMealStat,
  loadSavedMealStats,
  logCountFor,
  monthlyRotation,
  recordSavedMealUse,
  shouldGroupIntoBands,
  unrecordSavedMealUse,
  wearTier,
} from "./savedMealStats.js";
import {
  attachPhotoFromLog,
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
  computeMacroContributions,
  deleteWithUndo,
  escapeHtml,
  fadeOutSkeleton,
  formatFileSize,
  getActivePillType,
  initNumericInputGuards,
  initPullToRefresh,
  initSheetDragToDismiss,
  isTabSwipeActive,
  openSheet,
  renderDayDetailList,
  renderDayDetailTotals,
  renderDaySavedPickerList,
  renderJournal,
  renderNutritionSummary,
  renderPdfArchive,
  renderRecipeIngredientList,
  renderWaterSummary,
  renderPantryList,
  resetPillTabs,
  setGreeting,
  setStatusBannerTone,
  setTabSwipeActive,
  showToast,
  vibrate,
  wirePillTabs,
} from "./ui.js";
import { applyStaticTranslations, getLanguage, getLocale, initI18n, onLanguageChange, registerDictionary, t } from "./i18n.js";
import { getCalorieStatus } from "./coach.js";
import { roundTo1 } from "./nutritionMath.js";
import { asImplicitIngredient, createIngredientsEditor } from "./ingredientsList.js";
import {
  cacheFoodNames,
  countQueuedWrites,
  deleteRecentScanByLogId,
  enqueueWrite,
  getCachedFoodNames,
  getDashboardSnapshot,
  listQueuedWrites,
  removeQueuedWrite,
  updateQueuedWrite,
  saveDashboardSnapshot,
} from "./db.js";
import { fireConfetti } from "./confetti.js";
import { resolveAvatarUrl } from "./avatar.js";
import { bannerSrc, resolveBanner } from "./profileBanner.js";
import { getLastUpdated as getLegalLastUpdated, getLegalDoc, renderLegalSectionsHtml } from "./legalContent.js";
import { initPhotoStore, purgeStalePhotos, removeHeroPhoto } from "./photoStore.js";
import { initPhotoLightbox, openPhotoLightbox } from "./photoLightbox.js";
import {
  archivePdfReport,
  deleteArchivedReport,
  getArchivedReportFile,
  getArchiveUsageSummary,
  initPdfArchiveStore,
  listArchivedReports,
} from "./pdfArchiveStore.js";

const el = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Code-split modules — perf audit Phase 2
// ---------------------------------------------------------------------------
// progress.js, analytics.js, discover.js, mealSuggester.js, coachChat.js,
// aiCoach.js, and tutorial.js are no longer statically imported by this
// file — each is fetched via a dynamic import() the first time its own
// screen is actually needed, instead of being parsed as part of the same
// synchronous bundle the dashboard's own critical path is in. Two trigger
// patterns:
//   1. A handler this file already owns (a nav-btn click, the FAB's
//      "Suggest a meal" option, the boot-time background warm-up below,
//      the sign-in flow) just `await`s or `.then()`s the loader inline.
//   2. loadCoachChatModule is different: coachChat.js wires its OWN click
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
// js/petHud.js's dashboard-triggered feed/hydrate celebration, which can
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
const tutorialContextBridge = makeContextBridge();
const aiCoachContextBridge = makeContextBridge();
const discoverContextBridge = makeContextBridge();
const mealSuggesterContextBridge = makeContextBridge();
const mealSuggesterDayLockBridge = makeContextBridge();
const analyticsContextBridge = makeContextBridge();

// Set once loadProgressModule() resolves — lets render() (below) skip
// progress.js's syncLiveTotals() entirely while the module isn't loaded
// yet, rather than forcing it to load just to receive a data-sync call.
// Safe to skip: progress.js's own renderProgress() already does a full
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
// swipe's pre-drag preload. Bundles analytics.js in too — Adaptive Goal
// insights render inside the Progress tab, right alongside progress.js's
// own content (see switchView's existing "both fire together" comment,
// unchanged from before this split).
function loadProgressModule() {
  if (!progressLoadPromise) {
    progressLoadPromise = Promise.all([
      import("./progress.js"),
      import("./analytics.js"),
      import("./i18n-chunks/progress-strings.js"),
      import("./i18n-chunks/analytics-strings.js"),
    ]).then(([progressMod, analyticsMod, progressDict, analyticsDict]) => {
      registerDictionary(progressDict);
      registerDictionary(analyticsDict);
      applyStaticTranslations();
      progressModuleRef = progressMod;
      analyticsContextBridge.bind(analyticsMod.setContext);
      analyticsMod.initAnalytics();
      progressMod.initProgress({
        onDayClick: openDayDetailSheet,
        // Routed through the same function the Pantry cards use, so there is
        // exactly one place a saved item's use gets recorded (Phase 3's tally)
        // rather than a call at every site. It also hands the Ready Now shelf
        // the undo window the Pantry cards already had.
        // KNOWN, deliberately not fixed here: for a multi-serving recipe this
        // now logs ONE serving (what the Pantry does) while the shelf card
        // still shows the whole batch's calories, because suggestions.js ranks
        // on the stored snapshot. No saved meal currently has servings > 1, so
        // nothing changes today; the fix belongs with that ranking, not here.
        onLogSuggestedMeal: (meal) => logSavedItemWithUndo(meal),
        // The Adaptive Goals / Weight Forecast blocks now live inside the
        // Progress detail sheet (Calories / Weight tiles) — analytics.js
        // still owns them, so refresh it when one of those sheets opens.
        onDetailSheetOpen: (key) => {
          if (key === "calories" || key === "weight") analyticsMod.renderAnalyticsInsights();
        },
      });
      return { progressMod, analyticsMod };
    });
  }
  return progressLoadPromise;
}

let discoverLoadPromise = null;
// Triggered by: the boot-time background warm-up (loadAll, below), the
// Discover nav-btn (switchView), and the Discover-direction tab swipe's
// pre-drag preload.
function loadDiscoverModule() {
  if (!discoverLoadPromise) {
    discoverLoadPromise = Promise.all([import("./discover.js"), import("./i18n-chunks/discover-strings.js")]).then(
      ([discoverMod, discoverDict]) => {
        registerDictionary(discoverDict);
        applyStaticTranslations();
        discoverContextBridge.bind(discoverMod.setDiscoverContext);
        discoverMod.initDiscover({ onDataChanged: loadAll });
        return discoverMod;
      }
    );
  }
  return discoverLoadPromise;
}

let mealSuggesterLoadPromise = null;
// Triggered by: the FAB add-sheet's "Suggest a meal" option, and Damage
// Control's own suggestion callback — both funnel through this one loader.
function loadMealSuggesterModule() {
  if (!mealSuggesterLoadPromise) {
    mealSuggesterLoadPromise = Promise.all([
      import("./mealSuggester.js"),
      import("./i18n-chunks/mealSuggester-strings.js"),
    ]).then(([mealSuggesterMod, mealSuggesterDict]) => {
      registerDictionary(mealSuggesterDict);
      applyStaticTranslations();
      mealSuggesterContextBridge.bind(mealSuggesterMod.setContext);
      mealSuggesterDayLockBridge.bind(mealSuggesterMod.setDayLocked);
      mealSuggesterMod.initMealSuggester({ logSuggestion: logMealSuggestion });
      return mealSuggesterMod;
    });
  }
  return mealSuggesterLoadPromise;
}

// The Weekly Recap sheet (js/weeklyRecap.js) lives in the coachChat chunk,
// but the notification deep-link needs to open it WITHOUT dragging in Ollie
// 3D / PetHud / the whole coach sheet — so it's imported on its own here.
// weeklyRecap.js self-inits its listeners on first import (idempotent), so
// this is safe whether it loads via this path or via the coach sheet first.
function openWeeklyRecap() {
  return import("./weeklyRecap.js")
    .then((mod) => mod.openWeeklyRecapSheet())
    .catch(() => {});
}

// Notification deep-link (backend sends `?view=weekly_recap` on the Sunday
// recap push — see backend/services/notification_scheduler.py). Two arrival
// paths converge here:
//   - app launched cold from the tap  -> the param is in location.search on
//     first sign-in; open the sheet, then strip the param via replaceState
//     so a manual refresh doesn't reopen it.
//   - app was already open  -> sw.js focuses the tab and postMessages
//     { type: "ironlog:notification-navigate", view } (listener below).
function maybeOpenRecapFromDeepLink() {
  const params = new URLSearchParams(location.search);
  if (params.get("view") !== "weekly_recap") return;
  params.delete("view");
  const qs = params.toString();
  history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
  openWeeklyRecap();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type !== "ironlog:notification-navigate") return;
    // Only act once the user is actually signed in (state.targets is set by
    // loadAll() after sign-in) — otherwise the sheet's own fetch would just
    // 401 behind the login screen.
    if (event.data.view === "weekly_recap" && state.targets) openWeeklyRecap();
  });
}

let tutorialLoadPromise = null;
// Triggered once, from the sign-in flow (see onSignedIn, below) — not
// gated behind a tab click the way the others are, since the tutorial has
// no tab of its own; maybeAutoStartTutorial()'s own internal check (has
// this user already seen it?) is what actually decides whether anything
// visible happens. A returning user who's already seen it still pays for
// this one dynamic import + i18n chunk once per sign-in, but never pays
// for it on cold boot before sign-in resolves, and never pays for the old
// always-bundled cost on every session regardless of whether they'd ever
// see it.
function loadTutorialModule() {
  if (!tutorialLoadPromise) {
    tutorialLoadPromise = Promise.all([import("./tutorial.js"), import("./i18n-chunks/tutorial-strings.js")]).then(
      ([tutorialMod, tutorialDict]) => {
        registerDictionary(tutorialDict);
        applyStaticTranslations();
        // setTutorialContext, not setContext. tutorial.js has never exported a
        // `setContext` — every OTHER bridge's target module does, and this one
        // was written to match them rather than to match its own module.
        //
        // Found in perf audit Sprint 4 while checking whether setTutorialContext
        // was dead code. It reads as dead to a static scan precisely BECAUSE of
        // this bug, and deleting it would have made the breakage permanent.
        //
        // Both orderings were broken, one of them badly:
        //   - render() pushed first (the usual order — loadAll() renders while
        //     this import is still in flight): bind() stores undefined, then
        //     immediately calls it because hasPushed is true. That TypeError
        //     lands inside this .then() with no .catch behind it, so it takes
        //     initTutorial() on the next line with it — the whole onboarding
        //     tutorial silently never initialised.
        //   - this import resolved first: no throw, because push()'s own
        //     `if (realSetter)` skips an undefined setter — but context then
        //     never reached the module at all, so its `interactive` step gating
        //     ran on defaults forever.
        tutorialContextBridge.bind(tutorialMod.setTutorialContext);
        tutorialMod.initTutorial();
        return tutorialMod;
      }
    );
  }
  return tutorialLoadPromise;
}

let coachChatLoadPromise = null;
// #ai-coach-btn (header avatar) and #status-banner (dashboard) both open
// the same AI Coach sheet — but the code that decides what a click on
// either one DOES lives entirely inside coachChat.js's own initCoachChat()
// (it wires both listeners itself). That means this file can't just
// `await` this loader inline the way switchView does for progress/
// discover — by the time this file would know to await anything,
// coachChat.js's own click handler is what needed to exist already. The
// fix: two lightweight bootstrap listeners below do nothing but load the
// module and, once initCoachChat() has attached its real listeners,
// re-dispatch the SAME click — which then runs the real handler (vibrate,
// press animation, opening the sheet) as if coachChat.js had been there to
// catch it the first time. Both bootstrap listeners are explicitly removed
// the instant loading actually starts (not left to a `{ once: true }` on
// just the one that got clicked) — otherwise, whichever button the user
// did NOT click first would still have this bootstrap listener attached,
// and ITS next real click would fire twice: once from the (now-instantly-
// resolving) bootstrap trying to load-then-redispatch, and once from
// coachChat.js's own already-attached real listener responding to that
// same original click.
function loadCoachChatModule() {
  if (!coachChatLoadPromise) {
    el("ai-coach-btn").removeEventListener("click", coachChatBootstrap);
    el("status-banner")?.removeEventListener("click", coachChatBootstrap);
    coachChatLoadPromise = Promise.all([import("./coachChat.js"), import("./aiCoach.js")]).then(
      ([coachChatMod, aiCoachMod]) => {
        aiCoachContextBridge.bind(aiCoachMod.setContext);
        coachChatMod.initCoachChat();
        return coachChatMod;
      }
    );
  }
  return coachChatLoadPromise;
}
function coachChatBootstrap() {
  loadCoachChatModule().then(() => el("ai-coach-btn").click());
}
el("ai-coach-btn").addEventListener("click", coachChatBootstrap);
el("status-banner")?.addEventListener("click", coachChatBootstrap);

// Fired immediately on script load, well before sign-in — see api.js for why
// this returns a promise instead of being pure fire-and-forget.
const backendWarmup = warmBackend();

export let state = {
  targets: null,
  logs: [],
  water: { total_ml: 0, target_ml: 3000, entries: [] },
  savedMeals: [],
  // Which Pantry filter chips are ON in the Saved view. A Set, not a single
  // value, because the chips are additive: any combination is valid and an
  // EMPTY set is the meaningful default — "show me everything I have saved",
  // the state the old three-tab strip had no way to express.
  savedFilters: new Set(), // subset of "meal" | "product" | "custom"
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

// Set only while the save-favorite choice sheet (tapping the bookmark icon
// on a today's-log row) is open — that row has no form context to attach a
// meal/product toggle to, unlike the manual-entry and scan-result forms.
let pendingFavoriteLog = null;

// Snapshot of the log being edited, captured when the sheet opens — lets a
// weight-only edit compute the same rescale the backend would (see
// backend/routers/logs.py) and apply it instantly, instead of waiting on a
// round trip for what's ultimately just arithmetic.
let editingLogSnapshot = null;

// Set (to a YYYY-MM-DD date string) only when the manual sheet is being used
// to add a *new*, backdated entry from the day-detail sheet (Daily History →
// tap a past day → "+ Add") — see openManualSheet()/openDayDetailSheet()
// below. null in every other case, including while editing an existing log
// (edits never change which day an entry belongs to).
let manualTargetDate = null;

// Set while the day-detail sheet (Daily History → tap a day) is open, to the
// date it's showing — render() keeps that list in sync with state.logs for
// free, the same way it already keeps the dashboard and saved-meals list in
// sync after any mutation.
let dayDetailDate = null;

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
// whichever kind the Saved tab is filtered to (state.savedFilters), so the
// new item lands in "that specific zone" the user was actually looking at.
let creatingSavedMealType = null;

// ---------------------------------------------------------------------------
// In-progress draft persistence for a brand-new manual entry — same
// underlying issue and same sessionStorage-based fix as scan.js's scan-sheet
// draft (see its own comment for why: an installed PWA backgrounded for a
// while can get fully discarded and reloaded by the OS, not just suspended,
// silently losing whatever was mid-typed). Deliberately scoped to ONLY the
// genuinely-fresh "+ Add food" case, never editing an existing log/saved meal
// or creating a saved-meal template — restoring a stale draft on top of real
// data being edited would silently clobber it, which is a strictly worse bug
// than the one this is fixing.
// ---------------------------------------------------------------------------
const MANUAL_DRAFT_KEY = "ironlog_manual_draft";
let manualDraftModeActive = false;

function saveManualDraft() {
  if (!manualDraftModeActive) return;
  const draft = { name: el("manual-name").value, ingredients: manualIngredientsEditor.getIngredients() };
  const hasContent = draft.name.trim() || draft.ingredients.some((i) => i.food_name?.trim() || i.weight_g > 0);
  try {
    if (hasContent) sessionStorage.setItem(MANUAL_DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(MANUAL_DRAFT_KEY);
  } catch {
    /* sessionStorage can throw in some locked-down/private-browsing contexts
       — losing the draft-recovery convenience is fine, the sheet still works */
  }
}

function clearManualDraft() {
  try {
    sessionStorage.removeItem(MANUAL_DRAFT_KEY);
  } catch {
    /* see saveManualDraft's comment */
  }
  // A deliberate dismissal (Cancel/backdrop) of manual-sheet also abandons
  // any photo a Smart Tools detour captured but never got applied (see
  // pendingSmartToolPhoto's own comment) — otherwise a stale file reference
  // from an edit the user gave up on could wrongly attach itself to
  // whichever unrelated log/saved meal is edited and saved next.
  pendingSmartToolPhoto = null;
}

// Called from openManualSheet only in the fresh-entry case, after it's
// already seeded the form with its normal blank starting state.
function restoreManualDraftIfAny() {
  let raw;
  try {
    raw = sessionStorage.getItem(MANUAL_DRAFT_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  let draft;
  try {
    draft = JSON.parse(raw);
  } catch {
    clearManualDraft();
    return;
  }
  if (draft.name) el("manual-name").value = draft.name;
  if (draft.ingredients?.length) manualIngredientsEditor.setIngredients(draft.ingredients);
}

const makeTempId = () => `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const pad2 = (n) => String(n).padStart(2, "0");
const localDateStr = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const formatShortDate = (dateStr) =>
  new Date(`${dateStr}T00:00:00`).toLocaleDateString(getLocale(), { month: "short", day: "numeric" });


// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
// Drives the whole live dashboard (ring, macro bars, status banner, visible
// log list) — see renderDashboard() in ui.js. "Today" is whatever local date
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
// passed to renderDashboard() so the ring/remaining reflect a live trim
// without ui.js needing to know the override exists. Only daily_calories
// changes; protein/carbs/fats targets are untouched by a trim.
function effectiveTargets() {
  if (!state.targets) return state.targets;
  return { ...state.targets, daily_calories: effectiveCalorieTarget() };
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

// A lightweight, always-available streak for the AI coach (aiCoach.js) —
// deliberately NOT the freeze-aware one progress.js computes
// (streakFreeze.js::computeStreakWithFreeze), because that one only exists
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
  if (!detected || localStorage.getItem(LAST_SYNCED_TZ_KEY) === detected) return;
  try {
    await api.updateTimezone(detected);
    localStorage.setItem(LAST_SYNCED_TZ_KEY, detected);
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

  // No-ops (a single localStorage read) once already synced, so this never
  // adds perceptible latency to a normal load — only the first load ever, or
  // right after the device's timezone actually changes, does a real PUT.
  // Awaited before the batch below so this load's own GET /day already
  // reflects the right timezone instead of one stale load behind.
  await syncTimezoneIfNeeded();

  // See PENDING_LOG_DELETES_KEY's own comment (above deleteJournalEntry) —
  // finishes off any delete a previous session's undo-window timer never got
  // to fire before the page went away. Awaited before the batch below so the
  // GET /logs it triggers already reflects the finished delete(s), instead
  // of this load's own render() briefly resurrecting them for one frame.
  await flushPendingLogDeletes();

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
  const [targetsR, logsR, waterR, savedMealsR, dayStateR, petStateR] = await Promise.allSettled([
    api.getTargets(),
    api.listLogs(),
    api.getTodayWater(),
    api.listSavedMeals(),
    api.getDayState(),
    api.getPetState(),
    refreshThumbnailCache(),
    purgeStalePhotos(),
    // Weekly Plan Builder's dashboard prompt ("Today is X") — loadWeeklyPlan()
    // catches its own errors (not-yet-migrated project, offline boot) and
    // just leaves the banner hidden, so it doesn't need its own settled-result
    // slot the way targets/logs/water above do.
    loadWeeklyPlan(),
  ]);

  if (targetsR.status === "fulfilled") state.targets = targetsR.value;
  if (logsR.status === "fulfilled") state.logs = logsR.value;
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
  const allCoreCallsFailed = [targetsR, logsR, waterR].every((r) => r.status === "rejected");
  let snapshotAge = null;
  if (allCoreCallsFailed && !state.targets) {
    const snapshot = await getDashboardSnapshot();
    if (snapshot) {
      state.targets = snapshot.targets;
      state.logs = snapshot.logs;
      state.water = snapshot.water;
      state.dayState = snapshot.dayState;
      snapshotAge = formatRelativeSnapshotAge(snapshot.savedAt);
    }
  }

  render();
  renderDayHeader();
  if (state.targets) setGreeting(state.targets.display_name);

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
  // Perf audit Phase 2 — progress.js/analytics.js are now dynamically
  // imported (loadProgressModule, top of file) rather than statically
  // bundled, so this warm-up now ALSO covers fetching+parsing their code,
  // not just their data — still fire-and-forget, still starts at this exact
  // boot moment, so the "almost always long since resolved by the time a
  // human actually navigates there" property above holds just as well as it
  // did when only the data fetch was async. This is deliberately NOT
  // reverted to a static import: a dynamic import here still keeps
  // progress.js/analytics.js's code out of the SAME synchronous parse the
  // dashboard's own critical path is in, even though in practice it starts
  // fetching only moments after that critical path finishes.
  loadProgressModule().then(({ progressMod, analyticsMod }) => {
    progressMod.renderProgress(state.targets, state.logs, state.savedMeals, { silent: true });
    // Seed the Pulse Ollie with the SAME effective mood the 3D one shows
    // (hearts combined with today's real hunger/hydration — see syncPet).
    progressMod.setPulsePet({ ...state.pet, mood: PetHud.getMood() });
    // Same boot-time warm-up as renderProgress above — a passive card
    // fetched fresh every time (see analytics.js's own comment), never
    // gated behind a Progress-tab visit so it's already sitting there
    // rendered by the time a user actually navigates to it.
    analyticsMod.renderAnalyticsInsights();
  });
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
  loadDiscoverModule().then((discoverMod) => discoverMod.onDiscoverTabOpened());

  // AI Coach's <model-viewer> library + assets/ollie_model.glb, warmed once
  // the browser is genuinely idle — fixes the reported "occasional
  // lag/stutter opening AI Coach". Root cause: modelViewerLoader.js's
  // lazyLoadModelViewer() was only ever kicked off from coachChat.js's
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
  // Imports modelViewerLoader.js directly, NOT ollie3d.js — ollie3d.js is
  // statically imported by coachChat.js/petHud.js, so a dynamic import of
  // it here would pull in that whole merged AI-Coach chunk instead of just
  // this loader (confirmed via Rollup's own INEFFECTIVE_DYNAMIC_IMPORT
  // build warning when this was first tried against ollie3d.js directly);
  // modelViewerLoader.js has no other static importers, so it genuinely
  // splits into its own small chunk, and this warm-up stays scoped to
  // exactly the CDN script + GLB it's meant to prefetch.
  const idleWarmup = window.requestIdleCallback || ((fn) => setTimeout(fn, 2000));
  idleWarmup(() => {
    import("./modelViewerLoader.js").then((mod) => mod.lazyLoadModelViewer());
    // The model's BYTES only, into the HTTP cache. It is no longer attached
    // to the element until the coach sheet first opens (see ollie3d.js's
    // init()): decoding it here blocked the main thread for 1.6 s right
    // after boot, for a sheet most sessions never open.
    const modelSrc = document.getElementById("ollie-3d-model")?.dataset.src;
    if (modelSrc) fetch(modelSrc, { priority: "low" }).catch(() => {});
    // Same root-cause fix as the model-viewer warm-up right above, for the
    // OTHER half of what a first tap on #ai-coach-btn used to pay for: unlike
    // progress.js/discover.js (fire-and-forget imported the instant the
    // dashboard's own data resolves, see loadProgressModule()/
    // loadDiscoverModule() above), coachChat.js's chunk (+ its own static
    // imports — aiCoach.js, ollie3d.js, petHud.js) had NO warm-up at all
    // before this: coachChatBootstrap (below) only ever started that
    // import() reactively, on the click itself. On a real device that
    // fetch+parse+eval is real main-thread time landing in the same tick as
    // the tap — and since coachChatBootstrap plays no press-feedback of its
    // own (only the real handler coachChat.js goes on to attach does), the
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
    Promise.all([import("./coachChat.js"), import("./aiCoach.js")]);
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

  // Best-effort cache of the latest good state for the offline fallback
  // above — fire-and-forget, never blocks rendering on IndexedDB latency.
  // Only written when the three core calls actually succeeded (a partial
  // load, e.g. savedMeals failing alone, still isn't worth overwriting a
  // previously-complete snapshot with).
  if (targetsR.status === "fulfilled" && logsR.status === "fulfilled" && waterR.status === "fulfilled") {
    saveDashboardSnapshot({
      targets: state.targets,
      logs: todaysLogs(state.logs),
      water: state.water,
      dayState: state.dayState,
      savedAt: Date.now(),
    });
  }
}

// The Saved view's active pill-tab filter — savedMeals.type defaults to
// "meal" client-side too (matches the backend's SavedMealResponse default)
// so a saved item written before the type column existed still lands
// somewhere sensible instead of vanishing from both tabs.
// Sorted by how often each one has actually been logged in the retention
// window (state.logs, matched by name since logs don't carry a saved-meal
// id — a reasonable proxy, not exact per-id counts) rather than insertion
// order, so real favorites surface above whatever was saved first. Ties
// (most commonly "nothing logged from either yet") keep their original
// relative order — Array.prototype.sort is a stable sort — so a saved-meals
// list with no logging history yet looks completely unchanged from before.
// How often each saved meal has actually been logged in the retention window
// (state.logs, matched by name since logs don't carry a saved-meal id — a
// reasonable proxy, not exact per-id counts). Shared by both orderings below.
function savedMealLogFrequency() {
  const frequency = new Map();
  state.logs.forEach((log) => {
    if (log.source !== "saved_meal") return;
    frequency.set(log.food_name, (frequency.get(log.food_name) || 0) + 1);
  });
  return frequency;
}

// The Saved tab's list, as one mixed, already-ordered array of
// { kind, id, data } — see ui.js's renderPantryList, which is purely
// presentational and takes this verbatim.
//
// An EMPTY filter set means everything, so both data sources can now appear
// together, which the exclusive tabs never allowed. They are grouped rather
// than interleaved (saved meals first, then My Foods) because they are
// genuinely different objects: a saved meal logs when tapped, a custom food
// is a per-100g reference value that opens its editor instead. Interleaving
// two different tap behaviours through one list would be a mis-tap generator;
// grouping keeps each run of cards behaving one way.
//
// Saved meals are ordered by how often they have ACTUALLY been logged
// (savedMealStats' persistent tally), falling back to the 7-day log-window
// frequency this used to sort by alone. The fallback is not vestigial: the
// tally starts empty for everyone on the first load after this ships, so
// without it the list would briefly lose the ordering it already had and look
// shuffled. Ties keep insertion order — Array.prototype.sort is stable.
//
// Each meal also carries the two things Phase 3 adds: `wear` (0-3, rising
// visual presence with the count) and `count` (the plain number, always shown
// alongside the tint so the tier is never conveyed by colour alone).
// The meal-id order the Pantry is currently DISPLAYING, held stable for as
// long as the user stays on the screen. Null means "resolve it fresh on the
// next paint".
//
// The library is ranked by how often you log each meal, which means logging one
// changes its own rank — so re-sorting on the tap yanks the card out from under
// the finger that just used it. Measured on a real 9-meal library: tapping the
// bottom card moved it 460px up the screen, instantly and with no animation,
// and displaced seven other cards on the way. That is the "una vine sus, una
// vine jos" report, and it also strands the +kcal chip, which is attached to a
// card that teleports out from under it mid-flight.
//
// Ranking is therefore resolved when the screen is ENTERED and held until it is
// entered again — the moment the user is already looking at a fresh paint, so
// the new order costs them nothing. Nothing else is frozen: the ×count badge,
// the wear tier and the bands all keep reading live values and update in place
// on the card where they are, which is where the user is looking.
// { ids: string[] — the ranking; bands: Map<id, band> — which time band each
// meal was in when the snapshot was taken; grouped: boolean }.
//
// The bands have to be part of the same snapshot, not read live. They are
// derived from the very tally the tap increments, so a meal crossing
// MIN_LOGS_FOR_BAND (2 logs) earns a band on the spot and jumps out of
// "Anytime" into "Mornings" — a whole band's distance up the list, with the
// ranking freeze doing nothing to stop it. Measured: tapping the last card
// moved it past a band header and pushed the six rows below it down one place.
// On a young library that is not an edge case, it is most taps, because most
// meals sit at one log.
let pantryOrder = null;

// Called from switchView's applyChange. Not from renderPantry itself: that runs
// on every log, and re-ranking there is precisely what this exists to stop.
function refreshPantryOrder() {
  pantryOrder = null;
}

function pantryItems() {
  const active = state.savedFilters;
  const showAll = active.size === 0;
  const frequency = savedMealLogFrequency();

  // Most-logged first, then by how often the name appears in the retention
  // window — the actual ranking, unchanged. It is now consulted only to TAKE a
  // snapshot, never to position cards directly.
  const byUse = (a, b) => {
    const byTally = logCountFor(b.id) - logCountFor(a.id);
    if (byTally) return byTally;
    return (frequency.get(b.name) || 0) - (frequency.get(a.name) || 0);
  };

  // Snapshot covers EVERY saved meal, not just the ones the current chips show,
  // so toggling a filter off and back on cannot reshuffle what was already on
  // screen.
  // `ids.length`, not a plain null check: entering this screen before the saved
  // meals have loaded (a cold start that opens straight onto Saved, or a slow
  // first fetch) would otherwise snapshot an EMPTY list and keep it, because an
  // empty array is still truthy — and the library would stay unranked and
  // unbanded for the rest of the session. An empty snapshot means "nothing to
  // freeze yet".
  if (!pantryOrder?.ids.length) {
    const ids = [...state.savedMeals].sort(byUse).map((m) => m.id);
    pantryOrder = {
      ids,
      bands: new Map(ids.map((id) => [id, bandFor(id)])),
      grouped: shouldGroupIntoBands(ids),
    };
  }
  const rankOf = new Map(pantryOrder.ids.map((id, i) => [id, i]));

  const meals = state.savedMeals
    .filter((m) => showAll || active.has(m.type || "meal"))
    // A meal saved since the snapshot has no place in it yet, and the top is
    // where a just-created item belongs. Array.prototype.sort is stable, so
    // several of them keep their own relative order.
    .sort((a, b) => (rankOf.get(a.id) ?? -1) - (rankOf.get(b.id) ?? -1))
    .map((m) => {
      const count = logCountFor(m.id);
      return { kind: "meal", id: m.id, data: m, count, wear: wearTier(count) };
    });

  const customs =
    showAll || active.has("custom")
      ? state.customFoods.map((f) => ({ kind: "custom", id: f.id, data: f, count: 0, wear: 0 }))
      : [];

  // The monthly rotation note (Phase 5) closes the list rather than opening
  // it. The concept's prose put it at the top of the library; its own mockup
  // drew it at the bottom, and the bottom is right — this is meant to be a
  // quiet thing noticed in passing at the end of your own pantry, not a second
  // band competing with Ready Now for the top of the screen.
  //
  // Only in the unfiltered view: it summarises the pantry as a whole, so
  // showing it under a Products-only list would describe something that is not
  // on screen. Only live meals are counted, so it can never name a meal the
  // user has since deleted (see monthlyRotation).
  const rotation = showAll ? monthlyRotation(state.savedMeals.map((m) => m.id)) : null;
  const topMeal = rotation && state.savedMeals.find((m) => m.id === rotation.topMealId);
  const closing =
    rotation && topMeal ? [{ kind: "rotation", id: `rotation:${rotation.monthKey}`, rotation, topMeal }] : [];

  return [...withBands(meals, pantryOrder), ...customs, ...closing];
}

// Inserts band headers between runs of meals, but ONLY once the library has
// earned it (shouldGroupIntoBands). With little history every meal resolves to
// "anytime", so banding would put a lone header over the same flat list — the
// concept's own rule is that a new user sees one plain list and the bands
// appear when they mean something.
//
// Custom foods are deliberately NOT banded: they are reference values that are
// never logged, so they have no time-of-day pattern to derive one from, and
// they keep their existing position at the end of the list.
// `snapshot` is pantryOrder (see its comment): both WHETHER to group and WHICH
// band each meal is in are read from it rather than recomputed, so neither can
// change under a tap. A meal saved since the snapshot has no entry and falls
// back to its live band, which is "anytime" for anything with under two logs —
// i.e. exactly where a brand-new meal belongs anyway.
function withBands(meals, snapshot) {
  if (!snapshot.grouped) return meals;

  // Chronological, with Anytime last — it is the "no particular time" bucket,
  // not a fourth time of day, so it reads as the remainder rather than as
  // something that happens after the evening.
  const ORDER = ["morning", "midday", "evening", "anytime"];
  const buckets = new Map(ORDER.map((band) => [band, []]));
  meals.forEach((item) => buckets.get(snapshot.bands.get(item.id) ?? bandFor(item.id)).push(item));

  const out = [];
  ORDER.forEach((band) => {
    const group = buckets.get(band);
    if (!group.length) return;
    out.push({ kind: "band", id: `band:${band}`, band, size: group.length });
    out.push(...group);
  });
  return out;
}

// Which "nothing here" message actually applies. Three genuinely different
// situations, and saying the wrong one is worse than saying nothing: telling
// someone with 14 saved meals to "save a meal as a favorite" because they
// filtered to Products and own none reads as the app having lost their data.
function pantryEmptyTextKey() {
  const active = [...state.savedFilters];
  if (active.length === 1 && active[0] === "custom") return "saved.customEmpty";
  if (active.length > 0) return "saved.emptyFiltered";
  return "saved.empty";
}

// Same frequency-sort as pantryItems above, minus the chip filtering —
// Products tab filter — the day-detail "From Saved" picker (see
// openDaySavedPickerSheet below) isn't tied to whichever pill the main Saved
// tab happens to be on, so it offers every saved meal/product in one list.
function allSavedMealsSorted() {
  const frequency = new Map();
  state.logs.forEach((log) => {
    if (log.source !== "saved_meal") return;
    frequency.set(log.food_name, (frequency.get(log.food_name) || 0) + 1);
  });
  return [...state.savedMeals].sort((a, b) => (frequency.get(b.name) || 0) - (frequency.get(a.name) || 0));
}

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
// as the tally above, and for the same reason: renderPantryList reads the
// photo URL synchronously while building each card.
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
  if (dirty("logs", "targets")) renderNutritionSummary(effectiveTargets(), logs, state.dayState?.ended);
  if (dirty("water", "targets")) renderWaterSummary(state.water);
  // Any card left revealed by an in-progress swipe (see initJournalSwipe)
  // can't survive reconcileList rebuilding every card's innerHTML below —
  // its class would just be silently dropped, leaving the tracked reference
  // stale. Closing it explicitly here, on every render regardless of what
  // triggered it, is simpler than trying to preserve a mid-gesture visual
  // state across an unrelated data refresh.
  //
  // Scoped with the journal it describes: if the journal is not being rebuilt,
  // there is no innerHTML write to invalidate the reference, and clearing it
  // anyway would silently cancel a swipe the user is still mid-gesture on.
  if (dirty("logs")) {
    journalRevealedCard = null;
    const journalEntries = journalEntriesFor(logs);
    renderJournal(journalEntries, highlightId, getScanThumbnailUrl);
  }
  // The Pantry renders saved meals and custom foods; the datalist behind the
  // manual-entry name field is built from the same two lists.
  if (dirty("savedMeals")) {
    renderPantry();
    syncFoodNameOptions();
  }
  // Keeps the day-detail sheet (Daily History → tap a past day) in sync with
  // state.logs after any mutation, the same way the dashboard/saved-meals
  // list above already are — no separate refresh path needed for it.
  if (dirty("logs") && dayDetailDate && !el("day-detail-sheet").hidden) {
    const dayLogs = state.logs.filter((l) => l.log_date === dayDetailDate);
    renderDayDetailList(dayLogs, highlightId);
    renderDayDetailTotals(dayLogs);
  }
  // Keeps Progress's own Daily History rollup (and everything derived from
  // it there — the calorie chart, macro consistency, streak, milestones) in
  // sync with every mutation here too, not just today's dashboard/day-detail
  // list above — see progress.js's syncLiveTotals for why this used to only
  // catch up on the next full Progress-tab visit. progressModuleRef is null
  // until loadProgressModule() resolves (perf audit Phase 2) — skipped
  // rather than forced to load just for this; see that variable's own
  // comment for why skipping it is always safe.
  //
  // Reads state.logs only — Progress has no water surface fed from here (its
  // own renderProgress() does a full resync when the tab opens).
  if (dirty("logs") && progressModuleRef) progressModuleRef.syncLiveTotals(state.logs);
  const weekAdherence = computeWeekAdherence();
  tutorialContextBridge.push({
    hasExistingData: state.logs.length > 0 || state.savedMeals.length > 0,
    waterLoggedToday: state.water.total_ml > 0,
  });
  const topFood = computeTopFoodToday(logs);
  const todayTotals = computeDailyTotals(logs);
  // "How am I doing against TODAY's goal" — respects a live "Trim tomorrow"
  // override (see effectiveCalorieTarget). The streak/adherence reads below
  // deliberately keep using the raw daily_calories.
  const effCalTarget = effectiveCalorieTarget();
  // Ollie's hunger/hydration meters and his mood (js/petHud.js) — see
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
    // (workout sessions live in progress.js's own state, not here). Good
    // enough to let Discover's pick lean toward a post-workout refuel.
    trainedToday: logs.some((l) => l.workout_tag && l.workout_tag !== "regular"),
    loggedToday: logs.length > 0,
  });
  // Pushed on every render (not just on a Progress-tab visit) — see
  // suggestions.js's own module docstring for why sourcing this from
  // already-live state.logs, right here where every other reactive surface
  // (AI Coach, Discover, Meal Suggester) already gets fed, replaced the old
  // network-fetch-driven path that made the Suggestions card go stale.
  //
  // Gated (perf audit Sprint 4, RND-1) because this one is not a plain context
  // push like the bridges around it — setSuggestionsContext re-ranks and
  // re-renders the Suggestions card synchronously. Its inputs are remaining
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
  syncProfileUi(state.targets);
  // Pushed on every render so scan.js/mealSuggester.js's own internal
  // day-lock guards (see their own comments) can never see a stale value —
  // same "fed by app.js, no direct state access" pattern as every other
  // setXContext call above.
  setScanDayLockContext(state.dayState);
  mealSuggesterDayLockBridge.push(state.dayState?.ended);
  syncEndDayButton();
}

// Keeps the header's End day / Reopen day button in sync with
// state.dayState?.ended on every render — a plain `hidden` toggle on two
// permanent DOM buttons in the same flex slot, not a re-render of any kind,
// so it can never lag behind or diverge from whatever the rest of render()
// just drew (see the "Absolute Isolation" requirement this was built
// against: toggling the day's lock must never leave the button and the
// status banner disagreeing). Safe to call on every render regardless of
// what triggered it — the `hidden` check below is what makes it a no-op
// (and skips the pop-in replay) on the vast majority of calls where the day
// state hasn't actually changed.
function syncEndDayButton() {
  const ended = !!state.dayState?.ended;
  // Nothing can be logged to an ended day, so its empty journal offers no way
  // to try (blockIfDayLocked would only answer with an error toast).
  el("journal-empty-actions").hidden = ended;
  const showEl = el(ended ? "reopen-day-btn" : "end-day-btn");
  const hideEl = el(ended ? "end-day-btn" : "reopen-day-btn");
  hideEl.hidden = true;
  hideEl.classList.remove("pop-in");
  if (showEl.hidden) {
    showEl.hidden = false;
    // Force a reflow so re-adding the class restarts the animation even if
    // it was already applied and removed earlier in the same session.
    showEl.classList.remove("pop-in");
    void showEl.offsetWidth;
    showEl.classList.add("pop-in");
  }
}

// "Thursday, Jul 23" in the header, next to the greeting. No day-number
// prefix anymore — there's no longer a logical "Day N" separate from the
// calendar date (see backend/services/daytime_service.py).
function renderDayHeader() {
  el("greeting-date").textContent = new Date().toLocaleDateString(getLocale(), {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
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
  renderDayHeader();
}

setInterval(checkForDayRollover, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForDayRollover();
});
// Ollie's live state — the hunger/hydration meters AND the mood that both
// the 3D model and the Progress tab's 2D Ollie read.
//
// Pulled out of render() and given a name because render() is NOT the only
// thing that changes what it computes. deleteJournalEntry's removeNow()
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
  // needMoodFor in petHud.js).
  PetHud.render({
    caloriesPct: effCalTarget ? Math.min(100, (todayTotals.calories / effCalTarget) * 100) : null,
    waterPct: state.water.target_ml ? Math.min(100, (state.water.total_ml / state.water.target_ml) * 100) : null,
  });
  // The Progress tab's Ollie is fed PetHud's EFFECTIVE mood, not state.pet's
  // raw hearts-only string. Those two disagree the moment hunger/hydration
  // pull the face down (see petHud.js's _syncMood), and two instances of the
  // same character wearing two different expressions on two tabs is worse
  // than either being wrong on its own.
  progressModuleRef?.setPulsePet?.({ ...state.pet, mood: PetHud.getMood() });
}

// ---------------------------------------------------------------------------
// Optimistic log helpers — every food-logging path (manual, AI scan, saved
// meal quick-log, edits) shares this so the dashboard updates the instant the
// user acts, with the network call reconciling quietly in the background
// instead of gating the UI. On failure it rolls back and says so.
// ---------------------------------------------------------------------------
// _domKey: a stable identity that survives reconcileLog's id swap below —
// this is the actual fix for Today's Journal collapsing/glitching when a
// meal is added. Every optimistic log starts life as `{ id: tempId, ... }`,
// then reconcileLog replaces it with the server's real object (a different
// `id`) once the API call resolves. renderJournal's reconcileList (ui.js)
// matches existing <li> elements against the array purely by id — without a
// stable key surviving that swap, the id change makes it treat the
// reconciled log as a brand-new item: it throws away the just-inserted,
// already-settled <li> and creates a fresh one, replaying its entrance
// animation and doing a full DOM node replacement for every single log,
// often within milliseconds of the original insert. `_domKey` is set once,
// at optimistic-insert time, and carried forward unchanged through
// reconciliation, so ui.js can key off it instead of the id — the SAME <li>
// persists across the whole optimistic → real lifecycle, so there's nothing
// left to restart or mismeasure.
function insertOptimisticLog(optimisticLog) {
  state.logs = [{ ...optimisticLog, _domKey: optimisticLog.id }, ...state.logs];
  render(optimisticLog.id);
  // Ollie's hunger meter is today's calories (see render()), so a meal
  // backdated into a past day must not play "fed" for a meter that did not
  // move. rollbackNewLog's quiet pulseUndo is a no-op for an unremembered meal.
  if (optimisticLog.log_date === (state.dayState?.date || localDateStr())) PetHud.pulseFeed(optimisticLog);
}

function reconcileLog(tempId, realLog) {
  state.logs = state.logs.map((l) => (l.id === tempId ? { ...realLog, _domKey: tempId } : l));
  render(realLog.id);
}

function rollbackNewLog(tempId, message) {
  const rolledBack = state.logs.find((l) => l.id === tempId);
  state.logs = state.logs.filter((l) => l.id !== tempId);
  render(); // re-runs syncPet, so the meters/mood give the calories back too
  // `quiet`: Ollie forgets the log he just celebrated (so a later poke can't
  // recall a meal that never saved) without speaking over the error toast
  // the user is about to read. A failed write is not a moment for a chirpy
  // owl line.
  PetHud.pulseUndo({ kind: "feed", food: rolledBack?.food_name }, { quiet: true });
  showToast(message, "error");
}

function replaceLog(id, updatedLog, highlightId) {
  state.logs = state.logs.map((l) => (l.id === id ? updatedLog : l));
  render(highlightId ?? id);
}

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
  const dayAlreadyOpen = dayDetailDate === date && !el("day-detail-sheet").hidden;
  showToast(
    t("dayDetail.loggedToDate", { date: formatShortDate(date) }),
    "success",
    dayAlreadyOpen ? null : { label: t("logDay.viewDay"), onClick: () => openDayDetailSheet({ date }) }
  );
}

// "Damage Control" trigger check — shared by every fresh-log path below
// (manual/scan/describe/barcode via submitNewLog, saved-meal quick-log via
// logSavedMealOptimistic, and a logged Meal Suggester idea, which itself
// goes through submitNewLog). The trigger decision fires off `state.logs` as
// it stands the instant AFTER the optimistic insert (same "trust the
// optimistic update" philosophy every other post-log side effect follows).
// `whenPersisted` is the create-log network promise: the card shows
// immediately, but damageControl.js waits on it before fetching the plan, so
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

async function submitNewLog(payload, { favoriteName, favoriteType, onFavoriteSaved } = {}) {
  if (blockIfDayLocked(payload.log_date)) return undefined;
  const tempId = makeTempId();
  // The backend defaults log_date to today when omitted, but the optimistic
  // local copy needs it set explicitly right now — todaysLogs()/the
  // day-detail sheet both filter on log_date, not logged_at, so without this
  // a freshly-added entry wouldn't show up until the real response reconciles.
  const fullPayload = { ...payload, log_date: payload.log_date || state.dayState?.date || localDateStr() };
  insertOptimisticLog({ id: tempId, ...fullPayload, image_url: null, logged_at: new Date().toISOString() });
  vibrate(12);

  const createPromise = api
    .createLog(fullPayload)
    .then((saved) => {
      reconcileLog(tempId, saved);
      return saved;
    })
    .catch((err) => {
      if (isConnectivityError(err)) {
        enqueueWrite({ type: "createLog", payload: fullPayload, tempId });
        setLogPending(tempId, true);
        showToast(t("toast.queuedOffline"), "default");
        updateQueueIndicator();
        return;
      }
      rollbackNewLog(tempId, err.status === 409 ? t("day.loggingLockedToast") : err.message || t("toast.couldNotSaveEntryRemoved"));
    });

  // After createPromise exists: the card can show now, but the plan fetch
  // waits on the real write so the backend sees this meal (see checkDamageControl).
  checkDamageControl(fullPayload, createPromise);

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
          ingredients: payload.ingredients || undefined,
          type: favoriteType || "meal",
        })
        .then(async (saved) => {
          // Handed to the caller BEFORE the list reload, so a caller that
          // wants to decorate the new favourite (scan.js, attaching the photo
          // it just captured) can do so and have the reload paint the result.
          await onFavoriteSaved?.(saved?.id ? saved : null);
          return reloadSavedMeals();
        })
        .catch((err) => {
          // Load-bearing: scan.js waits on this callback to know whether a
          // favourite exists to attach its photo to, and it waits for the
          // thumbnail write in the same Promise.all. Skipping the callback on
          // failure would leave that gather pending forever and silently lose
          // the scan's thumbnail AND hero photo — a much worse failure than
          // the one being reported. Exactly one call, on every path.
          onFavoriteSaved?.(null);
          showToast(err.message || t("toast.loggedButFavoriteFailed"), "error");
        })
    : Promise.resolve();

  // `createPromise` resolves to the real saved log (or `undefined` on
  // failure/offline-queue — its own .catch above never re-throws, it handles
  // rollback/queueing itself) — returned here purely so callers that care
  // (scan.js's recent-scans thumbnail linking) can get at the real backend
  // id once it's known; every existing caller that ignores this return value
  // is completely unaffected.
  const [createdLog] = await Promise.all([createPromise, favoritePromise]);
  return createdLog;
}

async function logSavedMealOptimistic(meal) {
  if (blockIfDayLocked()) return undefined;
  const tempId = makeTempId();
  const optimisticLog = {
    id: tempId,
    food_name: meal.name,
    weight_g: meal.weight_g,
    calories: meal.calories,
    protein: meal.protein,
    carbs: meal.carbs,
    fats: meal.fats,
    fiber: meal.fiber,
    source: "saved_meal",
    // Mirrors what POST /meals/{id}/log writes server-side, so an entry
    // deleted before that response lands is still attributable — reconcileLog
    // replaces this object with the real row moments later either way.
    saved_meal_id: meal.id,
    log_date: state.dayState?.date || localDateStr(),
    image_url: null,
    logged_at: new Date().toISOString(),
  };
  insertOptimisticLog(optimisticLog);
  vibrate(12);
  const savePromise = api
    .logSavedMeal(meal.id)
    .then((saved) => {
      reconcileLog(tempId, saved);
      return saved;
    })
    .catch((err) => {
      rollbackNewLog(tempId, err.status === 409 ? t("day.loggingLockedToast") : err.message || t("toast.couldNotLogMealRemoved"));
    });
  checkDamageControl(optimisticLog, savePromise);
  // Resolves to the real saved log — or to undefined when the write failed and
  // rolled itself back. Returned for the same reason submitNewLog returns its
  // own created log: logSavedItemWithUndo needs the real backend id to be able
  // to delete the row again if the user taps Undo. Callers that ignore it are
  // unaffected.
  return await savePromise;
}

// Smart Meal Suggester's "Log this Meal" action (mealSuggester.js's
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
// Offline write queue — a genuine connectivity failure (err.status ===
// undefined: see api.js's request(), where a network-level throw or a
// client-side timeout never sets .status, only a real HTTP error response
// from the backend does) queues the mutation in IndexedDB instead of rolling
// the optimistic update back, so a log/water entry made offline still shows
// up immediately and is retried automatically once connectivity returns.
// Deliberately scoped to just createLog/addWater — the two mutations someone
// actually reaches for while genuinely offline (mid-workout, gym basement,
// etc.). Editing/deleting/scanning still require a live connection outright
// (a scan needs the Gemini call itself; queuing edits/deletes would need
// their own conflict-resolution against whatever changed server-side in the
// meantime, which isn't worth the complexity for how rarely that's hit
// offline).
// ---------------------------------------------------------------------------
function setLogPending(tempId, pending) {
  state.logs = state.logs.map((l) => (l.id === tempId ? { ...l, _pending: pending } : l));
  render();
}

function setWaterEntryPending(tempId, pending) {
  state.water = {
    ...state.water,
    entries: state.water.entries.map((e) => (e.id === tempId ? { ...e, _pending: pending } : e)),
  };
  render(undefined, ["water"]);
}

async function updateQueueIndicator() {
  const count = await countQueuedWrites();
  const banner = el("offline-banner");
  const countEl = el("offline-queue-count");
  if (!banner || !countEl) return;
  if (count > 0) {
    countEl.textContent = t("offline.queuedCount", { count });
    countEl.hidden = false;
    // A non-empty queue stays worth surfacing even if navigator.onLine
    // briefly flips back true before a drain has actually succeeded (e.g. a
    // captive-portal reconnect that isn't really online yet) — keep the
    // banner up until the queue is actually empty, not just until the
    // browser thinks it's online.
    banner.hidden = false;
  } else {
    countEl.hidden = true;
    banner.hidden = navigator.onLine;
  }
}

let drainInProgress = false;

async function drainWriteQueue() {
  if (drainInProgress) return;
  drainInProgress = true;
  try {
    const items = await listQueuedWrites();
    let syncedCount = 0;
    for (const item of items) {
      try {
        if (item.type === "createLog") {
          const saved = await api.createLog(item.payload);
          await removeQueuedWrite(item.id);
          reconcileLog(item.tempId, saved);
          syncedCount += 1;
        } else if (item.type === "addWater") {
          const saved = await api.addWater(item.payload.amount);
          await removeQueuedWrite(item.id);
          state.water = { ...state.water, entries: state.water.entries.map((e) => (e.id === item.tempId ? saved : e)) };
          render(undefined, ["water"]); // this branch only ever replays a queued water add
          syncedCount += 1;
        } else if (item.type === "createWorkoutSession") {
          const saved = await api.createWorkoutSession(item.payload);
          await removeQueuedWrite(item.id);
          // Every set queued behind this session is still pointing at the
          // client-side temp id. Rewrite them IN THE QUEUE, not in a local
          // Map: the connection can drop again between two entries and the tab
          // can be closed mid-drain, and a durable rewrite is what lets the
          // next drain pick up correctly instead of replaying sets against an
          // id the backend has never heard of. See db.js's updateQueuedWrite.
          for (const later of items) {
            if (later.type === "addWorkoutSet" && later.sessionTempId === item.tempId) {
              later.sessionId = saved.id;
              later.sessionTempId = null;
              await updateQueuedWrite(later.id, { sessionId: saved.id, sessionTempId: null });
            }
          }
          applySyncedWorkoutSession(saved, item.tempId);
          syncedCount += 1;
        } else if (item.type === "addWorkoutSet") {
          // addWorkoutSet returns the whole recomputed session (that is the
          // point of the endpoint — see backend/routers/workouts.py), so one
          // call reconciles the set, the numbering and the calorie figure.
          const saved = await api.addWorkoutSet(item.sessionId, item.payload);
          await removeQueuedWrite(item.id);
          applySyncedWorkoutSession(saved);
          syncedCount += 1;
        } else {
          await removeQueuedWrite(item.id); // unrecognized shape — drop rather than loop on it forever
        }
      } catch (err) {
        if (isConnectivityError(err)) break; // still offline — stop here, the rest retry next time
        // A genuine business-logic rejection on replay (e.g. the day ended in
        // the meantime) — this entry can never succeed as-is, so drop it and
        // roll back the optimistic row instead of retrying it forever.
        await removeQueuedWrite(item.id);
        if (item.type === "createLog") {
          rollbackNewLog(item.tempId, t("toast.couldNotSyncQueuedRemoved"));
        } else if (item.type === "addWater") {
          state.water = { ...state.water, entries: state.water.entries.filter((e) => e.id !== item.tempId) };
          render(undefined, ["water"]); // dropping an unreplayable water add — water-only
          showToast(t("toast.couldNotSyncQueuedRemoved"), "error");
        } else if (item.type === "createWorkoutSession") {
          dropUnsyncableWorkoutSession(item.tempId);
          showToast(t("toast.couldNotSyncQueuedRemoved"), "error");
        } else if (item.type === "addWorkoutSet") {
          // The set's own session is still fine — only this set is
          // unreplayable, and the next successful write against that session
          // returns the server's authoritative set list anyway, so there is
          // nothing local to unpick beyond telling the user.
          showToast(t("toast.couldNotSyncQueuedRemoved"), "error");
        }
      }
    }
    if (syncedCount > 0) showToast(t("toast.syncedOfflineChanges", { count: syncedCount }), "success");
  } finally {
    drainInProgress = false;
    updateQueueIndicator();
  }
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
// View Transitions API, shared by every DOM swap in this app that wants a
// cross-fade instead of a hard cut (tab switching below, and the Smart
// Tools row's sheet-to-sheet handoff — see openSmartTool further down).
// Feature-detected (Safari/Firefox don't support this yet) and skipped
// outright under prefers-reduced-motion, in which case `applyChange` just
// runs plainly — it's never a requirement for the swap itself to work, only
// for how it looks.
function runWithViewTransition(applyChange) {
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    applyChange();
    return null;
  }
  // A transition can be superseded by a newer one (e.g. a fast double-tap
  // before the first finishes), or skipped if the document becomes hidden
  // mid-transition — both expected, harmless per spec: the UI still ends up
  // in the right state either way. A ViewTransition has THREE independently-
  // rejectable promises (ready/updateCallbackDone/finished), not just one —
  // leaving any of them uncaught surfaces its own spurious
  // "InvalidStateError" exception in the console, so all three need a no-op
  // catch, not just .finished.
  const transition = document.startViewTransition(applyChange);
  transition.ready.catch(() => {});
  transition.updateCallbackDone.catch(() => {});
  transition.finished.catch(() => {});
  return transition;
}

// Measures a [hidden] view's real, final rendered height without ever
// letting the user see it — briefly unhidden-but-invisible (visibility, not
// display, so it stays in normal flow and gets its correct in-context width;
// see switchView's height-freeze below for why the width matters, e.g. for
// progress.js's chart sizing) and restored within the same synchronous tick,
// so no paint frame ever lands in between.
function measureNaturalHeight(view) {
  const wasHidden = view.hidden;
  if (wasHidden) {
    view.style.visibility = "hidden";
    view.hidden = false;
  }
  const height = view.getBoundingClientRect().height;
  if (wasHidden) {
    view.hidden = true;
    view.style.visibility = "";
  }
  return height;
}

// Tab switching (Dashboard/Progress/Saved/Discover) — a cross-fade + slight
// vertical drift between the old and new view (see the ::view-transition-*(root)
// rules in style.css for the actual animation).
// `skipTransition` (used by initTabSwipe's drag gesture below): the caller
// has already run its own live drag-driven slide and its own lazy-load
// trigger for the incoming tab, and just needs the real state applied
// (hidden toggling, active class, nav indicator/shape) instantly once that
// finishes — running the View Transition cross-fade too on top of an
// already-completed custom animation would double-animate the same swap.
// Entrance flourishes are a first-impression, not a per-visit event — see the
// `.view-entrance` block in style.css for the full story, including why the
// two earlier attempts at this (a drag-time `animation: none !important`
// freeze, then a `.has-entered` suppression) were both fighting the cascade
// after the declaration had already been made, and why this one is opt-in
// instead.
//
// The class is added to a view the FIRST time it is revealed in a session and
// removed again once the flourish is over, so every later reveal has no
// `animation-name` to resolve at all — nothing restarts, nothing needs
// suppressing, and no style invalidation is spent enforcing it.
//
// The removal is what makes it one-shot: the class is what selects the
// animations, so leaving it on would let the exact same replay-on-reveal
// happen again the next time this view goes display:none -> displayed.
//
// A plain timer rather than animationend: several different animations run
// under this class, they finish at different times (the group stagger's last
// tier starts at 0.2s), and animationend does not fire at all in a
// backgrounded tab — a view left mid-flourish when the user switched apps
// must not come back permanently stuck in its entrance state. Nothing depends
// on the removal landing on an exact frame; it only has to land after.
//
// Keyed by element id in a Set, NOT by reading the class back off the element:
// the class is transient by design, so its absence cannot distinguish "never
// entered" from "entered and already settled".
const VIEW_ENTRANCE_MS = 1000; // longest run (0.5s) + the deepest stagger (0.2s) + headroom
const viewsAlreadyEntered = new Set();
function playViewEntrance(viewEl) {
  if (!viewEl || viewsAlreadyEntered.has(viewEl.id)) return;
  viewsAlreadyEntered.add(viewEl.id);
  viewEl.classList.add("view-entrance");
  setTimeout(() => viewEl.classList.remove("view-entrance"), VIEW_ENTRANCE_MS);
}

async function switchView(view, { skipTransition = false } = {}) {
  const outgoing = document.querySelector(".view:not([hidden])");
  const incoming = el(`view-${view}`);
  const isRealSwitch = incoming && incoming !== outgoing;

  // Lazy-loaded, not fetched on every app load — most sessions never open
  // these tabs, so there's no point spending a request on them up front.
  // Populated BEFORE the swap below (not after, like this used to be) so
  // the view-transition's "new" snapshot — and the height measurement right
  // after it — both see the tab's real, final content rather than an empty
  // shell that pops in a beat later once the network call resolves (see
  // renderProgress's cache-first fast path for why repeat visits render
  // synchronously here with no visible wait at all). Perf audit Phase 2 —
  // this function is now `async` specifically for these two awaits: on a
  // cold first visit (module not already warmed by loadAll()'s own
  // boot-time background load, see that call site's comment) this is the
  // one path where opening a tab can incur a real, visible dynamic-import
  // wait before the transition starts — same tradeoff every code-split app
  // makes, and by design: the whole point of deferring these modules is
  // that most sessions never pay this cost at all, and the ones that do
  // pay it once, not on every cold boot regardless of whether the tab is
  // ever opened. In the overwhelmingly common case (module already warmed
  // by loadAll(), or already opened once this session) both awaits resolve
  // on an already-settled promise — a microtask, not a network round trip.
  if (!skipTransition) {
    // A plain tap — nothing pre-triggered this yet, so both fire here.
    if (view === "progress") {
      const { progressMod, analyticsMod } = await loadProgressModule();
      progressMod.renderProgress(state.targets, state.logs, state.savedMeals);
      // Not awaited — analyticsMod.renderAnalyticsInsights() makes a real,
      // uncached GET on every call (see its own comment: "a passive
      // dashboard card, not a blocking action"). Awaiting it here used to
      // make every single tap of the Progress tab wait on that live network
      // round trip before the view even swapped — the reported 2-3s freeze
      // that only ever showed up on this one tab, never Discover, whose
      // equivalent onDiscoverTabOpened() call below was never awaited in
      // the first place. Firing it and letting it paint in whenever it
      // resolves (same as the boot-time warm-up above already does) matches
      // Discover's own pattern and this card's own documented intent.
      analyticsMod.renderAnalyticsInsights();
    }
    if (view === "discover") {
      const discoverMod = await loadDiscoverModule();
      discoverMod.onDiscoverTabOpened();
    }
  }
  // Train needs no lazy import — js/workouts/ is statically imported already
  // (routines.js's dashboard banner needs it on every boot, see the note at
  // the top of this file), so this is a synchronous re-render of data that is
  // already in memory. Outside the !skipTransition block so a swipe-driven
  // switch refreshes it too, matching how `saved` is handled below.
  if (view === "train") onTrainTabOpened();
  // My Foods is part of the Saved tab's default (unfiltered) list now rather
  // than sitting behind its own tab, so it has to be loaded by the time that
  // view is looked at. Self-guarding and fire-and-forget: it is one small GET
  // that happens at most once per session, and the saved meals beside it
  // render immediately either way. Outside the !skipTransition block above so
  // a swipe-driven switch triggers it too.
  if (view === "saved") {
    loadCustomFoods();
    sweepOrphanedSavedMealPhotos();
  }
  // A gesture-driven commit (initTabSwipe) needs nothing further here:
  // both Progress's and Discover's lazy-loads are triggered the instant the
  // drag arms toward them (see armDrag below), not on commit — repeating
  // either call here would just be a redundant round-trip. Both modules
  // guard their own DOM-mutating renders against landing mid-drag
  // (runOrDeferDuringSwipe, ui.js), so starting the fetch this early is safe
  // even though the visual commit/settle hasn't happened yet.

  const applyChange = () => {
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    // Before the un-hide, not after: these animations carry a `backwards`
    // fill, so arming them on an element that is already displayed would show
    // one frame of the settled state before the fill snapped it back to 0%.
    playViewEntrance(el(`view-${view}`));
    el(`view-${view}`).hidden = false;
    updateNavChrome();
    // Has to be AFTER the un-hide above, not in the `view === "saved"` block
    // higher up: renderPantry() checks visibility, and up there this view is
    // still hidden, so the call would drop straight back into the dirty
    // branch and paint nothing. This is the one place both the transitioned
    // and the skipTransition paths pass through.
    // Entering the screen is the one moment the library is allowed to re-rank
    // itself — see pantryOrder. The user is watching a fresh paint arrive, so a
    // new order costs them nothing here, whereas mid-session it would move the
    // card they are reaching for.
    if (view === "saved") {
      refreshPantryOrder();
      renderPantry();
    }
  };

  // Already on this tab (e.g. switchView("dashboard") from sign-in/sign-out,
  // which may already be showing it), or a gesture-driven commit that
  // already animated its own swap — either way, still apply (idempotent,
  // and updateNavIndicator may genuinely need to (re)run now that #app just
  // became visible), but skip the transition machinery entirely: there's no
  // transition-worthy visual swap left to do here.
  if (!isRealSwitch || skipTransition) {
    applyChange();
    return;
  }

  // Dashboard/Progress/Saved/Discover can differ hugely in total page height
  // (Progress alone easily runs 3-4x a fresh Dashboard). The View
  // Transitions API captures :root, so when the outgoing and incoming pages
  // are different heights the browser's own default cross-fade animates a
  // resize between the two captured sizes on top of our opacity/translateY
  // fade — a visible stretch/squish, and/or a scrollbar popping in/out
  // mid-transition as the page's own scrollability changes underneath it —
  // both of which are exactly the "jiggle" tab switching used to show.
  // Pinning body's min-height to whichever of the two views is taller, for
  // the duration of the transition only, makes the old and new capture
  // geometry (and scrollability) identical, so there's nothing left for the
  // browser to interpolate or for a scrollbar to react to.
  const incomingHeight = measureNaturalHeight(incoming);
  const outgoingHeight = outgoing ? outgoing.getBoundingClientRect().height : 0;
  const previousMinHeight = document.body.style.minHeight;
  document.body.style.minHeight = `${Math.max(incomingHeight, outgoingHeight)}px`;
  const releaseHeightPin = () => {
    document.body.style.minHeight = previousMinHeight;
  };

  const transition = runWithViewTransition(applyChange);
  if (transition) transition.finished.then(releaseHeightPin, releaseHeightPin);
  else releaseHeightPin();
}

// Shared by updateNavIndicator() (plain taps) AND initTabSwipe() (the
// drag gesture below), which used to each hardcode their own copy of this
// math. .nav-btn fills its whole grid column (see that rule's own comment
// in style.css — a real-device hitbox fix, wider than the 44px indicator
// disc itself), so a button's left edge no longer lines up with the icon's
// own visual center the way it did back when the button box and the
// indicator were both a plain 44px. Centering the indicator within the
// button's own (now wider) rect, not just left-aligning the two, is what
// keeps it sitting under the icon instead of drifting toward that column's
// left edge. Bug this fixes: initTabSwipe() still had its OWN uncentered
// copy of this formula (left-edge-only) after the hitbox fix widened
// .nav-btn — invisible on a fast flick (settles too quickly to notice),
// but a slow, uncommitted swipe visibly dragged the pill off-center and
// then snapped back to that same off-center resting spot, reading as
// "stuck in an ugly position" once released.
function navIndicatorOffsetFor(btnRect, navRect, indicatorWidth) {
  return btnRect.left - navRect.left + (btnRect.width - indicatorWidth) / 2;
}

// Slides the pill highlight in the bottom nav under whichever tab is active,
// instead of just swapping a color — a small touch that makes navigation feel
// like one continuous motion rather than a hard cut. Only `transform` ever
// needs to move, .style.width is gone.
function updateNavIndicator() {
  if (el("app").hidden) return; // getBoundingClientRect is meaningless while hidden
  const nav = document.querySelector(".bottom-nav");
  const active = document.querySelector(".nav-btn.active");
  const indicator = el("nav-indicator");
  if (!nav || !active || !indicator) return;
  const navRect = nav.getBoundingClientRect();
  const btnRect = active.getBoundingClientRect();
  const offset = navIndicatorOffsetFor(btnRect, navRect, indicator.offsetWidth);
  indicator.style.transform = `translateX(${offset}px)`;
}

// The bottom nav's "cutout" notch that the FAB sits in — a real outline
// (clip-path: path(), applied to .bottom-nav::before, see that rule's own
// long comment in style.css for why it's on the pseudo-element and not the
// bar itself), not an SVG stretched to fit via preserveAspectRatio (which
// would ellipse the curve at narrow viewport widths) and not a bare circle
// tangent to the bar's top edge (a flat line meeting a circle head-on is a
// sharp, not smooth, corner — first-derivative-discontinuous at the seam).
// Two mirrored cubic beziers instead: each one starts and ends with a
// horizontal tangent (matching the flat bar edge on the outside, and its
// mirror twin at the bottom-center), so the whole outline — flat, into the
// notch, along the bottom, back out, flat again — is one continuous,
// nowhere-kinked curve. Path coordinates are plain CSS pixels in the
// element's own border box (that's what distinguishes clip-path: path()
// from an SVG viewBox), computed from the bar's and FAB's REAL measured
// size — so the notch always frames the actual rendered FAB exactly,
// including at --fab-diameter's own responsive clamp() sizes.
function updateNavShape() {
  if (el("app").hidden) return;
  const nav = document.querySelector(".bottom-nav");
  const fab = el("fab-add");
  if (!nav || !fab) return;
  const w = nav.getBoundingClientRect().width;
  const h = nav.getBoundingClientRect().height;
  if (!w || !h) return;
  const fabRadius = fab.getBoundingClientRect().width / 2 || 30;

  const capRadius = h / 2; // the bar's own left/right end-cap rounding (was border-radius: 999px)
  const cx = w / 2; // the notch is always dead-center, matching the FAB's own grid column
  const notchHalfWidth = fabRadius + 14; // clearance between the FAB's edge and the notch's opening
  const depth = Math.min(h * 0.42, 26); // how far the notch dips into the bar
  const shoulder = notchHalfWidth * 0.42; // bezier control-point offset — the "how gradual" knob for the curve's shoulders

  // Rounded to 2 decimal places, not left as raw floats — getBoundingClientRect
  // and the arithmetic above routinely produce long floating-point tails
  // (e.g. 16.379999999999995), and every coordinate here also gets a hairline
  // border painted along it (.bottom-nav::before). Keeping the path's own
  // numbers clean avoids ever asking the rasterizer to anti-alias a
  // razor-thin stroke against a sub-pixel-offset fill edge, which is what
  // reads as a stray colored seam right at the curve.
  const r = (n) => Math.round(n * 100) / 100;
  const d = [
    `M ${r(capRadius)} 0`,
    `L ${r(cx - notchHalfWidth)} 0`,
    `C ${r(cx - notchHalfWidth + shoulder)} 0, ${r(cx - shoulder)} ${r(depth)}, ${r(cx)} ${r(depth)}`,
    `C ${r(cx + shoulder)} ${r(depth)}, ${r(cx + notchHalfWidth - shoulder)} 0, ${r(cx + notchHalfWidth)} 0`,
    `L ${r(w - capRadius)} 0`,
    `A ${r(capRadius)} ${r(capRadius)} 0 0 1 ${r(w)} ${r(capRadius)}`,
    `L ${r(w)} ${r(h - capRadius)}`,
    `A ${r(capRadius)} ${r(capRadius)} 0 0 1 ${r(w - capRadius)} ${r(h)}`,
    `L ${r(capRadius)} ${r(h)}`,
    `A ${r(capRadius)} ${r(capRadius)} 0 0 1 0 ${r(h - capRadius)}`,
    `L 0 ${r(capRadius)}`,
    `A ${r(capRadius)} ${r(capRadius)} 0 0 1 ${r(capRadius)} 0`,
    "Z",
  ].join(" ");

  nav.style.setProperty("--nav-shape", `path("${d}")`);

  // Same path data, fed to the real stroked <path> in .nav-edge (see its own
  // comment in index.html) instead of wrapped for clip-path — an SVG path's
  // `d` attribute takes the raw command string, no `path("...")` wrapper.
  // The viewBox has to be kept in lockstep with the bar's own live-measured
  // w/h too, since the coordinates above are raw CSS pixels in that space,
  // not a normalized 0-1 unit box.
  const edgeSvg = nav.querySelector(".nav-edge");
  const edgePath = el("nav-edge-path");
  if (edgeSvg && edgePath) {
    edgeSvg.setAttribute("viewBox", `0 0 ${r(w)} ${r(h)}`);
    edgePath.setAttribute("d", d);
  }
}

function updateNavChrome() {
  updateNavIndicator();
  updateNavShape();
}

window.addEventListener("resize", updateNavChrome);

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

// Immediate press feedback for the bottom nav (icons) and the FAB,
// deliberately decoupled from the `click` handlers above/below — `click`
// (and, for the icons, everything switchView does after it: lazy-loading,
// the View Transition cross-fade, updateNavChrome) can take a real,
// variable amount of time, but the PRESS itself should never wait on any
// of that. pointerdown fires the instant a finger contacts the screen, so
// toggling a plain CSS class here is what makes the icon/FAB visibly react
// at that exact millisecond regardless of how long routing afterward
// takes — see .nav-btn-pressed/.fab-pressed's own comments in style.css
// for why this also has to exist as JS at all (iOS Safari's :active
// pseudo-class is unreliable on a quick tap unless a touch/pointer
// listener is already attached, which is exactly what this is).
function initPressFeedback(target, pressedClass) {
  const press = () => target.classList.add(pressedClass);
  const release = () => target.classList.remove(pressedClass);
  target.addEventListener("pointerdown", press);
  target.addEventListener("pointerup", release);
  target.addEventListener("pointercancel", release);
  // A finger/cursor that drags off the element before releasing (e.g. the
  // start of an accidental tab-swipe or scroll) shouldn't leave it stuck
  // looking pressed — pointerup alone wouldn't fire in that case.
  target.addEventListener("pointerleave", release);
}
document.querySelectorAll(".nav-btn").forEach((btn) => initPressFeedback(btn, "nav-btn-pressed"));
initPressFeedback(el("fab-add"), "fab-pressed");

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
    if (e.target === overlay) closeSheet(overlay.id);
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
// FAB + add-food sheet
// ---------------------------------------------------------------------------
// Held long enough for the FAB's own flourish (style.css's fab-flash/
// fab-icon-flourish/fab-ring-burst, ~0.84s total — fab-ring-burst is the
// longest-running of the three thanks to its own 0.14s delay) to actually
// be *watched* before the sheet's slide-up covers the corner it lives in — previously the
// sheet opened in the same tick as the tap, so the animation was firing
// directly underneath it and was never visible at all. This is deliberately
// long enough to register as "a moment," not just barely long enough to not
// be clipped — the FAB is the single most-used control in the app, so its
// one flourish is allowed to actually be seen. Skipped entirely under
// prefers-reduced-motion, where the CSS side of this (see style.css's global
// override) is already collapsing the animation to ~0s — no reason to hold
// the sheet back from an effect that isn't playing.
const FAB_PRESS_ANIMATION_MS = 260;
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let fabPressPending = false;

// .pulse's own animation is never infinite, but the CLASS itself was never
// being removed once it finished — meaning .fab.pulse (higher specificity
// than plain .fab) kept permanently overriding the base
// .fab { animation: fab-breathe } idle glow loop for the rest of the
// session after the very first tap. Cleared here the instant the flourish
// actually finishes (animationend, not a duplicated hardcoded setTimeout —
// this fires correctly whether the animation ran its full length or was
// flattened to ~0 under prefers-reduced-motion), so the breathing glow can
// resume between taps like it's supposed to. Watches fab-ring-burst
// specifically — perf audit: this used to watch fab-shockwave (a box-shadow
// keyframe on .fab.pulse itself, since removed in favor of transform/
// opacity-only layers, see style.css's own comment on that fix) — of the
// three remaining layers (fab-flash/fab-icon-flourish/fab-ring-burst),
// fab-ring-burst is the last to finish (its own 0.14s delay pushes it past
// the other two), so it's still the correct one to anchor "the whole
// flourish is done" on, not an arbitrary swap.
el("fab-add").addEventListener("animationend", (e) => {
  if (e.animationName === "fab-ring-burst") e.target.classList.remove("pulse");
});

el("fab-add").addEventListener("click", () => {
  if (fabPressPending) return; // a second tap mid-flourish shouldn't stack another delayed open
  const fab = el("fab-add");
  // Re-triggered by removing then re-adding the class with a forced reflow in
  // between (offsetWidth read), since re-adding an already-present class is a
  // no-op and wouldn't restart the animation on a second rapid tap. Same "one
  // clear moment of feedback" language as the milestone-just-earned pulse
  // elsewhere in this app.
  fab.classList.remove("pulse");
  void fab.offsetWidth;
  fab.classList.add("pulse");
  // Deferred one frame, not called synchronously right here — navigator.vibrate()
  // can itself cost a few ms of main-thread time on some Android WebViews,
  // and firing it in the very same tick as the class change that starts the
  // animation risks delaying that animation's first painted frame, which is
  // exactly what reads as "stutters right at the start." One rAF is enough
  // to let the browser paint that first frame before the vibration call's
  // own cost can compete with it — imperceptible as a haptic delay, but
  // enough to decouple the two.
  requestAnimationFrame(() => vibrate(15));
  if (prefersReducedMotion) {
    openSheet("add-sheet");
    return;
  }
  fabPressPending = true;
  setTimeout(() => {
    fabPressPending = false;
    openSheet("add-sheet");
  }, FAB_PRESS_ANIMATION_MS);
});

// Every FAB menu option below closes the radial menu first regardless of
// the day lock (so the toast below isn't left appearing behind it), then
// guards — see blockIfDayLocked's own comment for why this frontend
// interception exists at all instead of just letting the backend's 409
// handle it: no sheet opens, no camera/AI request ever gets a chance to
// start, and the button itself stays exactly as visible/tappable as always
// (no CSS hide/disable — see the End Day docs above).
el("opt-scan").addEventListener("click", () => {
  closeSheet("add-sheet");
  if (blockIfDayLocked()) return;
  if (!openScanSheetFresh()) return; // scan.js's own guard — see its own comment on why it re-checks
  openSheet("scan-sheet");
});

// The empty journal's own way in (Phase 0.7): the same path as the + sheet's
// "Scan" option, opened straight in photo or describe mode.
el("journal-empty-actions").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-scan-mode]");
  if (!btn) return;
  if (blockIfDayLocked()) return;
  if (!openScanSheetFresh(btn.dataset.scanMode)) return;
  openSheet("scan-sheet");
});

el("opt-suggest").addEventListener("click", async () => {
  closeSheet("add-sheet");
  if (blockIfDayLocked()) return;
  const mealSuggesterMod = await loadMealSuggesterModule();
  mealSuggesterMod.openMealSuggesterSheet();
});

// Phase 1.2: the Pantry's own way out, since it no longer owns a nav tab.
// Dashboard specifically — it is where the Add Food sheet that opens the
// Pantry lives, so this returns the user to where they started rather than to
// an arbitrary tab.
el("pantry-back-btn").addEventListener("click", () => switchView("dashboard"));

el("opt-saved").addEventListener("click", () => {
  closeSheet("add-sheet");
  if (blockIfDayLocked()) return;
  switchView("saved");
});

el("opt-manual").addEventListener("click", () => {
  closeSheet("add-sheet");
  if (blockIfDayLocked()) return;
  openManualSheet();
});

// "+ New"/"+ Add" from the Saved tab creates a saved meal directly — it must
// never log anything to today, regardless of which macro fields are filled
// in (see openManualSheet's creatingSavedMealType handling and the submit
// handler below). Defaults the type to whichever KIND the user has filtered
// down to, so the new item lands in the same "zone" they were looking at —
// but only when that is unambiguous. With additive chips the filter can now
// be empty (everything), or several kinds at once, or the one kind "+ New"
// cannot create at all (My Foods is a different table, filled by correcting a
// log, never by this button); all three of those fall back to "meal".
el("new-saved-meal-btn").addEventListener("click", () => {
  const only = [...state.savedFilters];
  const type = only.length === 1 && only[0] === "product" ? "product" : "meal";
  openManualSheet(null, null, null, type);
});

// The Pantry's ⓘ. Wired here rather than through progress.js's shared
// CARD_INFO registry because that module only loads when the Progress tab is
// opened, and this button has to work for a user who never goes there — the
// same reason #trust-info-sheet-overlay exists separately (see index.html).
// Its content is fully static data-i18n, so opening the sheet is the whole
// behaviour; a language switch is handled by applyStaticTranslations like any
// other markup.
el("pantry-info-btn").addEventListener("click", () => {
  openSheet("pantry-info-sheet-overlay");
  vibrate(8);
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
  if (!log?.id || log.ingredients !== undefined) return log;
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

// Title and submit button of #manual-sheet, from whatever mode it is in. One
// function for the open path, the day picker and the language switch, which
// used to each carry their own copy of this ternary (and the language-switch
// copy had already lost the saved-meal-template case).
function syncManualSheetLabels() {
  const isEditing = Boolean(state.editingLogId || editingSavedMealId);
  const backdateDate = manualTargetDate ? formatShortDate(manualTargetDate) : null;
  el("manual-sheet-title").textContent = editingSavedMealId
    ? t("saved.editTitle")
    : state.editingLogId
      ? t("manual.titleEdit")
      : creatingSavedMealType
        ? t("saved.newSavedTitle")
        : backdateDate
          ? t("manual.titleBackdate", { date: backdateDate })
          : t("manual.titleNew");
  // Names the day on the button itself whenever it is not today — the last
  // thing the user reads before committing, and below the fold on a phone.
  el("manual-submit-btn").textContent = isEditing
    ? t("manual.submitEdit")
    : creatingSavedMealType
      ? t("saved.saveAction")
      : backdateDate
        ? t("manual.submitNewTo", { date: backdateDate })
        : t("manual.submitNew");
}

// The day a new manual entry (and any Smart Tool opened from this sheet —
// openSmartTool hands manualTargetDate on to the scan sheet) is logged to.
const manualDayPicker = createLogDayPicker(el("manual-day-picker"), {
  onChange: (date) => {
    manualTargetDate = date;
    syncManualSheetLabels();
  },
});

function openManualSheet(existingLog = null, targetDate = null, existingSavedMeal = null, newSavedMealType = null) {
  state.editingLogId = existingLog?.id || null;
  editingSavedMealId = existingSavedMeal?.id || null;
  creatingSavedMealType = existingLog || existingSavedMeal ? null : newSavedMealType;
  const source = existingLog || existingSavedMeal;
  editingLogSnapshot = source;
  const isEditing = Boolean(source);
  // Only meaningful for a brand-new entry — editing an existing log/saved
  // meal never changes which day it belongs to, regardless of what's passed
  // in here.
  // Today's own date normalizes to null (Daily History can open "Today"
  // too), so `manualTargetDate` keeps meaning "a past day" everywhere it's
  // tested for truthiness.
  const today = state.dayState?.date || localDateStr();
  manualTargetDate = isEditing || targetDate === today ? null : targetDate;
  // Only a brand-new daily log has a day to choose — see #manual-day-picker.
  manualDayPicker.setVisible(!isEditing && !creatingSavedMealType);
  manualDayPicker.setDate(manualTargetDate, { todayDate: state.dayState?.date, locked: state.dayState?.ended });
  syncManualSheetLabels();
  // Hidden whenever creatingSavedMealType is set: saving as a favorite/
  // template *is* the entire point of this mode already, so a second,
  // redundant "also save as favorite" checkbox would just be confusing (and
  // could never legitimately be unchecked — there'd be nothing left to log).
  el("manual-save-favorite-row").hidden = isEditing || Boolean(creatingSavedMealType);
  // Smart Tools (AI Photo/Describe/Barcode — see openSmartTool below) works
  // for both a genuinely new entry (today or backdated) AND editing an
  // existing Journal log/Saved Meal — appending a forgotten ingredient by
  // photo/voice/barcode merges into whatever's already there and returns
  // here for review (see openSmartTool's own comment), rather than creating
  // a second entry. Still hidden only while creating a brand-new saved-meal
  // template: scan.js's confirm flow always merges into (or creates) a real
  // entry, and there's nothing existing yet for a template-in-progress to
  // merge into.
  el("manual-smart-tools").hidden = Boolean(creatingSavedMealType);

  // Saved meals use `name`, daily logs use `food_name` — everything else
  // (weight_g/calories/protein/carbs/fats/fiber) is the same shape either
  // way. A source with its own multi-item breakdown (an AI scan/Smart Tools
  // merge, or a manually-composed multi-ingredient meal) is seeded as-is; a
  // source with only aggregate fields becomes a single implicit ingredient,
  // same as a brand-new entry starting from one blank row — both render flat
  // (no per-row name/card chrome) since there's only the one row, with this
  // top-level name field as the only place to name it (see the submit
  // handler below syncing this into that sole ingredient's own food_name).
  // Only once a second ingredient exists does the editor grow full per-row
  // cards — see ingredientsList.js's isFlat.
  el("manual-name").value = (existingSavedMeal ? existingSavedMeal.name : existingLog?.food_name) || "";
  manualIngredientsEditor.setIngredients(
    source?.ingredients?.length ? source.ingredients : source ? [asImplicitIngredient(source)] : []
  );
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
  el("manual-save-favorite").checked = false;
  el("manual-favorite-type").hidden = true;
  resetPillTabs("manual-favorite-type");
  // Meal-timing tag only makes sense for an actual logged entry — a saved
  // meal is a reusable template that could be logged pre- or post-workout
  // differently each time, so it never carries its own tag (hidden while
  // editing/creating one). A fresh or existing daily log seeds from its own
  // current tag, defaulting to "regular" same as the backend column default.
  el("manual-workout-tag-row").hidden = Boolean(editingSavedMealId) || Boolean(creatingSavedMealType);
  resetPillTabs("manual-workout-tag", existingLog?.workout_tag || "regular");

  manualDraftModeActive = !isEditing && !creatingSavedMealType;
  if (manualDraftModeActive) restoreManualDraftIfAny();

  openSheet("manual-sheet");
}

// Hands off from the manual-entry modal to #scan-sheet in one specific mode
// — see index.html's #manual-smart-tools comment for why this routes to the
// scan sheet's own mature camera/barcode/quota/voice logic rather than
// duplicating any of it here. manualTargetDate (set by openManualSheet when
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
// new entry (fresh or backdated), in which case scan.js's confirm handler
// falls back to its normal create-a-new-entry behavior unchanged. Existing
// ingredients always resolve to a real array (an implicit one-row wrap for
// an older entry that predates the ingredients feature — see
// asImplicitIngredient), never null/undefined, so scan.js's own merge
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
  const targetDate = manualTargetDate;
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

// scan.js's onReturnToEdit — called once the user confirms a Smart Tools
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
      openManualSheet(state.logs.find((l) => l.id === editContext.id));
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
// (scan.js) for why this always deletes the old thumbnail first rather than
// adding alongside it.
function consumePendingSmartToolPhoto(logId, foodName, calories) {
  if (!pendingSmartToolPhoto) return;
  const file = pendingSmartToolPhoto;
  pendingSmartToolPhoto = null;
  const loggedAt = state.logs.find((l) => l.id === logId)?.logged_at;
  replaceScanThumbnail(logId, file, foodName, calories, loggedAt, () => render());
}

el("manual-smart-tools").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-scan-mode]");
  if (!btn) return;
  openSmartTool(btn.dataset.scanMode);
});

// ---------------------------------------------------------------------------
// Saved > My Foods — edit / forget one saved food.
//
// The body is the SAME flat ingredients editor every other food form uses,
// mounted with the row pinned to 100g so "one ingredient weighing 100g" and
// "the per-100g reference" are literally the same object. That also turns the
// editor's existing weight-rescale into a feature here: a label that states
// values per 30g can be entered verbatim by typing 30 into weight, and the
// save handler divides back to per-100g.
// ---------------------------------------------------------------------------
let editingCustomFoodId = null;

const customFoodEditor = createIngredientsEditor({
  listEl: el("custom-food-ingredients-list"),
  // Reflects whatever basis the user is currently typing against, so
  // "per 100 g" never silently becomes a lie after they change the weight.
  onTotalsChange: (agg) => {
    const basis = el("custom-food-basis");
    basis.textContent =
      agg.weight_g === 100
        ? t("customFoods.basisPer100")
        : t("customFoods.basisRescaled", { weight: agg.weight_g });
    basis.classList.toggle("is-rescaled", agg.weight_g !== 100);
  },
});

function openCustomFoodSheet(food) {
  editingCustomFoodId = food.id;
  el("custom-food-name").value = food.display_name;
  customFoodEditor.setIngredients([
    {
      food_name: food.display_name,
      weight_g: 100,
      calories: food.calories_per_100g,
      protein: food.protein_per_100g,
      carbs: food.carbs_per_100g,
      fats: food.fats_per_100g,
      fiber: food.fiber_per_100g,
      sugar: food.sugar_per_100g,
      sodium: food.sodium_per_100g,
      // Drives the "Your label" chip on the row inside the editor, so the
      // sheet, the list row and the ingredient rows in a log all agree.
      macro_source: "user_custom",
    },
  ]);
  openSheet("custom-food-sheet");
}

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
      state.customFoods = previous.filter((f) => f.id !== food.id);
      renderPantry();
    },
    restore: () => {
      state.customFoods = previous;
      renderPantry();
    },
    callDelete: () => api.deleteCustomFood(food.id),
    removedToastKey: "customFoods.forgotten",
    revertToastKey: "customFoods.forgetFailed",
  });
}

el("custom-food-delete").addEventListener("click", async () => {
  const food = state.customFoods.find((f) => f.id === editingCustomFoodId);
  if (!food) return;
  closeSheet("custom-food-sheet");
  await deleteCustomFood(food);
});

el("custom-food-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!editingCustomFoodId) return;

  const row = customFoodEditor.getIngredients()[0];
  const name = el("custom-food-name").value.trim();
  if (!name || !row) return;

  // Whatever basis the user typed against, the stored value is per-100g —
  // the same division save_from_portion does when a correction first creates
  // the row, so both write paths agree on what the number means.
  const weight = Number(row.weight_g) || 0;
  if (weight <= 0) {
    showToast(t("customFoods.weightRequired"), "error");
    return;
  }
  const per100 = (value) => Math.round(((Number(value) || 0) * 100) / weight * 100) / 100;
  const payload = {
    display_name: name,
    calories_per_100g: per100(row.calories),
    protein_per_100g: per100(row.protein),
    carbs_per_100g: per100(row.carbs),
    fats_per_100g: per100(row.fats),
    fiber_per_100g: per100(row.fiber),
    sugar_per_100g: per100(row.sugar),
    sodium_per_100g: per100(row.sodium),
  };

  const saveBtn = el("custom-food-save");
  saveBtn.disabled = true;
  try {
    // Not optimistic, unlike delete: the backend enforces per-100g ceilings
    // this form can't fully reproduce (and rejects a rename that collides
    // with another saved food), so the authoritative row is worth waiting
    // for rather than showing a value that might be refused.
    const saved = await api.updateCustomFood(editingCustomFoodId, payload);
    state.customFoods = state.customFoods.map((f) => (f.id === saved.id ? saved : f));
    closeSheet("custom-food-sheet");
    renderPantry();
    showToast(t("customFoods.updated"), "learned");
  } catch (err) {
    // A 422 carries a real, specific reason from the backend (a value out of
    // range, a duplicate name) — worth showing verbatim instead of a generic
    // failure, since it tells the user exactly what to change.
    showToast(err.message || t("customFoods.updateFailed"), "error");
  } finally {
    saveBtn.disabled = false;
  }
});

const manualIngredientsEditor = createIngredientsEditor({
  listEl: el("manual-ingredients-list"),
  totalsEl: el("manual-ingredients-totals"),
  addBtnEl: el("manual-ingredients-add-btn"),
  // See scan.js's identical wiring for the Review Scan sheet — sugar/sodium
  // live in their own "More nutrients" disclosure rather than the totals
  // chip strip, but still need to track ingredient edits/rescales live.
  onTotalsChange: (agg) => {
    el("manual-detail-sugar").textContent = `${agg.sugar}g`;
    el("manual-detail-sodium").textContent = `${agg.sodium}mg`;
  },
  // The only mount site for this tool — see ingredientsList.js's own comment
  // on enableScaleTool. This sheet has no AI/recipe baseline to auto-rescale
  // from, so "Scale from label" is the only way to derive macros from a
  // nutrition label here rather than a redundant, conflicting second path.
  enableScaleTool: true,
  // Provenance was previously visible only while REVIEWING a scan, which is
  // the one moment the user already knows where the numbers came from — they
  // just took the photo. It was invisible from that point on, so a logged
  // meal's macros looked equally authoritative whether they came from a USDA
  // entry or a model's guess.
  //
  // This sheet is where a user actually interrogates a number ("is 486 kcal
  // right?"), so it is where provenance earns its place: it turns a silent
  // estimate into a visible one they can choose to correct — and a correction
  // here is exactly what teaches the app their own label (see
  // custom_food_service).
  showTrust: true,
});

el("manual-save-favorite").addEventListener("change", () => {
  el("manual-favorite-type").hidden = !el("manual-save-favorite").checked;
});
// Delegated: covers the name field and every dynamically added/removed
// ingredient-row input with one listener (see saveManualDraft's own guard —
// a no-op outside the fresh-entry case, so this is harmless while editing).
el("manual-form").addEventListener("input", saveManualDraft);
// Same "clear on deliberate dismissal" reasoning as scan.js's stopAllCameras
// — draft recovery should survive an accidental app-switch/reload, not
// outlive an explicit Cancel or backdrop tap.
el("manual-sheet").querySelectorAll("[data-close='manual-sheet']").forEach((btn) => {
  btn.addEventListener("click", clearManualDraft);
});
el("manual-sheet").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) clearManualDraft(); // backdrop click
});
wirePillTabs("manual-favorite-type");
wirePillTabs("manual-workout-tag");
wirePillTabs("export-lang-tabs");
// The calculator's own live preview reads goal off these pills (see
// readCalculatorInputs), and Settings shows a read-only reflection of the
// same choice (updateSettingsGoalSummary) — both need to react immediately to
// a change here, not just the next time their sheet is opened fresh. Both of
// those live in the lazily-loaded settings.js module (see loadSettingsModule
// above) though, and this listener itself is wired eagerly at boot — reached
// through settingsModuleRef exactly the way progressModuleRef already gates
// Progress-only calls elsewhere in this file. The `?.` is never actually a
// no-op in practice: #goal-type-tabs only exists inside the Calculator sheet,
// itself only reachable by having already opened Settings first, which is
// what loads this module in the first place — but the guard costs nothing
// and matches the established defensive convention.
wirePillTabs("goal-type-tabs", () => {
  moveToggleThumb(el("goal-type-tabs"));
  settingsModuleRef?.updateSettingsGoalSummary();
  settingsModuleRef?.updateCalculatorPreview();
  vibrate(15);
});

el("manual-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const foodName = el("manual-name").value.trim();
  const ingredients = manualIngredientsEditor.getIngredients();
  // A solo-ingredient entry (the flat/default case — see ingredientsList.js's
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
    // savedMealPayload and saveFavoriteAs() both build their own explicit
    // field list and never read this key off `payload`) — only the new-log
    // and edit-existing-log branches actually forward it.
    workout_tag: el("manual-workout-tag-row").hidden ? undefined : getActivePillType("manual-workout-tag", "regular"),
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
  const submitBtn = el("manual-submit-btn");

  if (editingSavedMealId) {
    const mealId = editingSavedMealId;
    submitBtn.disabled = true;
    submitBtn.textContent = t("manual.submitUpdating");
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
      closeSheet("manual-sheet");
    } catch (err) {
      showToast(err.message || t("toast.couldNotUpdateEntry"), "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = t("manual.submitEdit");
    }
    return;
  }

  // Creating a brand-new saved meal from the Saved tab's "+ New" button —
  // this must NEVER create a daily_logs row / touch today's calories, only
  // ever a saved_meals row. Reuses saveFavoriteAs() (the same "save an
  // existing log as a favorite" flow) by feeding it this form's payload
  // directly — the two shapes already match exactly.
  if (creatingSavedMealType) {
    const type = creatingSavedMealType;
    submitBtn.disabled = true;
    submitBtn.textContent = t("settings.saving");
    pendingFavoriteLog = payload;
    const succeeded = await saveFavoriteAs(type);
    creatingSavedMealType = null;
    submitBtn.disabled = false;
    submitBtn.textContent = t("saved.saveAction");
    // Only close on success — same as every other form here, a failed save
    // must leave the sheet open with what the user already typed still in
    // it, not silently discard it behind an error toast.
    if (succeeded) closeSheet("manual-sheet");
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
      submitBtn.disabled = true;
      submitBtn.textContent = t("manual.submitUpdating");
      try {
        const saved = await api.correctLog(editId, {
          food_name: payload.food_name,
          weight_g: payload.weight_g,
          workout_tag: payload.workout_tag,
        });
        showToast(t("toast.updated"), "success");
        closeSheet("manual-sheet");
        replaceLog(editId, saved);
        consumePendingSmartToolPhoto(editId, saved.food_name, saved.calories);
      } catch (err) {
        showToast(err.message || t("toast.couldNotUpdateEntry"), "error");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = t("manual.submitEdit");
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
    replaceLog(editId, { ...previous, ...payload });
    closeSheet("manual-sheet");
    showToast(t("toast.updated"), "success");
    vibrate(12);

    try {
      const saved = await api.correctLog(editId, payload);
      replaceLog(editId, saved);
      consumePendingSmartToolPhoto(editId, saved.food_name, saved.calories);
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
      replaceLog(editId, previous);
      showToast(err.message || t("toast.couldNotUpdateEntryReverted"), "error");
    }
    return;
  }

  // New manual entry — every value is already known client-side, so log it
  // immediately rather than waiting on the round trip.
  const wantsFavorite = el("manual-save-favorite").checked;
  const newLogPayload = { ...payload, source: "manual" };
  if (manualTargetDate) newLogPayload.log_date = manualTargetDate;
  // Guarded here too (not just inside submitNewLog): this form shows its
  // own "Logged!" toast below before ever calling it, and the sheet can
  // still be open from before a rapid End Day toggle in another tab.
  if (blockIfDayLocked(newLogPayload.log_date)) return;
  announceLoggedFood(newLogPayload);
  closeSheet("manual-sheet");
  clearManualDraft();
  submitNewLog(newLogPayload, {
    favoriteName: wantsFavorite ? payload.food_name : undefined,
    favoriteType: getActivePillType("manual-favorite-type"),
  });
});

// ---------------------------------------------------------------------------
// Today's Journal — tap a card to open the centralized edit modal (the same
// manual-sheet every other food-entry flow already uses, Smart Tools row and
// all — see openManualSheet), the favorite/delete icon buttons for their own
// actions, and swipe-left-to-delete (initJournalSwipe below) as the native-
// feeling alternative to the delete button. All delegated on #log-list
// itself rather than attached per-card, since reconcileList (ui.js) replaces
// each .journal-card's innerHTML on every re-render — a listener attached
// directly to a card's own children would be silently destroyed the next
// time anything else on the dashboard changed.
// ---------------------------------------------------------------------------
// Confirmed live (not assumed): tapping delete on the same card again while
// it's still mid-flight — a fast double-tap on the button, or a stray click
// landing during the swipe-to-delete auto-commit's own setTimeout below —
// used to start a SECOND, fully independent deleteJournalEntry/deleteWithUndo
// flow for the same id, each with its own 5s undo timer. Once both fired,
// the second api.deleteLog(id) 404'd against an already-deleted row, which
// deleteWithUndo's catch handler treated as a real failure: it called
// restore(), silently resurrecting the just-deleted entry back into the
// journal a few seconds after the user deleted it, alongside a console error
// from the failed request — exactly the reported "rapid taps throw errors
// and the list stops functioning" bug. Guarding on id here — the one thing
// every entry point (tap, swipe-commit) already funnels through — makes a
// second delete on an in-flight id a no-op instead of a second independent
// flow.
const journalDeletesInFlight = new Set();

// Confirmed live (not assumed): deleteWithUndo (ui.js) delays the real
// api.deleteLog() call behind an in-memory 5s setTimeout so tapping "Undo"
// can still cancel it — but an in-memory timer doesn't survive a reload,
// tab close, or navigation. Deleting an item and refreshing the page within
// that 5s window killed the pending timer before it ever fired, so the
// DELETE request was silently never sent — the item was gone from `state`
// and the DOM, but still present server-side, and reappeared the moment
// loadAll() re-fetched fresh data on the next load. That's the reported
// "delete the last item, refresh, it's back" bug — confirmed by direct DB
// inspection, not just UI observation, and not actually specific to the
// last item (any item deleted within 5s of a reload is equally affected);
// it's just that deleting the LAST item leaves a blank list with no
// feedback (see renderJournal's empty-state handling below), which is what
// prompts a user to refresh immediately in the first place. Persisting the
// pending id here — cleared the moment the real delete actually succeeds or
// the user explicitly undoes it — means a reload can never lose track of an
// in-flight delete: flushPendingLogDeletes() (called from loadAll on every
// boot) finishes off anything still listed here from a session that ended
// before its undo window ran out.
const PENDING_LOG_DELETES_KEY = "ironlog_pending_log_deletes";

function getPendingLogDeletes() {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_LOG_DELETES_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function addPendingLogDelete(id) {
  const ids = new Set(getPendingLogDeletes());
  ids.add(id);
  localStorage.setItem(PENDING_LOG_DELETES_KEY, JSON.stringify([...ids]));
}

function clearPendingLogDelete(id) {
  const ids = getPendingLogDeletes().filter((existingId) => existingId !== id);
  localStorage.setItem(PENDING_LOG_DELETES_KEY, JSON.stringify(ids));
}

// Called once per boot, before loadAll() fires its own GET /logs, so that
// fetch already reflects any delete a previous session never got to finish
// (see PENDING_LOG_DELETES_KEY's own comment above). DELETE /logs/{id} is
// idempotent server-side (backend/routers/logs.py deletes by id+user_id and
// never 404s on a missing row), so retrying an id that was actually already
// removed by an earlier flush attempt that died before clearing its own
// marker is harmless — it's still safe to clear here on success. Any other
// failure (offline, 5xx, ...) leaves the marker queued for the next boot.
async function flushPendingLogDeletes() {
  const ids = getPendingLogDeletes();
  if (!ids.length) return;
  await Promise.allSettled(
    ids.map(async (id) => {
      try {
        await api.deleteLog(id);
      } catch {
        return; // still not confirmed deleted — leave queued for the next boot
      }
      clearPendingLogDelete(id);
    }),
  );
}

// Today's Journal cards are keyed in the DOM by _domKey, not id (see
// renderJournal's getId in ui.js) — a card that was ever an optimistic
// insert keeps its original tempId as data-id forever, even after
// reconcileLog() has swapped the underlying log object over to its real
// server-assigned id, specifically so reconcileList doesn't treat the swap
// as "remove one card, insert a brand-new one" (see reconcileLog's own
// comment). Every handler below must resolve back through the actual log
// object to get the real id before calling the API or filtering state.logs
// — using card.dataset.id directly against api.deleteLog()/state.logs.find()
// sends the tempId instead, which either no-ops (nothing in state.logs has
// that id anymore) or hits the backend with a non-UUID id and 500s. This is
// what caused "delete a just-logged item and it errors on the first try":
// any item logged this session (scan, manual entry, a Discover product
// search result logged via the shared scan-result-review form, ...) goes
// through that optimistic tempId path, so its card's data-id is stale from
// the moment it's created — the very first delete tap on it hits this,
// not some rare edge case that only shows up on a retry. It "fixes itself"
// on a later attempt only because a full reload (loadAll) replaces
// state.logs with fresh, _domKey-less objects from the server.
function findLogByDomKey(domKey) {
  return state.logs.find((l) => l.id === domKey || l._domKey === domKey);
}

async function deleteJournalEntry(id, domKey = id) {
  if (journalDeletesInFlight.has(id)) return;
  journalDeletesInFlight.add(id);
  // See PENDING_LOG_DELETES_KEY's own comment above — recorded synchronously
  // here, before the animation await below, not after it resolves. The
  // animation itself can take up to its own 300ms timeoutMs, and a reload
  // landing inside THAT window (not just the later 5s undo window) needs to
  // already know this delete needs finishing too, or it's lost the exact
  // same way.
  addPendingLogDelete(id);

  const card = await animateItemRemoval("log-list", domKey, {
    className: "exiting",
    timeoutMs: 300,
    transitionProperty: "max-height",
    snapHeight: true,
  });
  vibrate(10);
  // Captured here, right before deleteWithUndo (whose removeNow() runs
  // synchronously as its very first statement) rather than before the
  // animation await above — snapshotting earlier left a window where a
  // second rapid delete (a different item) could run its own removeNow()
  // during this item's animation delay, so this item's restore() would
  // capture a stale, pre-that-removal state.logs. Undoing THIS delete would
  // then silently resurrect the OTHER, already-removed item too — the
  // "rapid taps corrupt the list" bug. Taking the snapshot immediately
  // before the synchronous removal closes that window.
  const previousLogs = state.logs;
  // Captured alongside previousLogs (and from the same pre-removal array) so
  // removeNow can tell Ollie WHAT went away, not just that something did.
  const removedLog = previousLogs.find((l) => l.id === id);
  deleteWithUndo({
    // Deliberately NOT the full render() here. By this point `card` has
    // already fully played its .exiting collapse (animateItemRemoval only
    // resolves once that transition finishes), so the browser has already
    // closed the gap and slid every card below it up — a plain node.remove()
    // is a no-op as far as layout is concerned, it just drops an already-
    // invisible, already-zero-height element. Routing this through render()
    // instead would re-run the whole dashboard AND renderJournal AND
    // renderPantry AND every context-sync call render() also makes on
    // every single delete — far more DOM work than one removed line item
    // needs, for zero visual benefit since the list itself is already
    // correct. renderNutritionSummary alone covers everything that can
    // actually change from a food-log delete: the calorie ring, macro bars,
    // and status banner all read off `logs`, nothing else in render() does.
    //
    // This hand-rolled narrowing is what RND-1 generalised into render()'s
    // own `changed` argument (perf audit Sprint 4). It stays hand-rolled
    // rather than becoming render(undefined, ["logs"]) because it skips more
    // than a domain filter can express — renderJournal is deliberately NOT
    // run here even though logs changed, since the card was already removed
    // from the DOM by its own exit animation.
    removeNow: () => {
      state.logs = state.logs.filter((l) => l.id !== id);
      card?.remove();
      // The full render() this fast path skips (see the comment above) is
      // also what keeps the Progress tab's Momentum hero / week row / daily-
      // history rollup in sync — so an *add* updated Momentum (it goes
      // through render()) but a *delete* left it showing the deleted
      // calories until the next full render or Progress re-visit. Same
      // targeted, do-only-what-changed spirit as the renderNutritionSummary
      // call below: syncLiveTotals is a cheap no-op until the tab's been opened.
      progressModuleRef?.syncLiveTotals(state.logs);
      // Ollie is part of "everything that can actually change from a
      // food-log delete" too — the hunger meter is literally this entry's
      // calories, and his mood is derived from it. Skipping this (which this
      // fast path used to) is what left him celebrating, and then fondly
      // recalling, a meal the user had already deleted.
      syncPet();
      PetHud.pulseUndo({ kind: "feed", food: removedLog?.food_name });
      const logs = todaysLogs(state.logs);
      if (state.targets) {
        renderNutritionSummary(effectiveTargets(), logs, state.dayState?.ended);
      }
      // renderJournal's own reconcileList has nothing left to do here — the
      // one card that changed was already pulled out of the DOM above, and
      // every other card is untouched — EXCEPT when this delete was the
      // last entry left: renderJournal is also what unhides #log-empty, and
      // skipping it entirely (as this handler used to) left the journal
      // permanently blank after deleting down to zero, fixable only by a
      // full page reload. Only calling it in that one case keeps every other
      // delete exactly as cheap as the comment above describes.
      if (!journalEntriesFor(logs).length) {
        renderJournal([], undefined, getScanThumbnailUrl);
      }
      // This fast path deliberately skips the full render() above (see that
      // comment), but a food-log delete is exactly the kind of change the
      // Suggestions card's remaining-budget stat and ranking need to reflect
      // instantly too — savedMeals is unchanged here, only remaining.
      if (state.targets) {
        const todayTotals = computeDailyTotals(logs);
        setSuggestionsContext({
          remaining: {
            calories: (effectiveCalorieTarget() || 0) - todayTotals.calories,
            protein: (state.targets.daily_protein || 0) - todayTotals.protein,
            carbs: (state.targets.daily_carbs || 0) - todayTotals.carbs,
            fats: (state.targets.daily_fats || 0) - todayTotals.fats,
          },
        });
      }
      // The Pantry's use tally comes back down HERE, with the rest of the
      // optimistic removal, and is put back in restore() below.
      //
      // It used to be decremented in callDelete() instead, on the reasoning
      // that a count must not drop for a deletion the user then undoes. That
      // reasoning is sound and this keeps it — restore() re-records — but
      // deferring the *display* was the wrong half to solve it with: callDelete
      // only runs once the 6s undo window has closed, so deleting a meal and
      // stepping back into the Pantry showed the old count for six full
      // seconds, on a screen where the log itself had already vanished
      // everywhere else. Measured exactly that. Every other mutation in this
      // app paints first and reconciles after (see the optimistic-update note
      // in CLAUDE.md); this one number was the exception.
      if (removedLog?.saved_meal_id) {
        unrecordSavedMealUse(removedLog.saved_meal_id, new Date(removedLog.logged_at));
        renderPantry();
      }
    },
    restore: () => {
      state.logs = previousLogs;
      journalDeletesInFlight.delete(id);
      clearPendingLogDelete(id);
      // Puts back exactly what removeNow took out, against the SAME timestamp,
      // so the day-part bucket the tally keeps is restored rather than moved to
      // whenever the undo happened to be tapped.
      if (removedLog?.saved_meal_id) {
        recordSavedMealUse(removedLog.saved_meal_id, new Date(removedLog.logged_at));
      }
      render();
    },
    callDelete: async () => {
      await api.deleteLog(id);
      journalDeletesInFlight.delete(id);
      clearPendingLogDelete(id);
      // The tally is NOT touched here any more — removeNow() already took it
      // down optimistically and restore() puts it back, so by the time this
      // runs the number on screen is already right. Doing it again here would
      // decrement a second time for one deletion.
      //
      // For the record, since it governs both halves: `logged_at` rather than
      // now(), because the tally buckets by time of day and an entry logged at
      // breakfast and deleted in the evening has to come back out of the
      // morning bucket it went into. And saved_meal_id is null both for
      // anything not logged from a saved meal and for everything logged before
      // that column existed — those are simply not attributable, and
      // unrecordSavedMealUse no-ops on a falsy id. Guessing by food_name was
      // considered and rejected: two saved meals can share a name, and
      // decrementing the wrong one is worse than leaving a count one too high.
      // Best-effort, never awaited by the caller — the log delete already
      // succeeded either way; a failed thumbnail/hero cleanup just leaves an
      // orphaned photo unseen locally (the thumbnail store self-prunes by
      // age via purgeStalePhotos; a stray hero photo would too, next boot),
      // never something worth surfacing as an error.
      deleteRecentScanByLogId(id).then(refreshThumbnailCache);
      removeHeroPhoto(id);
    },
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
}

el("log-list").addEventListener("click", (e) => {
  const card = e.target.closest(".journal-card");
  if (!card) return;
  const domKey = card.dataset.id;
  const log = findLogByDomKey(domKey);
  const btn = e.target.closest("button[data-action]");

  if (btn) {
    if (btn.dataset.action === "save-favorite") {
      pendingFavoriteLog = log;
      openSheet("save-favorite-choice-sheet");
    } else if (btn.dataset.action === "delete" || btn.dataset.action === "swipe-delete") {
      if (log) deleteJournalEntry(log.id, domKey);
    }
    return;
  }

  // A card left revealed by a previous swipe (see initJournalSwipe) treats a
  // tap anywhere else on it as "close the reveal" first, same as any native
  // swipe-list — never opens edit (or the lightbox below) straight out of a
  // half-open state.
  if (card === journalRevealedCard) {
    closeRevealedJournalCard();
    return;
  }

  // Tapping the photo itself opens the full-screen lightbox (photoLightbox.js)
  // instead of falling through to the edit sheet below — the rest of the
  // card (name/macros/time) keeps its existing tap-to-edit behavior.
  const photoImg = e.target.closest(".journal-card-photo");
  if (photoImg && log) {
    openPhotoLightbox(log, photoImg);
    return;
  }

  if (log) openManualSheet(log);
});

// ---------------------------------------------------------------------------
// Swipe-left-to-delete — native-feeling drag on a Journal card, live 1:1
// finger tracking while dragging (same Pointer Events approach as ui.js's
// initSheetDragToDismiss), just horizontal and delegated on the list instead
// of a single fixed handle — see the click handler's own comment on why
// delegation is required here. Only ever animates `transform` on the card's
// inner .journal-card-content (never a paint property), so this stays smooth
// scrolling through a long list even on a low-end phone.
// ---------------------------------------------------------------------------
// Two 72px buttons — matches .journal-card-swipe-actions' own width in
// style.css. It was one 84px delete button until the card was rebuilt against
// the reference design: that design's card carries no resting action icons at
// all, and reclaiming the ~70px they occupied is exactly what pays for the
// bigger photo and the promoted calorie figure. Delete keeps its swipe, and
// save-to-favourites moved in beside it rather than being dropped — the
// standard two-action iOS list tray, and the same "one clean row, actions one
// gesture away" call the Pantry redesign already made for saved items.
const JOURNAL_SWIPE_REVEAL_PX = 144;
// Comfortably clear of REVEAL_PX above (and of the REVEAL_PX/2 snap-open
// threshold) so settling into the two-button tray is never mistaken for an
// intent to delete — the gap was 84→160 before and has to stay proportional,
// or a normal reveal drag overshoots straight into a deletion.
const JOURNAL_SWIPE_COMMIT_PX = 235; // dragged this far left auto-deletes, no extra tap needed
const JOURNAL_SWIPE_COMMIT_VELOCITY = 0.6; // px/ms leftward — a fast flick commits even under the distance threshold
let journalRevealedCard = null; // the one .journal-card currently showing its delete button, if any

function closeRevealedJournalCard() {
  if (!journalRevealedCard) return;
  const content = journalRevealedCard.querySelector(".journal-card-content");
  if (content) {
    content.style.transition = "transform 0.22s var(--ease)";
    content.style.transform = "";
  }
  journalRevealedCard.classList.remove("journal-card-revealed");
  journalRevealedCard = null;
}

function initJournalSwipe() {
  const list = el("log-list");
  let card = null;
  let content = null;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let startTime = 0;
  let axis = null; // null while undecided (a few px in), then locked to "x" or "y"

  list.addEventListener("pointerdown", (e) => {
    const target = e.target.closest(".journal-card");
    if (!target || e.target.closest("button")) return; // action buttons behave as plain taps, not a drag start
    card = target;
    content = card.querySelector(".journal-card-content");
    baseX = card === journalRevealedCard ? -JOURNAL_SWIPE_REVEAL_PX : 0;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    axis = null;
    window.addEventListener("pointermove", onJournalPointerMove);
    window.addEventListener("pointerup", onJournalPointerUp);
    window.addEventListener("pointercancel", onJournalPointerUp);
  });

  function onJournalPointerMove(e) {
    if (!content) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axis) {
      // Too small a movement yet to tell a horizontal swipe from a vertical
      // list scroll apart — wait for a real signal rather than guessing.
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axis === "x") content.style.transition = "none"; // live 1:1 tracking, no easing lag while dragging
    }
    if (axis !== "x") return; // a vertical scroll — let the page handle it natively, don't fight it
    e.preventDefault();
    const next = Math.min(0, Math.max(baseX + dx, -card.offsetWidth));
    content.style.transform = `translateX(${next}px)`;
  }

  function onJournalPointerUp(e) {
    window.removeEventListener("pointermove", onJournalPointerMove);
    window.removeEventListener("pointerup", onJournalPointerUp);
    window.removeEventListener("pointercancel", onJournalPointerUp);
    if (axis !== "x" || !content) {
      card = null;
      content = null;
      return;
    }
    const dx = e.clientX - startX;
    const finalX = Math.min(0, Math.max(baseX + dx, -card.offsetWidth));
    const leftwardVelocity = (startX - e.clientX) / Math.max(performance.now() - startTime, 1);
    content.style.transition = "transform 0.22s var(--ease)";

    if (-finalX > JOURNAL_SWIPE_COMMIT_PX || leftwardVelocity > JOURNAL_SWIPE_COMMIT_VELOCITY) {
      content.style.transform = "translateX(-100%)";
      const domKey = card.dataset.id;
      const log = findLogByDomKey(domKey);
      if (journalRevealedCard === card) journalRevealedCard = null;
      if (log) setTimeout(() => deleteJournalEntry(log.id, domKey), 180);
    } else if (-finalX > JOURNAL_SWIPE_REVEAL_PX / 2) {
      content.style.transform = `translateX(${-JOURNAL_SWIPE_REVEAL_PX}px)`;
      card.classList.add("journal-card-revealed");
      if (journalRevealedCard && journalRevealedCard !== card) closeRevealedJournalCard();
      journalRevealedCard = card;
    } else {
      content.style.transform = "";
      card.classList.remove("journal-card-revealed");
      if (journalRevealedCard === card) journalRevealedCard = null;
    }
    card = null;
    content = null;
  }
}

// ---------------------------------------------------------------------------
// Swipe-to-navigate — a real two-pane carousel drag between the 4 main tabs
// (Dashboard/Progress/Discover/Saved, left to right), live 1:1 finger
// tracking exactly like initJournalSwipe above (same Pointer Events +
// axis-lock approach), just horizontal-across-the-whole-screen instead of
// one list card. Both the outgoing AND incoming view are shown and dragged
// together (see .view-dragging in style.css) rather than only sliding the
// current screen away, since that's what actually reads as "native" here —
// a single-pane drag with nothing sliding in behind it looks like the
// content is being dragged off a ledge, not paged through.
// ---------------------------------------------------------------------------
// Phase 1.1: Train replaced Saved in the nav, so it replaces it here too —
// this list is the swipe graph and must match the buttons that exist. The
// Pantry (#view-saved) is deliberately NOT in it: it is reached from the Add
// Food sheet now, has no nav button to swipe "to", and including a view with
// no .nav-btn would make navButtonFor() return null mid-drag.
const TAB_ORDER = ["dashboard", "progress", "discover", "train"];
const TAB_SWIPE_COMMIT_FRACTION = 0.3; // dragged this fraction of the screen width auto-commits
const TAB_SWIPE_COMMIT_PX_MAX = 130; // ...capped, so a commit never demands an unreasonably long drag on a tablet-wide viewport
const TAB_SWIPE_COMMIT_VELOCITY = 0.45; // px/ms — a fast flick commits even under the distance threshold
// The velocity path above is judged on distance/time — a very short, quick
// touch-and-lift (barely past the 10px axis-lock in onTabSwipeMove) can
// still read as a high px/ms rate simply because the elapsed time is tiny,
// even though the actual finger travel was negligible. Committing from that
// means animating the FULL remaining width in one shot from a barely-there
// starting offset — a big, sudden jump that doesn't feel continuous with
// what the user's finger actually did, which is exactly what reads as
// "I dragged just a bit and it switched." Gating the velocity path behind a
// real minimum distance (well past the axis-lock threshold, but still a
// small/quick gesture) means only a genuine flick — not gesture noise —
// can commit without also crossing the distance threshold on its own.
const TAB_SWIPE_COMMIT_MIN_FLICK_PX = 28;
const TAB_SWIPE_EDGE_RESIST = 0.35; // rubber-band damping when dragging past the first/last tab (nowhere to go)
// Visual breathing room between the outgoing and incoming panes while
// they're both on screen — without this, the two panes sit flush edge-to-
// edge (separated by exactly one pane-width) and read as a single
// continuous strip rather than two distinct pages sliding past each other.
// Only affects PANE SEPARATION (see paneOffset below, used everywhere one
// pane is positioned relative to the other) — never the pane's own
// .style.width pin, and never the gesture-distance math (commit distance,
// velocity, nav-indicator progress), which all stay screen-relative and
// unaffected by this.
const TAB_SWIPE_GAP_PX = 16;
// Settle duration scales with how far a pane actually has left to travel
// (see settleTabSwipe's own remaining-distance calc) instead of being one
// fixed number regardless of distance — the same "don't animate a big jump
// out of a small gesture" reasoning as TAB_SWIPE_COMMIT_MIN_FLICK_PX above,
// applied to the release snap instead of the commit decision. A release
// that's already 90% of the way across (a fast flick, or a slow drag
// released right near the edge) finishes almost immediately; a full-width
// swing (an early cancel, or a commit from just past the axis lock) still
// gets the full duration. Constant VELOCITY instead of constant DURATION —
// the same thing native iOS/Android page-swipe transitions do, and why
// their release snap never feels like it's dragging out a short flick or
// rushing a long one.
const TAB_SWIPE_SETTLE_MS_MAX = 280;
const TAB_SWIPE_SETTLE_MS_MIN = 140; // floor so an already-mostly-there flick still finishes as a smooth glide, not a jump-cut
// Deliberately excluded from starting a tab-swipe: horizontal-scroll strips
// that already own left/right drags on their own axis (a tab-swipe stealing
// the gesture would make those unusable), and journal cards, which already
// have their own horizontal swipe-to-delete (initJournalSwipe above) —
// letting both listeners race for the same drag would be ambiguous at best.
// .discover-filter-chips covers all three Discover filter strips (recipes'
// goal row, recipes' tag row, plans' goal row) since the goal rows carry
// both classes: a scrollable pill row this close to the left edge would
// otherwise arm the tab-swipe on the very first horizontal pointermove,
// dragging the whole view instead of scrolling the pills (and reads exactly
// like a page reload/navigation). The Journal's own filter row used to be in
// this list for the same reason; it no longer exists (see index.html).
// .analytics-stat-row (Adaptive Goals' suggested-macros strip, Progress tab)
// is the same shape of problem: touch-action: pan-x alone only resolves the
// ambiguity for the browser's OWN native scroll, it doesn't stop this
// pointerdown handler from arming — a fast swipe could still win the race
// and drag the whole view before axis-lock ever sees it as horizontal.
// .discover-shelf-strip is each editorial collection's card scroller
// (discover.js renderShelves) — same case as .discover-recommended-strip
// right next to it in this list; without the exclusion a horizontal swipe
// on a shelf card armed the tab-swipe and dragged the whole page.
// .milestone-shelf (trophy case) and .past-weeks-list (past-weeks rack) are
// the Progress tab's two horizontal shelves (progress.js P4) — identical
// case: without the exclusion a horizontal swipe on a badge/week card armed
// the tab-swipe (armDrag pins the view's width/top and injects a scroll
// anchor spacer — a heavy one-shot layout), fighting the shelf's own native
// scroll, which read on-device as a ~1s page-navigation lag/flicker.
const TAB_SWIPE_EXCLUDE_SELECTOR = ".discover-recommended-strip, .discover-shelf-strip, .ai-coach-suggestions, .journal-card, .discover-filter-chips, .analytics-stat-row, .milestone-shelf, .past-weeks-list, .ready-now-strip";

function initTabSwipe() {
  let outgoingView = null;
  let incomingView = null;
  let outgoingBtn = null;
  let incomingBtn = null;
  let direction = 0; // -1 = dragging toward the next tab (finger moving left), 1 = toward the previous tab
  let pendingTargetView = null;
  let width = 0;
  let paneOffset = 0; // width + TAB_SWIPE_GAP_PX — see that constant's own comment
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let axis = null; // null while undecided, then locked to "x" or "y"
  // A temporary, invisible, absolutely-positioned 1px element (armDrag)
  // pinning .app's own scrollHeight for the duration of the drag — see
  // armDrag's own comment on why this exists and why it targets .app
  // specifically, not body. Removed again in finishSettle.
  let scrollAnchorSpacer = null;
  // Cached once per drag (armDrag) instead of re-read on every pointermove —
  // .bottom-nav is position: fixed and nav-btn columns don't move mid-drag,
  // so re-measuring them per move bought nothing except a forced synchronous
  // layout (write the view's transform, then immediately read
  // getBoundingClientRect back) on every single pointermove event, i.e. real
  // layout thrashing on the hottest path in this whole gesture.
  let navIndicatorFromX = 0;
  let navIndicatorToX = 0;
  // rAF-batches the actual transform writes below (armDrag/settleTabSwipe's
  // own transform writes are one-shot, not part of this — only the
  // continuous per-pointermove hot path is batched). pointermove can fire
  // multiple times per animation frame (high-frequency touch sampling vs a
  // 60Hz display, or just a fast finger), and writing style.transform
  // straight from the event handler means every one of those extra events
  // does its own style recalc for a value the next event immediately
  // overwrites before a frame is ever painted — pure wasted main-thread
  // work on the hottest path in this whole gesture, and exactly the kind of
  // thrashing that reads as jank rather than a steady 60fps follow. Coalescing
  // to "remember the latest pointer position, apply it once per frame" is
  // the standard fix for a drag-follows-finger interaction like this one.
  let dragFrameId = null;
  let latestDx = 0;
  // outgoingView's current live transform X, kept in sync by applyDragFrame
  // on every frame — settleTabSwipe reads this to know how far the pane
  // actually has left to travel to its settle target, so it can scale the
  // release animation's duration to that remaining distance (see
  // TAB_SWIPE_SETTLE_MS_MAX/_MIN's own comment) instead of always
  // animating the same fixed duration regardless of how close it already
  // is. Zeroed at the start of each drag (armDrag) since a fresh drag
  // always starts from the resting position (offset 0).
  let currentOffset = 0;

  function navButtonFor(view) {
    return document.querySelector(`.nav-btn[data-view="${view}"]`);
  }

  el("app").addEventListener("pointerdown", (e) => {
    // Animation lock: refuse to arm a new drag while the previous swipe is
    // still dragging OR settling (isTabSwipeActive stays true across both —
    // see its own comment in ui.js). A rapid swipe-swipe-swipe sequence hits
    // this every time it lands on the second finger-down before the first
    // gesture's settle transition has actually finished; nothing has moved
    // yet at this point (this is the entry point, before any state changes),
    // so there's nothing to snap back — the touch is simply not captured as
    // a swipe and the app stays exactly where the in-flight settle leaves it.
    if (isTabSwipeActive()) return;
    if (el("app").classList.contains("no-scroll")) return; // a sheet is open — swiping the page underneath it would be surprising
    const tutorialOverlay = el("tutorial-overlay");
    if (tutorialOverlay && !tutorialOverlay.hidden) return;
    if (e.target.closest(TAB_SWIPE_EXCLUDE_SELECTOR)) return;
    const view = e.target.closest(".view:not([hidden])");
    if (!view) return;

    // Phase 1.2: the Pantry (#view-saved) is a real .view with no bottom-nav
    // button of its own any more, so nothing is `.active` while it is open.
    // Every swipe calculation below is anchored on that button's position in
    // TAB_ORDER, and with none the index resolves to -1 — which silently means
    // "dashboard is one step left of here". Refuse to arm the gesture instead:
    // a screen outside the tab strip has no neighbours to swipe to, and the
    // back button in its own header is the way out.
    const activeNavBtn = document.querySelector(".nav-btn.active");
    if (!activeNavBtn) return;

    outgoingView = view;
    outgoingBtn = activeNavBtn;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    axis = null;
    incomingView = null;
    incomingBtn = null;
    direction = 0;
    window.addEventListener("pointermove", onTabSwipeMove);
    window.addEventListener("pointerup", onTabSwipeUp);
    window.addEventListener("pointercancel", onTabSwipeCancel);
  });

  function armDrag(dx) {
    currentOffset = 0; // a fresh drag always starts from the resting position
    const appEl = el("app");
    const outgoingRect = outgoingView.getBoundingClientRect();
    width = outgoingRect.width || window.innerWidth;
    paneOffset = width + TAB_SWIPE_GAP_PX;
    // Where this view's top edge ALREADY sits, relative to .app's own top
    // edge — needed because `.view-dragging` (style.css) can't bake in a
    // fixed top offset the way it does `left`/`right` (--app-h-pad):
    // `.app-header` sits above every `.view` in the DOM (both siblings
    // inside `.app`) with its own rendered height plus `margin-bottom:
    // 20px`, and that header height isn't a fixed constant — i18n string
    // length, avatar visibility, etc. can all change it — so it has to be
    // measured fresh every drag, not baked into CSS. Without this, `top:0`
    // (style.css's own bare fallback) puts the dragged pane at .app's OWN
    // top edge, well above where it actually sits in flow, overlapping the
    // header — the exact "the tab jumps up and gets stuck near the header"
    // bug this fixes.
    //
    // outgoingView.offsetTop, NOT `outgoingRect.top - appRect.top` (the
    // getBoundingClientRect()-based version this used to be): offsetTop is
    // measured against .app's own padding-box in .app's unscrolled content
    // coordinate space, so it stays constant no matter how far down the
    // user has scrolled .app (the app's sole scroll container — see its own
    // CSS comment). getBoundingClientRect() is viewport-relative, so that
    // subtraction silently baked the CURRENT scrollTop into topOffset —
    // fine at scroll position 0 (where the two happen to agree), wrong by
    // exactly that scrollTop everywhere else. Live-verified root cause of
    // the "swipe jumps/resizes if you've scrolled down first" bug: pinning
    // a scrolled-down pane's `top` to that scroll-tainted value collapses
    // .app's own scrollHeight down near the pane's new (much higher, since
    // topOffset came out deeply negative) top edge, and the BROWSER ITSELF
    // then force-clamps .app.scrollTop to fit — out from under this code,
    // between one frame and the next — which is what actually reads as the
    // reported jump/resize/"aggressive re-render", not anything React-like
    // re-rendering. offsetTop sidesteps the problem outright: it's already
    // the correct, scroll-independent flow offset, so the pane lands at the
    // exact spot a normal in-flow element would occupy, and .app's own
    // scrollTop never needs to move.
    const topOffset = outgoingView.offsetTop;
    // Belt-and-suspenders on top of the offsetTop fix above, not a
    // duplicate of it: even with a correct, scroll-stable topOffset, .app's
    // scrollHeight can still shrink slightly once both panes go `position:
    // absolute` (its own trailing 130px padding-bottom stops being added
    // after the now-out-of-flow panes the way it would after a normal
    // in-flow last child) — harmless almost everywhere, but enough to still
    // clamp .app.scrollTop by that difference if the drag starts within
    // ~130px of the very bottom of a long page. A temporary, invisible,
    // absolutely-positioned 1px spacer pinned to .app's PRE-drag
    // scrollHeight (removed again in finishSettle) guarantees .app's
    // scrollable region never shrinks at all for the duration of the drag,
    // regardless of any such flow/padding quirk — position:absolute
    // descendants already contribute to their scroll-container ancestor's
    // scrollable overflow area (confirmed live: this is exactly why the
    // dragged panes themselves affect .app's scrollHeight in the first
    // place), so this spacer works by the same mechanism, not a new one.
    // Deliberately targets .app itself, not `document.body` (switchView's
    // own cross-fade height-freeze pins body's min-height for exactly this
    // "don't let the page's scrollable geometry change mid-transition"
    // reason — see its own comment) — body/html are permanently `overflow:
    // hidden` and never scroll at all (see that rule's own comment); .app
    // is this app's one and only real scroll container, so only pinning
    // .app's own scroll extent actually has any effect here.
    //
    // CREATED here (while .app's pre-drag scrollHeight is still the honest
    // one to read) but APPENDED at the very bottom of this function, after
    // every measurement below has been taken. It used to be appended right
    // here, which put a DOM write in front of the getBoundingClientRect()
    // calls in the `if (targetView)` block — and those calls say in their own
    // comment that they are grouped up front "so this doesn't force its own
    // extra layout". With the append in between, they did exactly that: a
    // forced synchronous layout of the whole page, on the first frame of every
    // swipe, which is the frame the gesture is judged by.
    const preDragScrollHeight = appEl.scrollHeight;
    scrollAnchorSpacer = document.createElement("div");
    scrollAnchorSpacer.setAttribute("aria-hidden", "true");
    scrollAnchorSpacer.style.cssText = `position:absolute; top:0; left:0; width:1px; visibility:hidden; pointer-events:none; height:${preDragScrollHeight}px;`;
    direction = dx < 0 ? -1 : 1;
    const currentIndex = TAB_ORDER.indexOf(outgoingBtn?.dataset.view);
    const targetIndex = currentIndex + (direction === -1 ? 1 : -1);
    const targetView = TAB_ORDER[targetIndex];
    pendingTargetView = targetView || null;

    if (targetView) {
      // Progress's and Discover's lazy-loads both trigger here (the instant
      // the drag direction — and so the target tab — is known), not in the
      // commit handler, so a real network fetch has the whole drag+settle
      // duration to resolve instead of starting from scratch right as the
      // gesture commits — same convention switchView() itself follows for a
      // plain tap. Both modules guard their own DOM-mutating re-render
      // against landing mid-drag internally (runOrDeferDuringSwipe, ui.js —
      // see progress.js's renderFromCache and discover.js's loadRecipes/
      // renderRecommended), so starting either this early is safe even
      // though this view is about to spend the whole gesture live-dragged
      // (position: absolute + a per-frame transform) before it's back in
      // normal flow.
      // Perf audit Phase 2 — .then(), not await: this handler drives the
      // live drag's synchronous per-frame visual feedback right below and
      // can't stall on a dynamic import to do it. Fire-and-forget here still
      // gets the whole drag+settle duration to resolve, same as before this
      // split when it was only a data fetch being raced against that same
      // window.
      if (targetView === "progress") {
        loadProgressModule().then(({ progressMod, analyticsMod }) => {
          progressMod.renderProgress(state.targets, state.logs, state.savedMeals);
          analyticsMod.renderAnalyticsInsights();
        });
      } else if (targetView === "discover") {
        loadDiscoverModule().then((discoverMod) => discoverMod.onDiscoverTabOpened());
      }
      incomingView = el(`view-${targetView}`);
      incomingBtn = navButtonFor(targetView);

      // Read both nav-btn positions once, up front, alongside the height
      // measurements below (also reads) — grouped before any of this
      // function's style writes so this doesn't force its own extra layout
      // on top of theirs.
      const navRect = document.querySelector(".bottom-nav").getBoundingClientRect();
      const indicatorWidth = el("nav-indicator").offsetWidth;
      navIndicatorFromX = navIndicatorOffsetFor(outgoingBtn.getBoundingClientRect(), navRect, indicatorWidth);
      navIndicatorToX = navIndicatorOffsetFor(incomingBtn.getBoundingClientRect(), navRect, indicatorWidth);

      incomingView.classList.add("view-dragging");
      incomingView.style.transition = "none";
      // Explicit pixel width/top pins, not left-to-imply-them-every-frame
      // from `.view-dragging`'s own CSS alone (style.css). `width` and
      // `topOffset` here are this view's PRE-drag measurements — taken
      // while it was still a plain in-flow child of `.app`, i.e. its
      // normal resting geometry — and `.view-dragging`'s `left/right:
      // var(--app-h-pad)` was specifically chosen (see that rule's own
      // comment) to resolve to that same width, so pinning it explicitly
      // doesn't change anything visually; it just means an engine that
      // hasn't fully settled this element's layout before the next
      // transform-only frame lands (it was `display:none` a moment ago,
      // and it's about to be translated every frame via a compositor-only
      // property) reads a number instead of re-deriving it on every recalc
      // — `.discover-grid`'s own `auto-fill` column count is the most
      // exposed to that derivation transiently disagreeing with the real
      // resting width mid-drag. `top` has no CSS equivalent at all (see
      // topOffset's own comment above) — this is its only source.
      incomingView.style.width = `${width}px`;
      incomingView.style.top = `${topOffset}px`;
      // No entrance is armed here, and that is the point: un-hiding this pane
      // is what used to start one, mid-gesture, on the frame the gesture is
      // judged by. A first-visit flourish is armed on ARRIVAL instead (see
      // finishSettle) — standing still, after the slide, where it both costs
      // nothing to the drag and reads better anyway. A cancelled swipe arms
      // nothing at all, so the view keeps its unspent first impression.
      incomingView.hidden = false;
      incomingView.style.transform = `translate3d(${direction === -1 ? paneOffset : -paneOffset}px, 0, 0)`;
    }

    outgoingView.classList.add("view-dragging");
    outgoingView.style.transition = "none";
    outgoingView.style.width = `${width}px`; // see incomingView's own width/top comment just above
    outgoingView.style.top = `${topOffset}px`;
    el("nav-indicator").style.transition = "none";
    // Appended last, in the same synchronous block that started the drag, so
    // no frame is ever painted without it — see its own comment above for why
    // it is no longer appended at the point it is created.
    appEl.appendChild(scrollAnchorSpacer);
    setTabSwipeActive(true);
  }

  function updateIndicatorForDrag(progress) {
    if (!incomingBtn) return;
    const indicator = el("nav-indicator");
    if (!indicator) return;
    indicator.style.transform = `translateX(${navIndicatorFromX + (navIndicatorToX - navIndicatorFromX) * progress}px)`;
  }

  function onTabSwipeMove(e) {
    if (!outgoingView) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axis) {
      // A stricter ratio than a plain |dx| > |dy| (see initJournalSwipe's
      // own 6px version above) — this gesture spans the whole screen and
      // preempts native scrolling the instant it locks, so it deliberately
      // demands a clearly-more-horizontal-than-vertical drag before
      // committing to that, rather than a bare majority.
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
      if (axis === "x") armDrag(dx);
    }
    if (axis !== "x") return; // a vertical scroll — let the page handle it natively, don't fight it
    e.preventDefault();

    latestDx = dx;
    if (dragFrameId == null) dragFrameId = requestAnimationFrame(applyDragFrame);
  }

  function applyDragFrame() {
    dragFrameId = null;
    if (!outgoingView) return; // the drag may have already settled by the time this frame's callback runs
    // The target tab (if any) was picked once, at lock time, based on the
    // drag's direction at that instant — clamped here so a finger that
    // reverses mid-drag can only ease back toward 0, never past it into the
    // opposite direction, which is the one side nothing was ever armed for
    // (it would drag the outgoing view away from a target that isn't there).
    const boundedDx = direction === -1 ? Math.min(latestDx, 0) : Math.max(latestDx, 0);
    const resisted = incomingView ? boundedDx : boundedDx * TAB_SWIPE_EDGE_RESIST; // rubber-band when there's nowhere to go
    currentOffset = resisted;
    outgoingView.style.transform = `translate3d(${resisted}px, 0, 0)`;
    if (incomingView) {
      const offset = direction === -1 ? paneOffset : -paneOffset;
      incomingView.style.transform = `translate3d(${offset + resisted}px, 0, 0)`;
      updateIndicatorForDrag(Math.min(Math.abs(resisted) / width, 1));
    }
  }

  function resetSwipeState() {
    outgoingView = null;
    incomingView = null;
    outgoingBtn = null;
    incomingBtn = null;
    pendingTargetView = null;
    axis = null;
  }

  function settleTabSwipe(commit) {
    window.removeEventListener("pointermove", onTabSwipeMove);
    window.removeEventListener("pointerup", onTabSwipeUp);
    window.removeEventListener("pointercancel", onTabSwipeCancel);
    // A frame requested by the last pointermove(s) before release can still
    // be pending. Cancelling it (so it can't fire LATER and stomp the
    // settle transform below with a stale mid-drag position) is only half
    // of what's needed — applyDragFrame() must also run RIGHT NOW,
    // synchronously, because it may never have run at all yet for this
    // gesture: on a fast flick (press, short move, release, all within a
    // single ~16ms frame — a completely normal way to swipe on a real
    // phone, and exactly what TAB_SWIPE_COMMIT_VELOCITY exists to detect),
    // pointerup can fire before the browser ever gets to paint the ONE
    // rAF frame onTabSwipeMove scheduled. outgoingView's transform is only
    // ever written inside that frame — never anywhere else — so without
    // this, it stays at its untouched, untransformed resting position (as
    // if the finger never moved) right up to the moment the code below
    // starts a transition FROM "wherever it currently is" TO its settle
    // target. Transitioning from that stale, wrong start position is
    // exactly what put the outgoing and incoming panes on top of each
    // other mid-snap — the "destination page sticks to the current tab"
    // bug. Flushing here guarantees the settle transition always starts
    // from the pane's real, current, correctly-offset visual position.
    if (dragFrameId != null) {
      cancelAnimationFrame(dragFrameId);
      dragFrameId = null;
      applyDragFrame();
    }

    if (axis !== "x" || !outgoingView) {
      resetSwipeState();
      return;
    }

    const view = outgoingView;
    const incoming = incomingView;
    const targetView = pendingTargetView;
    const willCommit = commit && !!incoming;

    // Forces the browser to actually commit/paint the transform applyDragFrame()
    // just wrote (with transition: none) as a real, observed "before" state,
    // before the transition-enabling write below changes transition AND
    // transform again. Without this, both writes land in the same
    // synchronous script with no rendering opportunity between them and get
    // coalesced into one style recalculation — the transition then has no
    // distinct prior value to interpolate from and can start from the
    // pane's stale pre-drag position instead of where it actually is, which
    // is what let the outgoing and incoming panes visibly overlap mid-snap
    // (this was reproducible even with applyDragFrame() above in place,
    // confirmed by forcing an artificially long settle duration and
    // screenshotting mid-transition). offsetHeight (not getBoundingClientRect)
    // since only the layout-flush side effect is wanted, not its value.
    void view.offsetHeight;
    if (incoming) void incoming.offsetHeight;

    // Scaled to how far the pane actually has left to travel — see
    // TAB_SWIPE_SETTLE_MS_MAX/_MIN's own comment for why (constant
    // velocity, not constant duration). targetOffset/currentOffset are
    // both outgoingView's own coordinate space (0 = resting, ±paneOffset =
    // fully off-screen, gap included); incoming always mirrors it at a
    // constant `paneOffset` separation, so this one distance covers both
    // panes. Denominator is still plain `width` (not paneOffset) — this is
    // scaling against the same screen-relative sense of "distance" the
    // commit decision itself uses, not the gap-inflated pane geometry;
    // Math.min below already clamps the result regardless.
    const targetOffset = willCommit ? (direction === -1 ? -paneOffset : paneOffset) : 0;
    const remaining = Math.abs(targetOffset - currentOffset);
    const settleMs = Math.max(TAB_SWIPE_SETTLE_MS_MIN, Math.min(TAB_SWIPE_SETTLE_MS_MAX, TAB_SWIPE_SETTLE_MS_MAX * (remaining / width)));

    view.style.transition = `transform ${settleMs}ms var(--ease)`;
    view.style.transform = willCommit ? `translate3d(${direction === -1 ? -paneOffset : paneOffset}px, 0, 0)` : "translate3d(0, 0, 0)";
    if (incoming) {
      incoming.style.transition = `transform ${settleMs}ms var(--ease)`;
      incoming.style.transform = willCommit ? "translate3d(0, 0, 0)" : `translate3d(${direction === -1 ? paneOffset : -paneOffset}px, 0, 0)`;
    }
    // Explicitly driven to the same duration/easing as the view slide above,
    // to the exact cached target position — not cleared to "" here. Clearing
    // it fell back to .nav-indicator's own CSS default (transform 0.4s),
    // which visibly disagreed with the view's settle duration: on a commit
    // the pill would still be catching up to its final spot well after the
    // view had already finished sliding (updateNavChrome() below only fires
    // once finishSettle's transitionend/timeout resolves), reading as a
    // stray second "snap" tacked onto the end of the gesture.
    if (incoming) {
      const indicator = el("nav-indicator");
      indicator.style.transition = `transform ${settleMs}ms var(--ease)`;
      indicator.style.transform = `translateX(${willCommit ? navIndicatorToX : navIndicatorFromX}px)`;
    }

    let finished = false;
    const finishSettle = () => {
      if (finished) return; // the real transitionend and the safety-net timeout below race — only the first should act
      finished = true;
      [view, incoming].forEach((v) => {
        if (!v) return;
        v.classList.remove("view-dragging");
        v.style.transition = "";
        v.style.transform = "";
        v.style.width = ""; // clears the drag-start width/top pins (armDrag) — back to normal in-flow sizing/position
        v.style.top = "";
      });
      if (scrollAnchorSpacer) {
        scrollAnchorSpacer.remove();
        scrollAnchorSpacer = null;
      }
      if (willCommit) {
        // Arrival, not departure — see armDrag's own note where the pane is
        // un-hidden. switchView's skipTransition path re-applies the same
        // state idempotently and calls playViewEntrance itself, which is
        // already a no-op for a view that has entered before.
        switchView(targetView, { skipTransition: true });
      } else if (incoming) {
        incoming.hidden = true;
      }
      // Hand the indicator back to its normal CSS-driven transition now that
      // it's already sitting at the correct resting spot (either the synced
      // settle above, or updateNavIndicator() inside switchView's
      // updateNavChrome() call just above) — a future plain tap should ease
      // on the component's own default timing, not this gesture's.
      el("nav-indicator").style.transition = "";
      // After the DOM/style cleanup above, not before — a deferred
      // mid-drag re-render (see progress.js's runOrDeferDuringSwipe) flushes
      // synchronously the instant this flips false, so anything still
      // mid-cleanup at that point would have its DOM mutated out from under
      // it.
      setTabSwipeActive(false);
    };

    // transitionend, not a duration-matched setTimeout alone — fires on the
    // exact frame the slide visually finishes rather than an approximation
    // that can drift a few ms from real main-thread scheduling, which is
    // exactly what reads as "snaps into place a beat early/late." Also
    // correctly tracks prefers-reduced-motion for free: the app's global
    // `transition-duration: 0.01ms !important` override still fires this
    // event, just almost immediately, whereas a fixed setTimeout would keep
    // waiting out its full nominal duration regardless.
    // e.target/propertyName filtered — this listener sits directly on the
    // view element, and transition events bubble, so a completely unrelated
    // DESCENDANT finishing its OWN transform transition (a macro bar filling
    // in, say) must not be mistaken for this view's own slide finishing.
    // {once: true} is deliberately NOT used here: it would remove the
    // listener on the FIRST transitionend received regardless of whether
    // the filter above matched, which could consume it on a bubbled
    // descendant event and leave nothing listening for the real one.
    const pending = new Set([view, incoming].filter(Boolean));
    pending.forEach((v) => {
      const onTransitionEnd = (e) => {
        if (e.target !== v || e.propertyName !== "transform") return;
        v.removeEventListener("transitionend", onTransitionEnd);
        pending.delete(v);
        if (pending.size === 0) finishSettle();
      };
      v.addEventListener("transitionend", onTransitionEnd);
    });
    // Safety net only — transitionend not firing at all (element removed,
    // interrupted by something outside this gesture's control, etc.) must
    // never permanently strand the drag's cleanup.
    setTimeout(finishSettle, settleMs + 150);

    resetSwipeState();
  }

  function onTabSwipeUp(e) {
    if (axis !== "x" || !outgoingView) {
      settleTabSwipe(false);
      return;
    }
    // Bounded the same way onTabSwipeMove clamps the live visual drag — a
    // flick that reverses right at release should be judged on how far/fast
    // it actually traveled in the locked direction (what's on screen),
    // not the raw signed delta, which a late reversal could otherwise
    // inflate into a false commit.
    const dx = e.clientX - startX;
    const boundedDx = direction === -1 ? Math.min(dx, 0) : Math.max(dx, 0);
    const elapsed = Math.max(performance.now() - startTime, 1);
    const velocity = Math.abs(boundedDx) / elapsed;
    const commitDistance = Math.min(width * TAB_SWIPE_COMMIT_FRACTION, TAB_SWIPE_COMMIT_PX_MAX);
    const traveled = Math.abs(boundedDx);
    const commit = traveled > commitDistance || (traveled > TAB_SWIPE_COMMIT_MIN_FLICK_PX && velocity > TAB_SWIPE_COMMIT_VELOCITY);
    settleTabSwipe(commit);
  }

  function onTabSwipeCancel() {
    settleTabSwipe(false);
  }
}

// ---------------------------------------------------------------------------
// Today's Journal ordering. Newest-first, always — there is no filter or sort
// control any more (see index.html's own comment where that row used to sit).
// A pure display-order choice over state.logs, never a separate fetch; the
// day-part dividers ui.js draws between the cards label whatever order they
// are handed rather than imposing one, so this stays the single place the
// journal's order is decided.
// ---------------------------------------------------------------------------
function journalEntriesFor(logs) {
  return [...logs].sort((a, b) => new Date(b.logged_at) - new Date(a.logged_at));
}

// ---------------------------------------------------------------------------
// Save-favorite choice sheet — the meal/product pick for the log-list
// bookmark action above (pendingFavoriteLog set there), also reused directly
// by the manual-entry sheet's creatingSavedMealType flow. Returns whether it
// actually succeeded so a caller that owns its own sheet/form (like that one)
// can decide whether to close it — never close-on-failure, same as every
// other form in this app: a failed save must leave the form open with the
// user's input intact, not silently discard it behind a toast.
// ---------------------------------------------------------------------------
async function saveFavoriteAs(type) {
  const log = pendingFavoriteLog;
  if (!log) return false;
  closeSheet("save-favorite-choice-sheet");
  // Perf audit Sprint 3 (NET-1) — this turns a logged entry into a reusable
  // saved meal, and the breakdown is the most valuable part of what carries
  // over: a saved meal that kept only its totals can never be rescaled per
  // ingredient again. GET /logs no longer sends it, and unlike the edit sheet
  // there is no earlier open to have prefetched it, so this genuinely has to
  // wait. It is one small GET behind a deliberate, already-confirmed action,
  // and a failure leaves `ingredients` undefined — exactly the totals-only
  // meal that would have been created before this line existed.
  await hydrateLogIngredients(log);
  try {
    const created = await api.saveMeal({
      name: log.food_name,
      weight_g: log.weight_g,
      calories: log.calories,
      protein: log.protein,
      carbs: log.carbs,
      fats: log.fats,
      fiber: log.fiber,
      ingredients: log.ingredients || undefined,
      type,
    });
    // Phase 4: carry this log's scan photo onto the meal it just became, so
    // the Pantry card shows the real food rather than its macro mark. A no-op
    // for a log that never had one (manual entry, describe, barcode) — see
    // savedMealPhotos.js. Awaited before the re-render below so the new card
    // paints with its photo on the first frame rather than popping in after.
    if (created?.id) await attachPhotoFromLog(created.id, log.id);
    await reloadSavedMeals();
    showToast(t("toast.savedAsFavorite"), "success");
    return true;
  } catch (err) {
    showToast(err.message || t("toast.couldNotSaveFavorite"), "error");
    return false;
  } finally {
    pendingFavoriteLog = null;
  }
}

el("save-favorite-as-meal-btn").addEventListener("click", () => saveFavoriteAs("meal"));
el("save-favorite-as-product-btn").addEventListener("click", () => saveFavoriteAs("product"));

// ---------------------------------------------------------------------------
// Day detail sheet (Daily History → tap a day) — shows that day's individual
// entries; edit/delete work exactly like today's log list above (edits and
// deletes are never date-locked), and "+ Add" opens the manual sheet
// pre-targeted at this date to backdate something the user forgot.
// ---------------------------------------------------------------------------
function openDayDetailSheet(day) {
  dayDetailDate = day.date;
  el("day-detail-title").textContent = formatShortDate(day.date);
  const dayLogs = state.logs.filter((l) => l.log_date === day.date);
  renderDayDetailList(dayLogs);
  renderDayDetailTotals(dayLogs);
  openSheet("day-detail-sheet");
}

el("day-detail-add-btn").addEventListener("click", () => {
  if (!dayDetailDate) return;
  // Only actually locked if dayDetailDate resolves to today (Daily History
  // can be opened for today too) — a genuinely backdated past day is never
  // affected by the lock, exactly like the backend's own rule.
  if (blockIfDayLocked(dayDetailDate)) return;
  openManualSheet(null, dayDetailDate);
});

// "+ From Saved" — the same instant-log convenience the main Saved tab
// already offers for today, extended to whichever historical day the
// day-detail sheet is currently showing. Reuses submitNewLog (POST /logs
// with an explicit log_date) rather than the fast POST /meals/{id}/log path
// logSavedMealOptimistic calls elsewhere: that endpoint always writes to
// *today* server-side (backend/routers/meals.py::log_saved_meal has no
// log_date param at all) and would need its own backdating support to be
// reusable here, whereas POST /logs already validates + backdates correctly
// for every other entry point (manual, Smart Tools) — no backend change
// needed, just building the same payload shape those already do.
el("day-detail-saved-btn").addEventListener("click", () => {
  if (!dayDetailDate) return;
  if (blockIfDayLocked(dayDetailDate)) return;
  el("day-detail-saved-title").textContent = t("dayDetail.savedPickerTitle", { date: formatShortDate(dayDetailDate) });
  el("day-detail-saved-date-pill-text").textContent = t("dayDetail.addingToDate", { date: formatShortDate(dayDetailDate) });
  renderDaySavedPickerList(allSavedMealsSorted());
  openSheet("day-detail-saved-sheet");
});

el("day-detail-saved-list").addEventListener("click", (e) => {
  const item = e.target.closest(".log-item");
  if (!item || !dayDetailDate) return;
  const meal = state.savedMeals.find((m) => m.id === item.dataset.id);
  if (!meal) return;
  const targetDate = dayDetailDate;
  const servings = meal.servings > 0 ? meal.servings : 1;
  // Same one-serving scaling as the plain Saved tab's "log-saved" handler
  // below (a multi-serving recipe logs one portion, not the whole batch) —
  // duplicated rather than shared since that handler's payload also carries
  // today-specific side effects (loggedFoodToastMessage's reward-toast
  // check) this backdated path deliberately skips in favor of the date
  // confirmation toast below.
  const payload =
    servings > 1
      ? {
          food_name: meal.name,
          weight_g: roundTo1(meal.weight_g / servings),
          calories: Math.round(meal.calories / servings),
          protein: roundTo1(meal.protein / servings),
          carbs: roundTo1(meal.carbs / servings),
          fats: roundTo1(meal.fats / servings),
          fiber: roundTo1((meal.fiber || 0) / servings),
          source: "saved_meal",
          log_date: targetDate,
        }
      : {
          food_name: meal.name,
          weight_g: meal.weight_g,
          calories: meal.calories,
          protein: meal.protein,
          carbs: meal.carbs,
          fats: meal.fats,
          fiber: meal.fiber,
          sugar: meal.sugar,
          sodium: meal.sodium,
          ingredients: meal.ingredients,
          source: "saved_meal",
          log_date: targetDate,
        };
  closeSheet("day-detail-saved-sheet");
  vibrate(12);
  showToast(t("dayDetail.loggedToDate", { date: formatShortDate(targetDate) }), "success");
  submitNewLog(payload);
});

el("day-detail-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  // domKey (the <li>'s data-id) can be a stable _domKey rather than the
  // log's current real id — see renderDayDetailList's own getId comment in
  // ui.js. Must resolve back through the actual log object (same
  // findLogByDomKey helper the Today's Journal list above uses, for the
  // exact same reason) before touching state.logs or the API: filtering/
  // calling by domKey directly silently no-ops on a backdated item that's
  // already been reconciled to its real server id (edit opens nothing,
  // delete's optimistic removeNow() fails to filter it out of state.logs
  // and the API call 500s on a non-UUID id).
  const domKey = btn.closest(".log-item").dataset.id;
  const log = findLogByDomKey(domKey);
  if (!log) return;

  if (btn.dataset.action === "edit") {
    openManualSheet(log);
  } else if (btn.dataset.action === "delete") {
    await animateItemRemoval("day-detail-list", domKey);
    vibrate(10);
    // Snapshot taken here, after the animation await — not before it — so a
    // second rapid delete of a different item that completes its own
    // removeNow() during this item's animation delay isn't erased if this
    // item's own delete gets undone later (see deleteJournalEntry's own
    // comment on this same race in the Today's Journal list above).
    const previousLogs = state.logs;
    deleteWithUndo({
      removeNow: () => {
        state.logs = state.logs.filter((l) => l.id !== log.id);
        render(); // syncPet inside gives the meters/mood the calories back
        PetHud.pulseUndo({ kind: "feed", food: log.food_name });
      },
      restore: () => {
        state.logs = previousLogs;
        render();
      },
      callDelete: () => api.deleteLog(log.id),
      removedToastKey: "toast.removed",
      revertToastKey: "toast.couldNotDeleteEntryRestored",
    });
  }
});

// ---------------------------------------------------------------------------
// End Day — shows the day's recap, then locks it: POST /day/end sets
// day_ended_date to today (backend/routers/day.py), which blocks *new*
// logging for today (see the 409 responses handled by the existing
// optimistic-insert rollback paths above) until real local midnight passes
// and a new date naturally begins. Nothing is deleted or reset — every log
// made today stays visible, and editing/deleting an existing entry is still
// allowed — this only stops *adding more*.
// ---------------------------------------------------------------------------
el("end-day-btn").addEventListener("click", () => {
  if (!state.targets) return;
  const totals = computeDailyTotals(todaysLogs(state.logs));
  const targets = state.targets;

  el("end-day-calories").textContent = `${Math.round(totals.calories).toLocaleString()} / ${Math.round(targets.daily_calories).toLocaleString()}`;
  el("end-day-protein").textContent = `${Math.round(totals.protein)} / ${Math.round(targets.daily_protein)}g`;
  el("end-day-carbs").textContent = `${Math.round(totals.carbs)} / ${Math.round(targets.daily_carbs)}g`;
  el("end-day-fats").textContent = `${Math.round(totals.fats)} / ${Math.round(targets.daily_fats)}g`;
  el("end-day-fiber").textContent = `${Math.round(totals.fiber)} / ${Math.round(targets.daily_fiber)}g`;
  el("end-day-water").textContent = `${state.water.total_ml.toLocaleString()} / ${state.water.target_ml.toLocaleString()} ml`;

  // Same humanized status logic as the dashboard's own banner (coach.js) —
  // the recap should agree with what they already saw all day, not invent a
  // second opinion.
  const status = getCalorieStatus(totals, targets);
  setStatusBannerTone(
    el("end-day-message-wrap"),
    el("end-day-message-icon"),
    el("end-day-message"),
    status.tone,
    status.icon,
    status.text,
  );

  openSheet("end-day-sheet");
});

el("end-day-done-btn").addEventListener("click", async () => {
  const btn = el("end-day-done-btn");
  btn.disabled = true;
  try {
    // Ending the day changes nothing about today's totals (no boundary jump
    // anymore) — logs/water need no re-fetch, only the ended flag changes,
    // which render() picks up as the locked banner.
    state.dayState = await api.endDay();
    render();
    renderDayHeader();
    closeSheet("end-day-sheet");
    showToast(t("endDay.startedToast"), "success");
  } catch (err) {
    showToast(err.message || t("endDay.couldNotEnd"), "error");
  } finally {
    btn.disabled = false;
  }
});

// Reopen Day — no confirmation sheet (see reopen_day's own docstring in
// backend/routers/day.py for why: unlike ending, it's trivially reversible).
// `btn.disabled` both prevents a double-submit from a rapid double-tap and,
// since the button is swapped for "End day" the instant state.dayState
// updates (syncEndDayButton, called from render()), naturally can't overlap
// with a fresh end_day request either — the two actions can never race each
// other because only one of the two buttons is ever in the DOM as visible at
// a time.
el("reopen-day-btn").addEventListener("click", async () => {
  const btn = el("reopen-day-btn");
  if (btn.disabled || !state.targets) return;
  btn.disabled = true;
  try {
    state.dayState = await api.reopenDay();
    render();
    showToast(t("endDay.reopenedToast"), "success");
  } catch (err) {
    showToast(err.message || t("endDay.couldNotReopen"), "error");
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Saved meals list — instant log / delete
// ---------------------------------------------------------------------------
async function reloadSavedMeals() {
  state.savedMeals = await api.listSavedMeals();
  renderPantry();
  // Called after favoriting a new meal from submitNewLog — a brand-new
  // candidate the Suggestions card's food ranking should be able to pick up
  // immediately, not just after the next Progress-tab visit.
  setSuggestionsContext({ savedMeals: state.savedMeals });
}

// Saved Meals is now strictly Meals/Products — reusable nutrition templates,
// managed with plain edit/delete like any other list. Recent Scans (photo
// history) used to have a third pill here sharing this section with a
// completely different data source (local IndexedDB photos, not
// state.savedMeals); it's moved out entirely and merged into Today's
// Journal on the dashboard instead (see renderJournal/getScanThumbnailUrl),
// where a scan photo actually belongs next to the log it documents rather
// than sitting in a separate gallery beside meal *templates*.
// Additive filter chips (see index.html's own comment on #saved-filter-chips
// for why these replaced the exclusive pill tabs). Deliberately NOT
// wirePillTabs — that helper implements single-selection with an `.active`
// class, which is the exact behaviour being removed here. These are
// independent toggle buttons carrying their own aria-pressed state.
el("saved-filter-chips").addEventListener("click", (e) => {
  const chip = e.target.closest("button[data-filter]");
  if (!chip) return;
  const key = chip.dataset.filter;
  if (state.savedFilters.has(key)) state.savedFilters.delete(key);
  else state.savedFilters.add(key);
  vibrate(8);
  renderPantry();
});

function syncFilterChips() {
  el("saved-filter-chips")
    .querySelectorAll("button[data-filter]")
    .forEach((chip) => {
      const on = state.savedFilters.has(chip.dataset.filter);
      chip.setAttribute("aria-pressed", String(on));
      chip.classList.toggle("is-on", on);
    });
}

// One entry point for the whole Saved list, so every caller that re-renders it
// (a favourite added, a meal deleted, a language switch, a chip toggled) stays
// a single call and none of them need to know how many kinds of item exist.
function renderPantry() {
  // Skipped outright while the Saved view is off-screen. render() fires on
  // every log, water entry and optimistic reconcile, and this is not a cheap
  // no-op when it does: it re-derives the whole item list (walking the log
  // window, sorting every saved meal, banding them, running the monthly
  // rotation across the entire tally) and then diffs ~60 rows — measured at
  // ~6ms with a realistic library, spent producing pixels nobody can see
  // because the user is on the Dashboard.
  // Safe because switchView()'s applyChange — the only place any view is ever
  // revealed, including the swipe commit — repaints the Pantry UNCONDITIONALLY
  // on entry. That was deliberately chosen over a dirty flag: a flag is only
  // correct while every mutation happens to route through render(), which is
  // true today and is exactly the kind of invariant that rots silently. (It
  // did: an early version of this guard left a stale count on screen.) One
  // ~6ms repaint per tab entry is not worth defending against; ~6ms per log,
  // painting a hidden view, is what this actually removes.
  if (el("view-saved").hidden) return;
  syncFilterChips();
  renderPantryList(pantryItems(), { emptyTextKey: pantryEmptyTextKey() });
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
  try {
    state.customFoods = await api.listCustomFoods();
    state.customFoodsLoaded = true;
  } catch (err) {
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
  const servings = meal.servings > 1 ? meal.servings : 0;
  const oneServing = servings
    ? {
        food_name: meal.name,
        weight_g: roundTo1(meal.weight_g / servings),
        calories: Math.round(meal.calories / servings),
        protein: roundTo1(meal.protein / servings),
        carbs: roundTo1(meal.carbs / servings),
        fats: roundTo1(meal.fats / servings),
        fiber: roundTo1((meal.fiber || 0) / servings),
        source: "saved_meal",
        // This branch scales the recipe client-side and posts an ordinary log
        // rather than using POST /meals/{id}/log, so the link the other branch
        // gets for free has to be sent explicitly here.
        saved_meal_id: meal.id,
      }
    : null;

  // The ONE place a saved item's use is recorded (see savedMealStats.js).
  // BEFORE the log call, not after: recordSavedMealUse mutates its in-memory
  // mirror synchronously, and the log call synchronously reaches
  // insertOptimisticLog -> render() -> renderPantry(). Recording afterwards
  // would paint that render with the old count and leave nothing to repaint it.
  // Fire-and-forget on the IndexedDB write itself: the tally is a presentation
  // detail and must never delay the log the user actually asked for.
  // Known, accepted: a write that hard-fails and rolls back (not the offline
  // queue, which still lands) leaves the tally one ahead until the next
  // reload. Distinguishing the two would mean threading a result through
  // submitNewLog for a cosmetic counter, which is not worth it.
  const loggedAt = new Date();
  recordSavedMealUse(meal.id, loggedAt);

  const logPromise = oneServing ? submitNewLog(oneServing) : logSavedMealOptimistic(meal);

  showToast(loggedFoodToastMessage(oneServing || meal), "success", {
    // common.undoAction, not common.undo: the latter reads "Anulează ștergerea"
    // ("cancel the deletion") in Romanian, which is right for deleteWithUndo
    // and nonsense on a toast that just said something was logged.
    label: t("common.undoAction"),
    onClick: () => undoLoggedItem(logPromise, meal.id, loggedAt),
  });

  return Math.round((oneServing || meal).calories);
}

async function undoLoggedItem(logPromise, mealId, loggedAt) {
  // Rolled back before the network work below, and unconditionally: an
  // accidental tap must not leave a permanent +1 behind, and the tally is
  // local so there is nothing to fail. Uses the SAME timestamp the increment
  // used, so the right day-part bucket is decremented even if the user sat on
  // the toast across a boundary (a 16:59 tap undone at 17:01).
  unrecordSavedMealUse(mealId, loggedAt);

  // The toast can be tapped before the write has come back, so wait for the
  // real row rather than racing it. Both paths resolve to the saved log, or to
  // undefined when the write failed, rolled back, or was queued offline — in
  // every one of those cases there is nothing on the server to undo and the
  // optimistic row has already been dealt with by the write path itself.
  const saved = await logPromise;
  if (!saved?.id) {
    // The write never landed (failed, rolled back, or queued offline) so there
    // is no server row to delete — but the tally was already decremented
    // above, so the list still needs repainting to show the count back down.
    renderPantry();
    return;
  }

  const previousLogs = state.logs;
  state.logs = state.logs.filter((l) => l.id !== saved.id);
  render();
  vibrate(10);
  try {
    await api.deleteLog(saved.id);
  } catch (err) {
    state.logs = previousLogs;
    render();
    showToast(err.message || t("toast.couldNotUndoLog"), "error");
  }
}

// The Pantry's answer to "what did my tap just do?" — a +kcal chip that lifts
// off the card and fades (.pantry-pop, style.css, which carries the full
// reasoning for why this is an appended element and not a class).
//
// Called AFTER the log, not before: logging renders synchronously all the way
// through renderPantry(), and reconcileList rewrites each row's className on
// the way past. Appending afterwards puts the chip on the settled card, where
// only a genuine markup change could disturb it — and between the optimistic
// insert and its reconcile there is none.
// Slightly longer than .pantry-pop's own 1.25s, so it only ever fires for a
// chip whose animationend genuinely never arrived. Keep the two in step.
const PANTRY_POP_CLEANUP_MS = 2000;

function popPantryCard(card, calories) {
  const pop = document.createElement("span");
  pop.className = "pantry-pop";
  pop.setAttribute("aria-hidden", "true"); // the toast already announces the log
  pop.textContent = t("saved.logPop", { calories });
  // Any chip still in flight on this card is a previous tap's; drop it rather
  // than stacking two at the same coordinates.
  card.querySelectorAll(".pantry-pop").forEach((old) => old.remove());
  card.appendChild(pop);

  // animationend is the normal path, and a timer is the backstop — not
  // defensiveness, a case that was reproduced: tap a card and immediately
  // leave (lock the phone, switch apps, or just switch to another tab, which
  // puts #view-saved at display:none). The animation freezes at currentTime 0
  // and still reports playState "running", so animationend never fires and the
  // chip stays in the DOM for the rest of the session — invisible, since the
  // base style is opacity 0, but one orphan node per tap. Same belt-and-braces
  // shape as playOneShot's own FALLBACK_CLEANUP_MS further down this file.
  const remove = () => {
    clearTimeout(timer);
    pop.remove();
  };
  const timer = setTimeout(remove, PANTRY_POP_CLEANUP_MS);
  pop.addEventListener("animationend", remove, { once: true });
}

el("saved-meals-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const card = btn.closest(".pantry-card");
  if (!card) return;
  const id = card.dataset.id;
  const action = btn.dataset.action;

  if (action === "pantry-more") return openPantryItemSheet(card.classList.contains("is-custom") ? "custom" : "meal", id);

  if (action === "log-saved") {
    const meal = state.savedMeals.find((m) => m.id === id);
    if (!meal) return;
    const logged = logSavedItemWithUndo(meal);
    // null means nothing was logged (the day is ended) — the user gets that
    // explanation from blockIfDayLocked's own toast, and celebrating a log
    // that did not happen would contradict it.
    if (logged !== null) popPantryCard(card, logged);
    return;
  }

  if (action === "edit-custom") {
    // A custom food is a per-100g reference value, not something you can log —
    // so its card's primary tap opens the editor instead. See ui.js's
    // customFoodCardHtml.
    const food = state.customFoods.find((f) => f.id === id);
    if (food) openCustomFoodSheet(food);
  }
});

// ---------------------------------------------------------------------------
// Per-item overflow sheet (#pantry-item-sheet) — Edit / Delete for whichever
// card's "..." was tapped. One sheet for both kinds of item: the actions are
// the same two, only the target table and the copy differ.
// ---------------------------------------------------------------------------
let pantryItemTarget = null; // { kind: "meal" | "custom", id }

function openPantryItemSheet(kind, id) {
  const data =
    kind === "custom" ? state.customFoods.find((f) => f.id === id) : state.savedMeals.find((m) => m.id === id);
  if (!data) return;
  pantryItemTarget = { kind, id };
  vibrate(8);
  el("pantry-item-sheet-title").textContent = kind === "custom" ? data.display_name : data.name;
  el("pantry-item-sheet-sub").textContent = t(kind === "custom" ? "saved.itemSheetSubCustom" : "saved.itemSheetSubMeal");
  el("pantry-item-edit-desc").textContent = t(kind === "custom" ? "saved.editCustomDesc" : "saved.editMealDesc");
  el("pantry-item-delete-desc").textContent = t(kind === "custom" ? "saved.deleteCustomDesc" : "saved.deleteMealDesc");
  openSheet("pantry-item-sheet");
}

el("pantry-item-edit").addEventListener("click", () => {
  const target = pantryItemTarget;
  if (!target) return;
  closeSheet("pantry-item-sheet");
  if (target.kind === "custom") {
    const food = state.customFoods.find((f) => f.id === target.id);
    if (food) openCustomFoodSheet(food);
  } else {
    const meal = state.savedMeals.find((m) => m.id === target.id);
    if (meal) openManualSheet(null, null, meal);
  }
});

el("pantry-item-delete").addEventListener("click", async () => {
  const target = pantryItemTarget;
  if (!target) return;
  closeSheet("pantry-item-sheet");
  if (target.kind === "custom") {
    const food = state.customFoods.find((f) => f.id === target.id);
    if (food) await deleteCustomFood(food);
    return;
  }
  const meal = state.savedMeals.find((m) => m.id === target.id);
  if (meal) await deleteSavedMeal(target.id);
});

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
      state.savedMeals = previousSavedMeals;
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

// ---------------------------------------------------------------------------
// Recipe builder (Saved meals → "+ Recipe") — combines two or more existing
// saved meals/products into one new saved meal whose macros are the simple
// sum of its ingredients'. Reuses api.saveMeal() exactly as-is: a recipe's
// numbers are just a sum, the backend has no idea (or need to know) how
// they were derived, so this needed zero backend changes.
// ---------------------------------------------------------------------------
let recipeSelectedIds = new Set();

function recipeSelectedMeals() {
  return state.savedMeals.filter((m) => recipeSelectedIds.has(m.id));
}

function computeRecipeTotals(selected) {
  return selected.reduce(
    (acc, m) => ({
      weight_g: acc.weight_g + m.weight_g,
      calories: acc.calories + m.calories,
      protein: acc.protein + m.protein,
      carbs: acc.carbs + m.carbs,
      fats: acc.fats + m.fats,
      fiber: acc.fiber + (m.fiber || 0),
    }),
    { weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0 },
  );
}

// Requires 2+ ingredients, not just 1 — combining exactly one saved meal into
// a "new" one would just be a redundant copy of an existing favorite, not a
// recipe.
function updateRecipeState() {
  const selected = recipeSelectedMeals();
  const hasName = el("recipe-name").value.trim().length > 0;
  el("recipe-save-btn").disabled = selected.length < 2 || !hasName;
  el("recipe-preview").hidden = selected.length === 0;
  if (!selected.length) return;

  const totals = computeRecipeTotals(selected);
  el("recipe-preview-calories").textContent = Math.round(totals.calories).toLocaleString();
  el("recipe-preview-protein").textContent = `${Math.round(totals.protein)} g`;
  el("recipe-preview-carbs").textContent = `${Math.round(totals.carbs)} g`;
  el("recipe-preview-fats").textContent = `${Math.round(totals.fats)} g`;

  // "Per serving" is purely informational here — the stored recipe always
  // keeps the whole-batch numbers above as its source of truth (same as
  // every other saved meal); servings only changes how *logging* it behaves
  // later (see app.js's log-saved handler).
  const servings = Math.max(Number(el("recipe-servings").value) || 1, 1);
  el("recipe-preview-per-serving-row").hidden = servings <= 1;
  if (servings > 1) {
    el("recipe-preview-per-serving").textContent = `${Math.round(totals.calories / servings)} kcal`;
  }
}

el("new-recipe-btn").addEventListener("click", () => {
  recipeSelectedIds = new Set();
  el("recipe-name").value = "";
  el("recipe-servings").value = "1";
  renderRecipeIngredientList(state.savedMeals, recipeSelectedIds);
  updateRecipeState();
  openSheet("recipe-sheet");
});

el("recipe-ingredient-list").addEventListener("change", (e) => {
  const checkbox = e.target.closest("input[type='checkbox']");
  if (!checkbox) return;
  if (checkbox.checked) recipeSelectedIds.add(checkbox.dataset.id);
  else recipeSelectedIds.delete(checkbox.dataset.id);
  updateRecipeState();
});

el("recipe-name").addEventListener("input", updateRecipeState);
el("recipe-servings").addEventListener("input", updateRecipeState);

el("recipe-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const selected = recipeSelectedMeals();
  if (selected.length < 2) return;
  const totals = computeRecipeTotals(selected);
  const saveBtn = el("recipe-save-btn");
  saveBtn.disabled = true;
  try {
    await api.saveMeal({
      name: el("recipe-name").value.trim(),
      weight_g: Math.round(totals.weight_g),
      calories: Math.round(totals.calories),
      protein: roundTo1(totals.protein),
      carbs: roundTo1(totals.carbs),
      fats: roundTo1(totals.fats),
      fiber: roundTo1(totals.fiber),
      // Each combined saved meal becomes its own ingredient row on the new
      // recipe, rather than a single opaque aggregate — the breakdown is
      // already known (it's exactly the source meals being combined), so
      // this is free: no extra estimation needed.
      ingredients: selected.map((m) => ({
        food_name: m.name,
        weight_g: m.weight_g,
        calories: m.calories,
        protein: m.protein,
        carbs: m.carbs,
        fats: m.fats,
        fiber: m.fiber || 0,
      })),
      type: "meal",
      servings: Math.max(Number(el("recipe-servings").value) || 1, 1),
    });
    await reloadSavedMeals();
    closeSheet("recipe-sheet");
    showToast(t("recipe.savedToast"), "success");
  } catch (err) {
    showToast(err.message || t("recipe.couldNotSave"), "error");
  } finally {
    saveBtn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------
const MAX_WATER_ENTRY_ML = 5000; // matches WaterLogCreate's amount_ml le=5000 in backend/models.py
const MAX_DAILY_WATER_ML = 10000; // matches MAX_DAILY_WATER_ML in backend/routers/water.py

function addWaterOptimistic(amount) {
  if (state.water.total_ml + amount > MAX_DAILY_WATER_ML) {
    playWaterOverflowFeedback();
    showToast(t("toast.waterLimitReached", { max: MAX_DAILY_WATER_ML / 1000 }), "error");
    vibrate(12);
    return;
  }

  const tempId = makeTempId();
  const previousWater = state.water;

  state.water = {
    ...state.water,
    total_ml: state.water.total_ml + amount,
    entries: [{ id: tempId, amount_ml: amount, logged_at: new Date().toISOString() }, ...state.water.entries],
  };
  // Perf audit Sprint 4 (RND-1) — the canonical narrow render. Nothing but
  // state.water was touched three lines up, so the journal, the Pantry, the
  // food-name datalist, the day-detail sheet, the Progress rollup, the calorie
  // ring and the Suggestions card are all left exactly as they are.
  render(undefined, ["water"]);
  playWaterFeedback();
  PetHud.pulseHydrate(amount);
  showToast(t("toast.waterLogged", { amount: amount.toLocaleString() }), "success");
  vibrate(12);

  api
    .addWater(amount)
    .then((saved) => {
      state.water = { ...state.water, entries: state.water.entries.map((e) => (e.id === tempId ? saved : e)) };
      render(undefined, ["water"]); // reconciling the server's real row id — still water-only
    })
    .catch((err) => {
      if (isConnectivityError(err)) {
        enqueueWrite({ type: "addWater", payload: { amount }, tempId });
        setWaterEntryPending(tempId, true);
        showToast(t("toast.queuedOffline"), "default");
        updateQueueIndicator();
        return;
      }
      state.water = previousWater;
      render(undefined, ["water"]); // rollback restores state.water and nothing else
      // Quiet, for the same reason rollbackNewLog's is: the user is getting
      // an error toast, and Ollie must not still be "remembering" water that
      // never landed.
      PetHud.pulseUndo({ kind: "hydrate", amountMl: amount }, { quiet: true });
      // Backend 409s here are either "day ended" or the daily water cap (the
      // client already pre-checks the cap above, so reaching it server-side
      // only happens on a genuine race, e.g. another tab). Both have a
      // friendly, localized message already — state.dayState is what
      // disambiguates them, since the raw backend detail text is English-only.
      if (err.status === 409) {
        showToast(
          state.dayState?.ended ? t("day.loggingLockedToast") : t("toast.waterLimitReached", { max: MAX_DAILY_WATER_ML / 1000 }),
          "error",
        );
      } else {
        showToast(err.message || t("toast.couldNotLogWaterReverted"), "error");
      }
    });
}

el("water-add-btn").addEventListener("click", () => addWaterOptimistic(250));

el("water-quick-amounts").addEventListener("click", (e) => {
  const btn = e.target.closest(".quick-amount-btn");
  if (!btn) return;
  addWaterOptimistic(Number(btn.dataset.amount));
});

// ---------------------------------------------------------------------------
// Tap-to-expand macro rows — tapping a macro row's top area (protein/carbs/
// fats/fiber) reveals which of today's logged foods actually drove that
// number, instead of that breakdown only being visible in the Progress tab's
// "What's driving your calories" card. Each row's detail list is toggled
// independently and (re)populated fresh from state.logs every time it opens,
// so it can never show stale data from before the day's latest log.
// ---------------------------------------------------------------------------
function renderMacroRowDetail(macro) {
  const list = el(`${macro}-detail`);
  const items = computeMacroContributions(todaysLogs(state.logs), macro);
  if (!items.length) {
    list.innerHTML = `<li class="macro-row-detail-empty">${t("dashboard.macroDetailEmpty")}</li>`;
    return;
  }
  list.innerHTML = items
    .slice(0, 6)
    .map(
      (item) => `
      <li class="macro-row-detail-item">
        <span class="macro-row-detail-name">${escapeHtml(item.name)}</span>
        <span class="macro-row-detail-value mono">${Math.round(item.value)}g · ${Math.round(item.pct)}%</span>
      </li>
    `,
    )
    .join("");
}

document.querySelectorAll(".macro-row-top").forEach((top) => {
  const macro = top.closest(".macro-row").dataset.macro;
  const detail = el(`${macro}-detail`);
  const toggle = () => {
    const opening = detail.hidden;
    if (opening) renderMacroRowDetail(macro);
    detail.hidden = !opening;
    top.setAttribute("aria-expanded", String(opening));
  };
  top.addEventListener("click", toggle);
  top.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  });
});

el("water-custom-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = el("water-custom-amount");
  const amount = Math.round(Number(input.value));
  if (!amount || amount <= 0) {
    showToast(t("toast.enterAmountGreaterThanZero"), "error");
    return;
  }
  if (amount > MAX_WATER_ENTRY_ML) {
    showToast(t("toast.maxAmountPerEntry", { max: MAX_WATER_ENTRY_ML.toLocaleString() }), "error");
    return;
  }
  input.value = "";
  addWaterOptimistic(amount);
});

// Retriggers a one-shot CSS animation class on `el` (forced-reflow trick —
// removing then re-adding the same class in one tick wouldn't otherwise
// restart it) and, critically, removes the class again once every animation
// it triggered (including on ::before/::after pseudo-elements, via
// getAnimations({subtree:true})) has actually finished playing.
//
// That removal is the fix for a real bug: every one-shot water effect below
// used to leave its trigger class sitting on the element forever after the
// animation played once. CSS animations don't just "stay finished" when their
// element is later removed from the render tree (e.g. switchView() hiding
// #view-dashboard via the `hidden` attribute, i.e. display:none) — they reset
// and replay from 0% the next time that element re-enters the tree. So
// switching to Progress/Saved and back to Dashboard was silently replaying
// whatever water animation had last fired (bump/splash/droplet, or even the
// overflow spill), reading exactly like "the app thinks I just added water"
// even though nothing happened. Stripping the class back off once its
// animation genuinely completes means there's nothing left for a later
// display:none/block cycle to replay.
//
// getAnimations() (not a fixed setTimeout) is deliberate: it stays correct
// automatically no matter how the CSS durations above are tuned, and it
// naturally respects the prefers-reduced-motion override (near-zero
// durations still resolve `finished` quickly, so cleanup still happens).
// The per-element generation counter guards against a rapid second trigger
// on the same element racing the first trigger's cleanup and stripping the
// class out from under it.
// FALLBACK_CLEANUP_MS comfortably covers the longest animation chain any
// caller below actually uses (the overflow/pour puddle-land sequence tops
// out around 1.3s) — only ever used on a browser old enough to lack
// getAnimations(), as a safety net so the class still can't get stuck.
const FALLBACK_CLEANUP_MS = 1500;

function playOneShot(target, className) {
  target._animGen = (target._animGen || 0) + 1;
  const gen = target._animGen;
  target.classList.remove(className);
  void target.offsetWidth;
  target.classList.add(className);

  if (typeof target.getAnimations !== "function") {
    setTimeout(() => {
      if (target._animGen === gen) target.classList.remove(className);
    }, FALLBACK_CLEANUP_MS);
    return;
  }

  // getAnimations() only reflects animations the browser has actually
  // created for the current style, which happens during the rendering
  // pipeline's own "update animations" step — NOT synchronously the instant
  // classList.add() returns. Querying on this same tick reliably found
  // nothing yet (an empty list), which would've skipped scheduling any
  // cleanup at all and reintroduced the exact bug this helper exists to fix.
  // Deferring one animation frame guarantees the animation(s) already exist
  // by the time we ask for them.
  requestAnimationFrame(() => {
    if (target._animGen !== gen) return; // superseded by a newer trigger before this frame ran
    let animations = [];
    try {
      // {subtree:true} is needed for callers like the splash-crown, whose
      // 6 fling droplets are real child elements, not just this element's
      // own ::before/::after — a very old engine that throws on the options
      // object falls back to the plain setTimeout net below instead of
      // leaving the class stuck forever.
      animations = target.getAnimations({ subtree: true });
    } catch {
      setTimeout(() => {
        if (target._animGen === gen) target.classList.remove(className);
      }, FALLBACK_CLEANUP_MS);
      return;
    }
    if (!animations.length) {
      // Nothing (still) running — either prefers-reduced-motion collapsed
      // the whole animation to ~0.01ms and it already finished within this
      // one frame, or nothing ever animated for this class at all. Either
      // way it's safe (and necessary) to strip the class right now rather
      // than leaving it stuck with no `finished` promise left to await.
      target.classList.remove(className);
      return;
    }
    Promise.all(animations.map((a) => a.finished.catch(() => {}))).then(() => {
      if (target._animGen === gen) target.classList.remove(className);
    });
  });
}

// Briefly overrides the wave layers' idle drift (see .water-wave in
// style.css) with a bigger, faster wobble right as a drop lands, then lets
// the idle animation resume once it's done — the "surface actually gets
// disturbed by the drop" cue, not just a droplet appearing and the water
// level silently ticking up. `strong` is used for the over-target/pour
// case, where the disturbance should read as more significant.
function disturbWaveSurface(strong) {
  const activeClass = strong ? "disturbed-strong" : "disturbed";
  const waveBack = el("water-wave-back");
  const waveFront = el("water-wave-front");
  waveBack.classList.remove("disturbed", "disturbed-strong");
  waveFront.classList.remove("disturbed", "disturbed-strong");
  playOneShot(waveBack, activeClass);
  playOneShot(waveFront, activeClass);
}

// Re-triggers the capsule "bump", splash-ripple, splash-crown, and
// droplet-fall CSS animations even on back-to-back clicks, and always
// cleans each one back up afterward via playOneShot() above.
function playWaterFeedback() {
  playOneShot(el("water-capsule"), "bump");
  playOneShot(el("water-splash"), "pulse");
  playOneShot(el("water-splash-crown"), "burst");
  playOneShot(el("water-droplet"), "drop");

  // On top of the normal fill feedback above: every add that lands over the
  // user's own daily target (not the hard cap — see MAX_DAILY_WATER_ML
  // below) also plays a "pouring over the rim" burst (see .pour in
  // style.css, which also drives the floor-puddle marks), repeating on each
  // add past target alongside the steady glow .at-target already applies
  // (toggled in ui.js's renderDashboard) — and gets the *strong* surface
  // disturbance instead of the normal one.
  const overTarget = state.water.total_ml > state.water.target_ml;
  disturbWaveSurface(overTarget);
  const visual = el("water-visual");
  visual.classList.remove("overflow"); // in case a hard-cap shake from a rapid prior tap is still finishing
  if (overTarget) playOneShot(visual, "pour");
}

// Plays instead of playWaterFeedback() above when an add would exceed the
// daily cap — a distinct "spilling over" animation (see .overflow in
// style.css) rather than the normal bump/splash/droplet fill feedback, so
// hitting the limit reads as a clear, deliberate stop rather than a silent
// no-op.
function playWaterOverflowFeedback() {
  const visual = el("water-visual");
  visual.classList.remove("pour"); // in case a target-crossed pour burst from a rapid prior tap is still finishing
  playOneShot(visual, "overflow");
}

// A user can fat-finger "+250 ml" more than they meant to — this lets them
// remove a specific entry rather than losing the whole day's water total.
el("water-manage-btn").addEventListener("click", async () => {
  openSheet("water-sheet");
  try {
    state.water = await api.getTodayWater(); // reconcile with the server while the sheet is open, in case of drift
    render();
  } catch {
    /* keep showing the locally-known entries if this fails — not worth an error toast for a background refresh */
  }
});

el("water-entries-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action='delete-water']");
  if (!btn) return;
  const id = btn.closest(".log-item").dataset.id;
  const entry = state.water.entries.find((w) => w.id === id);
  if (!entry) return;

  const previousWater = state.water;
  await animateItemRemoval("water-entries-list", id);
  vibrate(10);
  deleteWithUndo({
    removeNow: () => {
      state.water = {
        ...state.water,
        total_ml: Math.max(state.water.total_ml - entry.amount_ml, 0),
        entries: state.water.entries.filter((w) => w.id !== id),
      };
      render(); // syncPet inside re-derives the hydration meter and the mood
      PetHud.pulseUndo({ kind: "hydrate", amountMl: entry.amount_ml });
    },
    restore: () => {
      state.water = previousWater;
      render();
    },
    callDelete: () => api.deleteWaterEntry(id),
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
});

// ---------------------------------------------------------------------------
// Settings / targets
// ---------------------------------------------------------------------------
// Keeps every avatar <img> in the app (header + Settings profile card) and
// the profile card's name/email text in sync with state.targets — called
// from render() on every mutation, and again below right before the
// Settings sheet opens (covers the rare case it's opened before this
// session's first render() has run at all, e.g. targets just fetched fresh
// in the fallback branch below).
export function syncProfileUi(targets) {
  if (!targets) return;
  const src = resolveAvatarUrl({ avatar_url: targets.avatar_url, email: targets.email, display_name: targets.display_name });
  el("header-avatar-img").src = src;
  el("profile-avatar-img").src = src;
  el("profile-name-display").textContent = targets.display_name || t("settings.noNameSet");
  el("profile-email-display").textContent = targets.email || "";
  el("profile-avatar-remove-btn").hidden = !targets.avatar_url;
  // Only when it actually changed: syncProfileUi runs on every render(), and
  // reassigning a ~100KB data: URI src re-decodes it (and replays the
  // cover's fade-in) for nothing.
  const bannerImg = el("profile-banner-img");
  const nextBanner = bannerSrc(resolveBanner(targets));
  if (bannerImg.getAttribute("src") !== nextBanner) bannerImg.setAttribute("src", nextBanner);
  // "Member since" — created_at is optional on the wire (see
  // TargetsResponse's own comment: it's stitched on server-side from
  // Supabase Auth, not a real profiles column), and a not-yet-migrated
  // backend or a genuinely malformed date string both need to fail toward
  // "just hide it" rather than showing "Member since Invalid Date" or
  // throwing and breaking the rest of this sync.
  const memberSinceEl = el("profile-member-since");
  const joined = targets.created_at ? new Date(targets.created_at) : null;
  const joinedValid = joined && !Number.isNaN(joined.getTime());
  memberSinceEl.hidden = !joinedValid;
  if (joinedValid) {
    memberSinceEl.textContent = t("settings.memberSince", {
      date: joined.toLocaleDateString(getLocale(), { year: "numeric", month: "long" }),
    });
  }
}

// The backend requires the daily_* target fields on every PUT /targets
// (only display_name/avatar_url/daily_fiber/goal_type are optional/
// defaulted — see backend/models.py's TargetsUpdate), so a partial update
// (avatar, display name, macro-lock) still has to resend the rest of the
// currently-known targets alongside it. Shared by every partial-update call
// site: settings.js's avatar/display-name/targets-form saves below, AND
// analytics.js's macro-lock toggle (see the analyticsContextBridge.push()
// call further down this file, in loadAll()) — the latter is exactly why
// this stays here (exported), not moved into settings.js with everything
// else Settings-specific: that bridge is wired at boot, independent of
// whether Settings has ever been opened, so a macro lock from the
// Predictive Analytics card must work even if settingsModuleRef is still
// null.
export function currentTargetsPayload() {
  return {
    daily_calories: state.targets.daily_calories,
    daily_protein: state.targets.daily_protein,
    daily_carbs: state.targets.daily_carbs,
    daily_fats: state.targets.daily_fats,
    daily_fiber: state.targets.daily_fiber,
    daily_water_ml: state.targets.daily_water_ml,
    goal_type: state.targets.goal_type,
    // Same reasoning as every field above: PUT /targets applies Pydantic
    // defaults to anything OMITTED from the payload (not just anything
    // explicitly null), so leaving these out of a partial update would
    // silently reset a saved age/height/sex/activity_level back to
    // unset/"moderate" — see analytics_service.py's TargetsUpdate. ??
    // null/undefined-safe: these are all still-optional profile columns
    // (sql/schema.sql) that may not exist on this project yet, or simply
    // never set by this user.
    age: state.targets.age ?? null,
    height_cm: state.targets.height_cm ?? null,
    biological_sex: state.targets.biological_sex ?? null,
    activity_level: state.targets.activity_level || "moderate",
    locked_macro: state.targets.locked_macro ?? null,
  };
}

// The gear icon is the ONLY entry point into Settings now — the header
// avatar used to open the identical sheet too, which read as a confusing
// second/duplicate settings button rather than a helpful shortcut (the two
// controls looked unrelated at a glance, so finding Settings via the avatar
// felt like an accident rather than a designed shortcut). The avatar is now
// a pure identity glance (see its plain <div>, not <button>, in index.html).
// Same tap-flourish-before-sheet-opens pattern as the FAB above (see
// FAB_PRESS_ANIMATION_MS's comment) — style.css's .icon-btn.pulse reuses the
// FAB's own flash/icon-spin/ring-burst animation vocabulary, scaled down for
// this 44px circle, held just long enough to actually be seen before the
// sheet's slide-up covers it.
const ICON_BTN_PRESS_ANIMATION_MS = 220;
let settingsPressPending = false;

// Settings' own logic (profile/avatar, calculator, danger zone, the
// accordion, language/logout wiring — everything that only ever matters
// once the gear icon has actually been tapped) is no longer statically
// imported here — see js/settings.js, split out into its own lazy-loaded
// module the same way progress.js/discover.js/etc. already are (see
// loadProgressModule's own comment at the top of this file for the general
// convention). `settingsModuleRef` is populated as soon as the dynamic
// import resolves (see loadSettingsModule below — deliberately NOT gated on
// initSettings() having run too, see openSettingsFromModule's own comment
// for why that moved onto its own later microtask/frame), and stays null
// until then — the one other eager call site that needs it (the shared
// #goal-type-tabs wiring further down, since that pill control lives inside
// the Calculator sheet which itself only opens from within Settings) guards
// on it exactly the way progressModuleRef already does for Progress-tab-only
// calls elsewhere in this file. Every function reached through this ref
// (updateSettingsGoalSummary/updateCalculatorPreview/
// updateAccordionHeaderStats) is a plain DOM read/write, not dependent on
// initSettings()'s listeners already being attached, so this is safe.
let settingsModuleRef = null;
let settingsLoadPromise = null;
// initSettings() itself is NOT called here anymore — see openSettingsFromModule
// below for why it moved off this promise chain. This function now only ever
// does the fetch+parse+evaluate of the chunk, nothing DOM-touching.
function loadSettingsModule() {
  if (!settingsLoadPromise) {
    settingsLoadPromise = import("./settings.js").then((mod) => {
      settingsModuleRef = mod;
      return mod;
    });
  }
  return settingsLoadPromise;
}

// Perf fix — mobile/PWA micro-stutter on the settings sheet's entrance
// animation. Root cause: initSettings() (≈20 addEventListener calls wiring
// the accordion/calculator/danger-zone/etc.) used to run *inside* the same
// import().then() chain that openSettingsSheet() was also chained off of.
// On a fast connection the chunk (+ initSettings) finishes well inside the
// 220ms tap-flourish window below, so by the time openSettingsSheet() ran it
// was its own, separately-scheduled microtask — no collision, which is
// exactly why this only ever reproduced "sometimes." On a slower mobile
// connection (or a cold PWA launch, where this chunk is never warm), the
// import genuinely takes longer than 220ms, so the flourish's setTimeout
// fires while the import is still pending — and both .then() callbacks
// (initSettings, then openSettingsSheet) end up chained on the exact same
// promise, settling back-to-back in one uninterrupted microtask flush.
// Microtasks always drain completely before the browser is allowed to
// render, so that whole block — listener wiring AND the DOM writes that
// kick off the sheet's slide-up/backdrop-blur animation — ran as one
// unbroken span of main-thread work, pushing out exactly the frame the CSS
// transition needed to start on. (This is a genuine main-thread collision,
// not layout thrashing: nothing here forces a synchronous reflow — it's
// pure JS execution time with no yield back to the renderer.)
// The fix: open first, wire listeners a frame later. openSettingsSheet()
// never depends on initSettings() having run yet (initSettings only attaches
// listeners for taps *inside* the now-opening sheet, which no finger can
// reach in under a frame), so nothing is lost by flipping the order and
// letting the browser paint the animation's first frame in between.
let settingsInitialized = false;
function openSettingsFromModule(mod) {
  mod.openSettingsSheet();
  if (!settingsInitialized) {
    settingsInitialized = true;
    requestAnimationFrame(() => mod.initSettings());
  }
}

el("settings-btn").addEventListener("click", () => {
  if (settingsPressPending) return;
  const btn = el("settings-btn");
  btn.classList.remove("pulse");
  void btn.offsetWidth;
  btn.classList.add("pulse");
  vibrate(10);
  // Kicked off immediately, in parallel with the tap-flourish delay below —
  // on a slow connection (or the very first tap ever, before this chunk is
  // cached), this overlaps the network fetch with time the user is already
  // waiting out for the flourish, instead of stacking the two serially.
  const modulePromise = loadSettingsModule();
  if (prefersReducedMotion) {
    modulePromise.then(openSettingsFromModule);
    return;
  }
  settingsPressPending = true;
  setTimeout(() => {
    settingsPressPending = false;
    modulePromise.then(openSettingsFromModule);
  }, ICON_BTN_PRESS_ANIMATION_MS);
});

// ---------------------------------------------------------------------------
// About & Legal — Privacy Policy / Terms of Service / Disclaimers, all
// rendered into the one shared #legal-sheet from js/legalContent.js (the
// same content the standalone privacy.html/terms.html/disclaimers.html pages
// render, so the native sheet and the public pages Play Store requires a URL
// for can never say something different). Also opened from the sign-up
// consent checkbox's two inline links further below — same function either
// way, since it's just a docId + which sheet to show.
// ---------------------------------------------------------------------------
let openLegalDocId = null;

function renderLegalSheet(docId) {
  const doc = getLegalDoc(docId, getLanguage());
  if (!doc) return;
  el("legal-sheet-title").textContent = doc.title;
  const updatedDate = new Date(`${getLegalLastUpdated()}T00:00:00`).toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  el("legal-sheet-updated").textContent = t("legal.lastUpdated", { date: updatedDate });
  el("legal-sheet-body").innerHTML = renderLegalSectionsHtml(doc.sections);
}

function openLegalSheet(docId) {
  openLegalDocId = docId;
  renderLegalSheet(docId);
  openSheet("legal-sheet");
  // Same fix as settings-sheet above (see its own comment for why this has
  // to come AFTER openSheet(), not before): the sheet's DOM node is reused
  // across docs, not recreated, so without this, scrolling down into Terms,
  // closing, then opening Privacy Policy would land already scrolled down
  // instead of at the top of the new document.
  const legalSheetPanel = el("legal-sheet").querySelector(".sheet");
  if (legalSheetPanel) legalSheetPanel.scrollTop = 0;
}

// Re-renders in place if the sheet is open when the language is switched —
// the same live-update convention every other open sheet with translated
// dynamic content follows in this file, rather than leaving stale-language
// text behind until the next open.
onLanguageChange(() => {
  if (openLegalDocId && !el("legal-sheet").hidden) renderLegalSheet(openLegalDocId);
});
document.querySelectorAll("[data-legal-doc]").forEach((btn) => {
  btn.addEventListener("click", () => openLegalSheet(btn.dataset.legalDoc));
});

// Sign-up consent checkbox links (see index.html's #signup-consent-*-link) —
// wired here rather than in auth.js since this module already owns
// #legal-sheet and openLegalSheet(); auth.js only owns the checkbox's native
// `required` gating on submit. stopPropagation because both buttons live
// inside the checkbox's own <label>, whose default behavior is to forward a
// click to the labeled control — without this, tapping "Terms of Service"
// would also toggle the checkbox underneath it.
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

// ---------------------------------------------------------------------------
// Shared by both segmented controls below: slides each group's own
// .pref-toggle-thumb behind whichever button is currently .active, using its
// real measured position/width (offsetLeft/offsetWidth) rather than a
// percentage guess — buttons are natural-width (icon + label), not equal
// fractions of the track, so only a real measurement lines the pill up
// exactly. Applied via direct style property assignment, never baked into an
// HTML string, per this app's CSP (no 'unsafe-inline' for style-src) — same
// pattern as every other dynamically-sized bar/ring in this app. `--thumb-rgb`
// is set from the active button's own data-thumb-var (e.g. --c-carbs-rgb for
// Light) so each choice's pill picks up a distinct color; buttons with no
// data-thumb-var (Language) leave it unset and the CSS's own fallback
// (var(--c-water-rgb)) applies instead.
export function moveToggleThumb(containerEl) {
  // Cheap DOM-attribute check (closest, not a layout query) to skip out
  // before the two forced-layout reads below if this container is still
  // inside a [hidden] sheet — e.g. openSettingsSheet() calls
  // updateLangButtons() (which calls this) while settings-sheet is still
  // hidden, well before its own later, deliberately-deferred rAF call does
  // the real measurement once the sheet is actually visible. Without this,
  // that early call reads a bogus 0 (offsetWidth/offsetLeft on a
  // display:none subtree) AND forces a real synchronous layout flush of
  // whatever else openSettingsSheet just wrote to the DOM moments earlier
  // — wasted work sitting in the same critical path as the sheet's CSS
  // entrance animation trying to compute its first frame.
  if (containerEl.closest("[hidden]")) return;
  const thumb = containerEl.querySelector(".pref-toggle-thumb");
  const active = containerEl.querySelector(".pref-toggle-btn.active");
  if (!thumb || !active) return;
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.transform = `translateX(${active.offsetLeft}px)`;
  if (active.dataset.thumbVar) {
    thumb.style.setProperty("--thumb-rgb", `var(${active.dataset.thumbVar})`);
  } else {
    thumb.style.removeProperty("--thumb-rgb");
  }
}

// Re-measures both toggles on resize (button widths can change if the sheet
// itself resizes, e.g. rotating the device) — cheap, so no debounce needed.
window.addEventListener("resize", () => {
  moveToggleThumb(el("lang-switcher-buttons"));
  moveToggleThumb(el("theme-switcher-buttons"));
});

// ---------------------------------------------------------------------------
// Theme switcher (settings sheet) — System / Light / Dark, persisted the
// same way the language choice is (localStorage), independent of it.
// "System" means "no explicit override" — removing data-theme entirely lets
// the CSS's own @media (prefers-color-scheme) decide, so it also stays live
// if the OS theme changes later without the user ever touching this toggle.
//
// Dark, not System, is the default for anyone who has never touched this
// toggle at all (no key in localStorage yet) — most users here prefer it,
// and it's what the app should look like on first open rather than
// following the OS. This is distinct from a user who has explicitly tapped
// "System" themselves: that choice is stored as the literal string
// "system" (see the click handler below) and is respected exactly as
// before — only the untouched/first-run case changes.
// ---------------------------------------------------------------------------
const THEME_STORAGE_KEY = "ironlog_theme";
const THEME_COLOR_DARK = "#0a0c10";
const THEME_COLOR_LIGHT = "#f9fafc";
const THEME_COLOR_AMOLED = "#000000";

export function getStoredTheme() {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === "light" || stored === "dark" || stored === "amoled" || stored === "system") return stored;
  return "dark";
}

// "system" is the only choice that isn't a literal theme name — it resolves
// to whichever the OS prefers, and only ever between light/dark (there's no
// "prefers AMOLED" media feature), same as before amoled existed.
function resolvedTheme(choice) {
  if (choice === "light" || choice === "dark" || choice === "amoled") return choice;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function updateThemeColorMeta(choice) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const resolved = resolvedTheme(choice);
  meta.setAttribute("content", resolved === "light" ? THEME_COLOR_LIGHT : resolved === "amoled" ? THEME_COLOR_AMOLED : THEME_COLOR_DARK);
}

function applyTheme(choice) {
  if (choice === "light" || choice === "dark" || choice === "amoled") {
    document.documentElement.dataset.theme = choice;
  } else {
    delete document.documentElement.dataset.theme;
  }
  updateThemeColorMeta(choice);
}

function updateThemeButtons() {
  el("theme-switcher-buttons").querySelectorAll(".pref-toggle-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.themeChoice === getStoredTheme());
  });
  moveToggleThumb(el("theme-switcher-buttons"));
}

applyTheme(getStoredTheme());
updateThemeButtons();

el("theme-switcher-buttons").addEventListener("click", (e) => {
  const btn = e.target.closest(".pref-toggle-btn");
  if (!btn) return;
  const choice = btn.dataset.themeChoice;
  if (choice === getStoredTheme()) return;
  localStorage.setItem(THEME_STORAGE_KEY, choice);
  applyTheme(choice);
  updateThemeButtons();
  // Preferences' collapsed-header bento stat (settings.js) shows the current
  // Language · Theme pair — refreshes it immediately on a live theme change,
  // not just the next time Settings happens to reopen. Same nullable-ref
  // guard as the goal-type-tabs callback above (theme itself must stay in
  // this file, not settings.js, since the pre-login lamp toggle needs it
  // too — see that whole section's own comment).
  settingsModuleRef?.updateAccordionHeaderStats();
  vibrate(15);
});

// Keeps the status-bar/chrome color correct if the OS theme changes while
// the user is on "System" — a no-op (resolvedTheme reads the same choice)
// whenever an explicit Light/Dark override is active.
window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
  if (getStoredTheme() === "system") updateThemeColorMeta("system");
});

// ---------------------------------------------------------------------------
// Auth screen — pull-string lamp theme toggle. Deliberately reuses
// THEME_STORAGE_KEY/applyTheme/getStoredTheme/resolvedTheme/updateThemeButtons
// above rather than a second parallel theme system, so a choice made here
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
    const isLight = resolvedTheme(getStoredTheme()) === "light";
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
    const nextChoice = resolvedTheme(getStoredTheme()) === "light" ? "dark" : "light";
    localStorage.setItem(THEME_STORAGE_KEY, nextChoice);
    applyTheme(nextChoice);
    updateThemeButtons();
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
  setGreeting(state.targets?.display_name);
  renderDayHeader();
  render();
  syncManualSheetLabels();
  // Same resync as manual-sheet-title above — the "From Saved" picker's
  // title/date-pill are set dynamically (openDaySavedPickerSheet's own click
  // handler), never via data-i18n, so a language switch mid-sheet needs this
  // explicit resync too. Only meaningful while dayDetailDate is actually set
  // (Daily History currently open) — harmless no-op otherwise since these
  // elements are hidden either way.
  if (dayDetailDate) {
    el("day-detail-saved-title").textContent = t("dayDetail.savedPickerTitle", { date: formatShortDate(dayDetailDate) });
    el("day-detail-saved-date-pill-text").textContent = t("dayDetail.addingToDate", { date: formatShortDate(dayDetailDate) });
  }
  if (state.targets) el("settings-timezone-note").textContent = t("settings.timezoneNote", { tz: state.targets.timezone || "UTC" });
  // The Theme and Goal button labels are themselves translated ("System" /
  // "Sistem", "Bulk" / "Masă", ...), and even the Language row's own label
  // ("Language" / "Limbă") changes width — every one of those changes how
  // much room .pref-toggle-buttons has to divide up, which means all three
  // sliding thumbs were sized/positioned for the *previous* language's
  // layout the moment this fires. Left uncorrected, a thumb would sit
  // wherever the old layout put it — visibly off-center, sometimes even
  // overflowing past the button it's supposed to be exactly covering — until
  // the user tapped a button in that group again and force-refreshed it.
  // Resyncing all three here, every time, means the language switch itself
  // is what keeps them honest instead of relying on an unrelated future
  // click to paper over it.
  moveToggleThumb(el("lang-switcher-buttons"));
  moveToggleThumb(el("theme-switcher-buttons"));
  moveToggleThumb(el("goal-type-tabs"));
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
let deferredInstallPrompt = null;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function updateInstallUi() {
  const section = el("install-app-section");
  section.hidden = isStandalone() ? true : !(deferredInstallPrompt || isIOS());
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // stop Chrome's own mini-infobar; we drive the prompt from our own button instead
  deferredInstallPrompt = e;
  updateInstallUi();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  updateInstallUi();
  showToast(t("install.installedToast"), "success");
});

el("install-app-btn").addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice; // one-shot — Chrome invalidates the event either way
    deferredInstallPrompt = null;
    updateInstallUi();
    return;
  }
  if (isIOS()) showToast(t("install.iosInstructions"), "default");
});

updateInstallUi(); // covers desktop/Android browsers that never fire beforeinstallprompt (already installed, unsupported, etc.)

// ---------------------------------------------------------------------------
// Data export — a PDF (replacing the previous CSV) of whatever's still in
// the retained window (or a shorter slice of it), plus the user's full
// measurement history (not subject to that retention window — see
// sql/schema.sql's table comment). Client-side file generation only, via
// jsPDF + jspdf-autotable (SRI-pinned CDN scripts — see index.html); no
// backend endpoint needed beyond the list endpoints that already exist.
//
// Laid out as several distinct, independently-headed tables (one autoTable()
// call per section) rather than one merged table with a `type` column and
// mostly-empty cells depending on that type — every column in a given
// section is actually relevant, instead of blank weight_g/amount_ml/
// weight_kg cells on every row. The trailing Daily Summary section is one
// rolled-up row per calendar day (food totals + fiber + water), since "what
// did I average this week" is the thing this export mostly gets used to
// answer, and every input for it is already in hand from the same fetch
// below. Food/water rows use each entry's own `log_date` (the tz-aware,
// server-computed date — see backend/services/daytime_service.py) rather
// than re-deriving a date from `logged_at` in the browser's local time,
// which could disagree on a borrowed/shared device.
//
// The export has its OWN language toggle (English/Română, next to the range
// picker in Settings), independent of the app's own display language — so a
// report can be generated in either language regardless of what the UI is
// currently showing. Every string below is looked up from PDF_STRINGS by
// that choice, not from i18n.js's t().
//
// Font: jsPDF's built-in standard fonts (Helvetica etc.) only cover the
// WinAnsi/Latin-1 codepage, which is missing Romanian's comma-below
// diacritics (ș/ț) entirely and ă too — those render as blank space with the
// default font, not a fallback glyph. registerPdfFonts() embeds a small,
// hand-subsetted Noto Sans (frontend/js/pdfFonts.js, OFL-licensed) that
// covers the full range this export can ever need, and every doc.text()/
// autoTable() call below explicitly uses it.
// ---------------------------------------------------------------------------
const PDF_FONT = "NotoSans";

async function registerPdfFonts(doc) {
  // pdfFonts.js is a ~110KB module of hand-subsetted base64 font data, used
  // by nothing except this export path — a dynamic import here (rather than
  // a static top-of-file one) means that weight is only ever fetched/parsed
  // when a user actually exports, not on every single page load. addFont/
  // addFileToVFS calls themselves are per-jsPDF-instance state, not global —
  // every new export creates a fresh doc, so this always runs.
  const { NOTO_SANS_BOLD_B64, NOTO_SANS_REGULAR_B64 } = await import("./pdfFonts.js");
  doc.addFileToVFS("NotoSans-Regular.ttf", NOTO_SANS_REGULAR_B64);
  doc.addFont("NotoSans-Regular.ttf", PDF_FONT, "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", NOTO_SANS_BOLD_B64);
  doc.addFont("NotoSans-Bold.ttf", PDF_FONT, "bold");
  doc.setFont(PDF_FONT, "normal");
}

const PDF_MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  // Standard Romanian month abbreviations (DEX-style, lowercase) — dates
  // read like "21 iul. 2026", matching how Romanian normally abbreviates
  // months (with a trailing period), rather than reusing the English forms.
  ro: ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sep.", "oct.", "noi.", "dec."],
};

// Deliberately NOT toLocaleDateString: that formats month-vs-day order by
// locale convention (en-US gives "Jul 21, 2026", month first), and the ask
// here is a single explicit order — day, abbreviated month, year — regardless
// of language, e.g. "21 Jul 2026" / "21 iul. 2026".
function formatPdfDate(dateStr, lang) {
  const d = dateStr.length === 10 ? new Date(`${dateStr}T00:00:00`) : new Date(dateStr);
  return `${d.getDate()} ${PDF_MONTHS[lang][d.getMonth()]} ${d.getFullYear()}`;
}

function formatTimeOfDay(isoString) {
  const d = new Date(isoString);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Weight/measurements aren't part of the log_date/day-lock system at all
// (see sql/schema.sql's weight_logs comment) — they only ever have
// logged_at, so this is the one place export still derives a date from it.
function formatCalendarDate(isoString) {
  return localDateStr(new Date(isoString));
}

function buildDailySummaryRows(logs, water) {
  const byDate = new Map();
  const dayFor = (dateStr) => {
    if (!byDate.has(dateStr)) {
      byDate.set(dateStr, { date: dateStr, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, water_ml: 0 });
    }
    return byDate.get(dateStr);
  };
  logs.forEach((l) => {
    const day = dayFor(l.log_date);
    day.calories += l.calories;
    day.protein += l.protein;
    day.carbs += l.carbs;
    day.fats += l.fats;
    day.fiber += l.fiber || 0;
  });
  water.forEach((w) => {
    dayFor(w.log_date).water_ml += w.amount_ml;
  });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// One decimal everywhere a measurement number is printed (value or delta),
// rather than echoing whatever precision the row happens to carry: the add
// form's own input steps in 0.1 (index.html's #measurement-value), so a
// fixed decimal is never lying about precision — and a column of 82.0 /
// 83.5 / 84.0 aligns on the decimal point, which a mix of "82" and "83.5"
// does not.
function formatMeasurementNumber(value) {
  return Number(value).toFixed(1);
}

// Body measurements are grouped by NAME, not laid out in one flat
// chronological list — the single biggest readability problem the old table
// had. Measurement names are free text taken one at a time (sql/schema.sql's
// body_measurements comment), so a user who measures their waist today,
// their biceps three weeks later and their waist again after that gets those
// two waist readings separated by everything logged in between: comparing
// them means scrolling, holding a number in your head, and finding the next
// row with the same name. Grouping puts every reading of one measurement
// together, in order, so the comparison is just reading down the page.
//
// Grouping key is the trimmed, case-folded name — "Waist" and "waist" are
// the same measurement typed twice and must not split into two groups. It
// deliberately stops there: diacritics are NOT stripped, so "Biceps stang"
// and "Biceps stâng" stay separate, because merging on a fuzzier key would
// silently fold together two names the user may well have meant as
// different things (and a wrong merge produces a wrong delta, which is worse
// than a duplicated group).
function buildMeasurementGroups(measurements) {
  const groups = new Map();
  // Oldest-first, so each group's entries read as a progression and the
  // "latest"/"first" picks below are just the ends of the array. The API
  // returns newest-first (backend/routers/measurements.py's ordering), so
  // this sort is doing real work, not restating what arrived.
  [...measurements]
    .sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at))
    .forEach((m) => {
      const name = (m.name || "").trim();
      const key = name.toLocaleLowerCase();
      if (!groups.has(key)) groups.set(key, { name, entries: [] });
      const group = groups.get(key);
      // Newest spelling wins the group label — if a user switched from
      // "waist" to "Waist", the report shows what they most recently typed.
      group.name = name;
      group.entries.push(m);
    });

  return [...groups.values()]
    .map((group) => {
      const first = group.entries[0];
      const latest = group.entries[group.entries.length - 1];
      // Every delta and the sparkline below are only meaningful while a
      // group's readings share one unit — a cm reading minus an inch reading
      // is a number with no meaning. Mixed units keep the rows (the data is
      // still the user's) and drop only what can't be computed honestly.
      const sameUnit = group.entries.every((m) => m.unit === latest.unit);
      return {
        ...group,
        first,
        latest,
        unit: latest.unit,
        sameUnit,
        totalChange: sameUnit && group.entries.length > 1 ? Number(latest.value) - Number(first.value) : null,
      };
    })
    // Most recently measured first, so what someone is actively tracking
    // leads the section and a name they stopped taking months ago sinks
    // below it instead of holding the top by alphabetical luck. The
    // comparison is on the calendar DAY, not the timestamp: measurements get
    // taken in one sitting, a couple of minutes apart, so ordering same-day
    // groups by their exact clock time would rank them by nothing more than
    // which one got typed into the form first. Within a day, the group with
    // more readings leads — the longest history is the one this section
    // exists to make readable, and a one-off measured on the same morning
    // shouldn't push it down the page.
    .sort(
      (a, b) =>
        formatCalendarDate(b.latest.logged_at).localeCompare(formatCalendarDate(a.latest.logged_at)) ||
        b.entries.length - a.entries.length ||
        a.name.localeCompare(b.name),
    );
}

// Every piece of export copy, keyed by the export's own language toggle —
// not i18n.js's t(), which reflects the app's display language instead.
const PDF_STRINGS = {
  en: {
    subtitle: "Data export",
    reportTitle: "Performance Report",
    eyebrow: "PERSONAL REPORT",
    generated: "Generated",
    range2: "Last 2 days",
    range3: "Last 3 days",
    range7: "Whole week",
    chipEntries: (n) => `${n} ${n === 1 ? "entry" : "entries"} logged`,
    chipActiveDays: (n) => `${n} active ${n === 1 ? "day" : "days"}`,
    summaryLabel: "Report Summary",
    page: (i, n) => `Page ${i} of ${n}`,
    source: { ai: "AI", manual: "Manual", saved_meal: "Saved meal" },
    // sodium: "Na" read as ambiguous shorthand to non-technical users (too
    // easily misread as "N/A") — spelled out in full, matching the exact
    // wording frontend/js/i18n.js already uses for "sodium" elsewhere in the
    // app, for consistency across surfaces even though this dictionary is
    // its own separate one (see PDF_STRINGS's own comment above).
    extras: { fiber: "Fiber", sugar: "Sugar", sodium: "Sodium" },
    workoutFallbackName: "Workout",
    // Copy for one measurement group's header row (name + how many readings
    // + since when + the latest value and its total change).
    measurementGroup: {
      readings: (n) => `${n} ${n === 1 ? "reading" : "readings"}`,
      since: (date) => `since ${date}`,
      latest: "Latest",
      single: "First reading",
    },
    reportSummary: {
      title: "Report Summary",
      avgCalories: "Avg. Calories",
      avgProtein: "Avg. Protein",
      totalWater: "Water Logged",
      weightChange: "Weight Change",
      weightChangeSub: "vs. start of range",
      workoutsLogged: "Workouts",
      daysActive: "Active Days",
      noData: "No data",
      setsLabel: "sets",
    },
    counts: {
      entries: (n) => `${n} ${n === 1 ? "entry" : "entries"}`,
      days: (n) => `${n} ${n === 1 ? "day" : "days"}`,
      sessions: (n, sets) => `${n} ${n === 1 ? "session" : "sessions"} · ${sets} ${sets === 1 ? "set" : "sets"}`,
      // Body Measurements counts two different things — how many distinct
      // measurements are tracked, and how many readings that adds up to —
      // because the section is grouped by name (see buildMeasurementGroups),
      // so "18 entries" alone no longer describes its shape.
      measurements: (groups, n) =>
        `${groups} ${groups === 1 ? "measurement" : "measurements"} · ${n} ${n === 1 ? "reading" : "readings"}`,
    },
    sections: {
      // "Date" dropped from the row head — it's shown once per date-group
      // divider row instead (see buildExportPdf's foodLogBody), not per row.
      food: { title: "Food Log", head: ["Time", "Food", "Weight (g)", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Extras", "Source"] },
      summary: { title: "Daily Summary", head: ["Date", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Fiber (g)", "Water (ml)"] },
      weight: { title: "Body Weight", head: ["Date", "Weight (kg)", "Change"] },
      // "Measurement" is gone from the row head — like Food Log's "Date", it's
      // shown once per group header instead of repeated on every row (see
      // buildMeasurementGroups). "Change" is the step from the reading
      // directly above; "Since start" is the running total against that
      // measurement's own first reading, so a row answers both "what moved
      // this time" and "where am I versus where I began" without arithmetic.
      measurements: { title: "Body Measurements", head: ["Date", "Time", "Value", "Unit", "Change", "Since start"] },
      workouts: { title: "Training Log", head: ["Time", "Exercise", "Set", "Reps", "Weight (kg)", "RPE"] },
    },
  },
  ro: {
    subtitle: "Export de date",
    reportTitle: "Raport de performanță",
    eyebrow: "RAPORT PERSONAL",
    generated: "Generat",
    range2: "Ultimele 2 zile",
    range3: "Ultimele 3 zile",
    range7: "Toată săptămâna",
    chipEntries: (n) => `${n} ${n === 1 ? "aliment înregistrat" : "alimente înregistrate"}`,
    chipActiveDays: (n) => `${n} ${n === 1 ? "zi activă" : "zile active"}`,
    summaryLabel: "Rezumatul raportului",
    page: (i, n) => `Pagina ${i} din ${n}`,
    source: { ai: "AI", manual: "Manual", saved_meal: "Masă salvată" },
    extras: { fiber: "Fibre", sugar: "Zahăr", sodium: "Sodiu" }, // see the en block's comment on sodium above
    workoutFallbackName: "Antrenament",
    measurementGroup: {
      readings: (n) => `${n} ${n === 1 ? "valoare" : "valori"}`,
      since: (date) => `din ${date}`,
      latest: "Ultima",
      single: "Prima valoare",
    },
    reportSummary: {
      title: "Rezumatul raportului",
      avgCalories: "Media calorii",
      avgProtein: "Media proteine",
      totalWater: "Apă înregistrată",
      weightChange: "Schimbare greutate",
      weightChangeSub: "față de începutul intervalului",
      workoutsLogged: "Antrenamente",
      daysActive: "Zile active",
      noData: "Fără date",
      setsLabel: "seturi",
    },
    counts: {
      entries: (n) => `${n} ${n === 1 ? "intrare" : "intrări"}`,
      days: (n) => `${n} ${n === 1 ? "zi" : "zile"}`,
      sessions: (n, sets) => `${n} ${n === 1 ? "sesiune" : "sesiuni"} · ${sets} seturi`,
      measurements: (groups, n) =>
        `${groups} ${groups === 1 ? "măsurătoare" : "măsurători"} · ${n} ${n === 1 ? "valoare" : "valori"}`,
    },
    sections: {
      food: { title: "Jurnal alimentar", head: ["Ora", "Aliment", "Greutate (g)", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Detalii", "Sursă"] },
      summary: { title: "Rezumat zilnic", head: ["Data", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Fibre (g)", "Apă (ml)"] },
      weight: { title: "Greutate corporală", head: ["Data", "Greutate (kg)", "Schimbare"] },
      measurements: { title: "Măsurători corporale", head: ["Data", "Ora", "Valoare", "Unitate", "Schimbare", "De la început"] },
      workouts: { title: "Jurnal de antrenament", head: ["Ora", "Exercițiu", "Set", "Repetări", "Greutate (kg)", "RPE"] },
    },
  },
};

// ---------------------------------------------------------------------------
// Design tokens for the report — a deliberately distinct "stamped metal
// plate" identity (brass accent + gunmetal header, playing on the app's own
// weights/plates branding) layered on top of the app's real --c-* macro
// colors (css/style.css) for everything data-related, so the report reads as
// premium without inventing a second, disconnected color language for the
// numbers themselves. All hardcoded as RGB arrays, same reason as before:
// jsPDF can't read CSS custom properties at runtime.
// ---------------------------------------------------------------------------
const PDF_INK = [10, 12, 16]; // == css/style.css's --bg
const PDF_INK_2 = [24, 27, 34]; // header gradient's lower endpoint
const PDF_BRASS = [196, 155, 61]; // the report's own signature accent — not in the app's UI, deliberately reserved for this "printed plate" identity
const PDF_BRASS_SOFT = [214, 191, 140];
const PDF_PAPER = [247, 248, 250];
const PDF_PAPER_BORDER = [230, 232, 236];
const PDF_SHADOW = [214, 216, 222]; // faux drop-shadow fill sat behind each KPI card
const PDF_MUTED = [120, 126, 138];
const PDF_TEXT = [26, 28, 34];
const PDF_HAIRLINE = [225, 227, 232];
const PDF_ZEBRA = [248, 249, 251];
const PDF_DIVIDER = [236, 238, 242]; // workout session-divider row fill
// Food Log's date-group divider row fill — same shaded-divider-row mechanic
// as PDF_DIVIDER above, but tinted with this table's own accent
// (EXPORT_SECTION_COLORS.food, the report's coral) at roughly 10% strength
// over PDF_PAPER, rather than a flat neutral gray, so the grouping reads as
// this section's own device rather than a reused workout-table label.
const PDF_FOOD_DATE_DIVIDER = [248, 236, 232];
// Body Measurements' per-name group header fill — the same device again,
// tinted with that section's own accent (EXPORT_SECTION_COLORS.measurements,
// the report's water blue) at roughly 10% over PDF_PAPER. Three sections now
// use a shaded full-width divider row to carry grouping, each in its own
// color, so a reader learns the mechanic once and it holds everywhere.
const PDF_MEASUREMENT_GROUP_DIVIDER = [230, 243, 250];
const PDF_DANGER = [255, 84, 112]; // --c-danger, used only for RPE >= 9

// Print-legible versions of the two direction tones used by every delta in
// the report (down/negative and up/positive). They are NOT the app's own
// --c-water / --c-carbs, because those are chosen to sit on the app's near
// black background: on white paper they measure roughly 1.9:1 and 1.6:1,
// which is unreadable for 8pt bold text and worse again on a grayscale
// printer. These are the same two hues darkened to about 4.5:1. The light
// originals stay in use for large fills (KPI cards, table headers, the
// sparkline's stroke), where the contrast problem doesn't arise.
const PDF_DELTA_DOWN = [23, 135, 190];
const PDF_DELTA_UP = [176, 116, 8];

// The 6 "Report Summary" KPI cards, colored to match the app's own macro
// language where a real semantic tie exists (calories/protein/water), and a
// neutral tone elsewhere (weight change isn't "good" or "bad" without
// knowing the user's goal direction, so it gets a cool neutral, not
// green/red judgment).
const PDF_METRIC_COLORS = {
  calories: [255, 107, 74], // --c-calories
  protein: [51, 214, 166], // --c-protein
  water: [79, 195, 247], // --c-water
  weight: [140, 158, 255], // --c-fats, reused here as a neutral cool tone
  workouts: [139, 195, 74], // --c-fiber
  streak: [255, 194, 75], // --c-carbs
};

// One color per table section — "weight" and "workouts" intentionally reuse
// their KPI-card counterpart above for visual continuity between the summary
// cards and the detail tables underneath them; "measurements" borrows the
// water blue purely decoratively (no KPI card of its own to match).
const EXPORT_SECTION_COLORS = {
  food: PDF_METRIC_COLORS.calories,
  summary: PDF_METRIC_COLORS.streak,
  weight: PDF_METRIC_COLORS.weight,
  measurements: PDF_METRIC_COLORS.water,
  workouts: PDF_METRIC_COLORS.workouts,
};

// Badge colors for the Food Log's Source pill — no semantic tie to the
// metric colors above, just three visually distinct tones.
const SOURCE_BADGE_COLORS = {
  ai: PDF_METRIC_COLORS.weight,
  manual: PDF_MUTED,
  saved_meal: PDF_METRIC_COLORS.protein,
};

// Every icon is drawn centered at (cx, cy) in `fg` (white by default — the
// medallion logo in the header is the one caller that passes PDF_INK
// instead, since it sits on a solid brass fill rather than a colored badge),
// sized to sit comfortably inside its badge circle with a clear margin on
// every side. Verified by actually rendering each one at real badge scale
// and zooming in — several went through multiple iterations: "workouts"
// as two plain circles+a line read as a face (two eyes, a mouth) until
// redrawn as two tall plates on a thick bar; "calories" as a symmetric
// triangle+circle was indistinguishable from "water" until made
// deliberately asymmetric with a second counter-tilted wisp.
function drawIcon(doc, colorKey, cx, cy, fg = [255, 255, 255]) {
  doc.setDrawColor(...fg);
  doc.setFillColor(...fg);
  const s = 1.9;
  switch (colorKey) {
    case "food": {
      // A simple fork: three tines merging into one handle line.
      doc.setLineWidth(0.45);
      [-0.85, 0, 0.85].forEach((dx) => doc.line(cx + dx, cy - s, cx + dx, cy + s * 0.15));
      doc.line(cx - 0.85, cy + s * 0.15, cx + 0.85, cy + s * 0.15);
      doc.line(cx, cy + s * 0.15, cx, cy + s);
      break;
    }
    case "summary": {
      // A tiny bar chart: three bars of increasing height.
      doc.rect(cx - s * 0.95, cy + s * 0.15, s * 0.5, s * 0.65, "F");
      doc.rect(cx - s * 0.2, cy - s * 0.45, s * 0.5, s * 1.25, "F");
      doc.rect(cx + s * 0.55, cy - s * 0.95, s * 0.5, s * 1.75, "F");
      break;
    }
    case "weight": {
      // An upward trend arrow.
      doc.setLineWidth(0.55);
      doc.line(cx - s, cy + s * 0.8, cx + s * 0.9, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.15, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.9, cy + s * 0.05);
      break;
    }
    case "measurements": {
      // A ruler: an outlined rectangle with a few tick marks.
      doc.setLineWidth(0.4);
      doc.rect(cx - s, cy - s * 0.55, s * 2, s * 1.1, "S");
      [-0.62, -0.2, 0.22, 0.64].forEach((dx) => doc.line(cx + dx * s, cy - s * 0.55, cx + dx * s, cy - s * 0.05));
      break;
    }
    case "workouts": {
      // A barbell in cross-section: a thick bar through two tall plates —
      // not two dots + a thin line, which read as a face at badge scale.
      doc.setLineWidth(0.85);
      doc.line(cx - s * 0.55, cy, cx + s * 0.55, cy);
      doc.roundedRect(cx - s * 1.2, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      doc.roundedRect(cx + s * 0.65, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      break;
    }
    case "calories": {
      // A flame: an asymmetric main tongue + a smaller counter-tilted wisp
      // merged into one silhouette, deliberately not a symmetric
      // triangle+circle (that reads as a droplet — see "water" below).
      doc.circle(cx - s * 0.06, cy + s * 0.42, s * 0.6, "F");
      doc.triangle(cx + s * 0.32, cy - s * 1.15, cx - s * 0.6, cy + s * 0.4, cx + s * 0.5, cy + s * 0.4, "F");
      doc.triangle(cx - s * 0.42, cy - s * 0.15, cx - s * 0.05, cy + s * 0.55, cx - s * 0.62, cy + s * 0.5, "F");
      break;
    }
    case "protein": {
      // A bolt: a steep zigzag, wider strokes than a hairline so it
      // survives at badge scale instead of collapsing into a smudge.
      doc.triangle(cx + s * 0.5, cy - s * 1.05, cx - s * 0.75, cy + s * 0.1, cx + s * 0.02, cy + s * 0.1, "F");
      doc.triangle(cx + s * 0.02, cy + s * 0.1, cx - s * 0.5, cy + s * 1.05, cx + s * 0.75, cy - s * 0.1, "F");
      break;
    }
    case "water": {
      // A droplet: triangle top + circle bottom, symmetric on purpose (the
      // one shape here that SHOULD read as calm/liquid rather than dynamic).
      doc.triangle(cx, cy - s * 1.05, cx - s * 0.6, cy + s * 0.1, cx + s * 0.6, cy + s * 0.1, "F");
      doc.circle(cx, cy + s * 0.32, s * 0.6, "F");
      break;
    }
    case "streak": {
      // A small pennant flag on a pole.
      doc.setLineWidth(0.45);
      doc.line(cx - s * 0.75, cy - s, cx - s * 0.75, cy + s);
      doc.triangle(cx - s * 0.75, cy - s * 0.9, cx - s * 0.75, cy - s * 0.05, cx + s * 0.85, cy - s * 0.48, "F");
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// COLUMN ALIGNMENT, one rule for the whole report: a column holding text or a
// label is left-aligned, a column holding a quantity is right-aligned, and
// NOTHING is centered. Both parts matter.
//
// Right-aligning the quantities is what lets a column be read down instead of
// across: "84.1" over "105.5" over "9.0" line up on their last digit, so the
// eye compares magnitudes without reading a single number. Centered, the same
// three values sit at three different horizontal positions and the column
// stops being a column.
//
// Left-aligning the text is the other half of the same idea — every table's
// first column then starts at the same x down the whole document, so five
// tables stacked on a page read as one grid rather than five separate
// decisions. This is also why nothing is centered "just because it looks
// balanced": a centered column is a third rule, and a third rule is what
// makes a table look arbitrary.
//
// A drawn cell (the Source pill, the RPE figure, either delta arrow) follows
// the same rule as if it were typed text — see drawSourceBadge/drawRpeBadge/
// drawDeltaCell, which each position themselves from the cell edge their
// column's halign names, at exactly the table's own cell padding.
// ---------------------------------------------------------------------------

// Room a section's medallion + heading + table header row + a few body rows
// actually needs. If less than this is left on the current page, the whole
// section starts fresh on a new page instead — this is what used to be able
// to strand a section's title alone at the bottom of a page with its table
// (autoTable does its own page-break math independently of the heading drawn
// just above it) reflowing to the top of the next one.
const MIN_SECTION_SPACE_MM = 40;

const SECTION_MEDALLION_RADIUS = 3.6;

// A section header reads as a small stamped medallion (an outlined ring
// around a filled center, echoing the header's own logo mark) rather than a
// flat colored dot — plus an optional right-aligned row-count label and a
// hairline rule closing off the header from the table below it.
function drawSectionHeader(doc, { title, count, colorKey }, y) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const color = EXPORT_SECTION_COLORS[colorKey];
  const cx = 14 + SECTION_MEDALLION_RADIUS;
  const cy = y - 2.4;
  doc.setDrawColor(...color);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, SECTION_MEDALLION_RADIUS, "S");
  doc.setFillColor(...color);
  doc.circle(cx, cy, SECTION_MEDALLION_RADIUS * 0.65, "F");
  drawIcon(doc, colorKey, cx, cy);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...PDF_TEXT);
  doc.text(title, 14 + SECTION_MEDALLION_RADIUS * 2 + 4, y);

  if (count) {
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_MUTED);
    doc.text(count, pageWidth - 14, y, { align: "right" });
  }

  doc.setDrawColor(...PDF_HAIRLINE);
  doc.setLineWidth(0.25);
  doc.line(14, y + 2.6, pageWidth - 14, y + 2.6);
}

// Draws one section's medallion header + table, returning the y position the
// next section should start at. Skips sections with nothing to show (no
// empty "Food Log" table taking up space when the export range has no food
// logged, for instance) rather than rendering a header over a blank table.
// `columnStyles`/`didParseCell`/`didDrawCell` pass straight through to
// autoTable — used by callers that need right-aligned numeric columns or a
// custom cell (Source/RPE badges, the weight Change column's arrow+delta).
// How much of the page bottom every table keeps clear. autoTable's own
// default (40/scaleFactor ≈ 14.1mm) lets a row's bottom edge land within
// about a millimetre of the footer's brass rule at pageHeight - 13, which
// reads as a row colliding with the footer rather than a page ending.
const PDF_TABLE_BOTTOM_MARGIN = 18;

const PDF_SECTION_TOP_MARGIN = 20;

// autoTable's own row-height formula (Cell.getContentHeight), re-derived from
// public jsPDF API so a section can work out where its own page breaks will
// fall BEFORE handing the rows over. Single-line cells only, which is what
// every row this is used for holds — a wrapped cell would be taller than
// this says.
function pdfRowHeight(doc, fontSize, minHeight = 0) {
  const lineHeightFactor = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15;
  return Math.max((fontSize / doc.internal.scaleFactor) * lineHeightFactor + 2.8 * 2, minHeight);
}

// Which body rows must start a fresh page, so that a row in `keepWithNext`
// (a group header band) is never the last thing on a page with the rows it
// introduces stranded overleaf. autoTable has no keep-with-next of its own —
// `rowPageBreak: "avoid"` only keeps ONE row's own wrapped lines together —
// so the section walks its rows here and tells addExportSection where to cut.
//
// This is an optimisation, not a correctness requirement: every predicted
// height is single-line and conservative, and if one were ever wrong the
// table simply paginates itself the way it did before, which is the same
// outcome as not doing this at all.
function planPageBreaks(doc, { startY, headHeight, rowHeights, keepWithNext }) {
  const limit = doc.internal.pageSize.getHeight() - PDF_TABLE_BOTTOM_MARGIN;
  const breaks = new Set();
  let cursor = startY + headHeight;
  rowHeights.forEach((height, i) => {
    // A band claims the space its first row needs as well, so the pair moves
    // to the next page together or not at all.
    const needed = keepWithNext.has(i) && i + 1 < rowHeights.length ? height + rowHeights[i + 1] : height;
    if (i > 0 && cursor + needed > limit) {
      breaks.add(i);
      cursor = PDF_SECTION_TOP_MARGIN + headHeight;
    }
    cursor += height;
  });
  return breaks;
}

// `rowHeights` + `keepWithNext` opt a section into the page planning above;
// without them the table paginates itself exactly as it always has. When
// they're given, the body is cut into one table per page — which is what
// autoTable would have produced anyway, just with the cuts in places this
// section chose. Both cell hooks then receive the chunk's offset into the
// full body, so a caller's row-index bookkeeping (which rows are dividers,
// which carry a drawn delta) keeps working unchanged across the cuts.
function addExportSection(doc, { title, colorKey, head, rows, count, columnStyles, didParseCell, didDrawCell, y, rowHeights, keepWithNext }) {
  if (!rows.length) return y;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (pageHeight - y < MIN_SECTION_SPACE_MM) {
    doc.addPage();
    y = 20;
  }
  drawSectionHeader(doc, { title, count, colorKey }, y);

  const headHeight = pdfRowHeight(doc, 8.6);
  const breaks =
    rowHeights && keepWithNext
      ? planPageBreaks(doc, { startY: y + 5, headHeight, rowHeights, keepWithNext })
      : new Set();
  const chunks = [];
  let chunkStart = 0;
  rows.forEach((_, i) => {
    if (breaks.has(i)) {
      chunks.push({ offset: chunkStart, rows: rows.slice(chunkStart, i) });
      chunkStart = i;
    }
  });
  chunks.push({ offset: chunkStart, rows: rows.slice(chunkStart) });

  let startY = y + 5;
  chunks.forEach((chunk, i) => {
    if (i > 0) {
      doc.addPage();
      startY = PDF_SECTION_TOP_MARGIN;
    }
    addExportTable(doc, { colorKey, head, rows: chunk.rows, columnStyles, didParseCell, didDrawCell, startY, offset: chunk.offset });
    startY = doc.lastAutoTable.finalY;
  });
  return startY + 14;
}

function addExportTable(doc, { colorKey, head, rows, columnStyles, didParseCell, didDrawCell, startY, offset }) {
  doc.autoTable({
    startY,
    head: [head],
    body: rows,
    theme: "plain",
    styles: { font: PDF_FONT, fontSize: 8.6, cellPadding: 2.8, textColor: PDF_TEXT, lineColor: PDF_HAIRLINE, lineWidth: 0.15 },
    headStyles: { font: PDF_FONT, fillColor: EXPORT_SECTION_COLORS[colorKey], textColor: 255, fontStyle: "bold", lineWidth: 0 },
    alternateRowStyles: { fillColor: PDF_ZEBRA },
    columnStyles,
    margin: { left: 14, right: 14, top: PDF_SECTION_TOP_MARGIN, bottom: PDF_TABLE_BOTTOM_MARGIN },
    // Explicit, not just relying on autoTable's default: a long section
    // (e.g. a week of food logs) that spans multiple pages repeats its own
    // column header at the top of each continuation page, so no page ever
    // shows orphaned data rows with no header in sight above them.
    showHead: "everyPage",
    // autoTable's default ("auto") can still split an individual row right
    // at a page boundary when its tallest cell wraps to a second line (e.g.
    // a "26 Jul\n2026" date, or a long food/meal name) — the row's other
    // cells render on the earlier page while that one wrapped line spills
    // alone onto the next, with nothing else beside it (verified by
    // rendering a real multi-page export and inspecting the page break).
    // "avoid" keeps a wrapped row's lines together and moves the whole row
    // to the next page instead.
    rowPageBreak: "avoid",
    // A column's alignment has to be restated for its header cell:
    // columnStyles doesn't reach the head section, so every right-aligned
    // numeric column used to sit under a left-aligned header — the header
    // word at one end of the cell and its numbers at the other, on every
    // table in the report. Applied here rather than per section so the whole
    // document is fixed at once and a new section can't reintroduce it.
    didParseCell: (data) => {
      if (data.section === "head") {
        const halign = columnStyles?.[data.column.index]?.halign;
        if (halign) data.cell.styles.halign = halign;
      }
      didParseCell?.(data, offset);
    },
    didDrawCell: (data) => didDrawCell?.(data, offset),
  });
}

// A plain stack of tables reads as a raw data dump, not a report — the KPI
// cards below turn it into one. Every stat here is derived entirely from
// data the export already fetched (see downloadExportPdf), so this adds zero
// extra network requests. Averages are computed over active days only (days
// with at least one food/water entry — dailySummaryRows is already exactly
// that set), same "average of days that actually happened" definition
// progress.js's own avg-calories stat uses, not an average over the whole
// calendar window including untouched days.
function computeReportStats(dailySummaryRows, water, weight, workouts, targetCalories) {
  const activeDays = dailySummaryRows.length;
  const avgCalories = activeDays ? dailySummaryRows.reduce((s, d) => s + d.calories, 0) / activeDays : 0;
  const avgProtein = activeDays ? dailySummaryRows.reduce((s, d) => s + d.protein, 0) / activeDays : 0;
  const totalWaterMl = water.reduce((s, w) => s + w.amount_ml, 0);
  // weight is fetched newest-first (backend/routers/weight.py's own
  // ordering) — sort chronologically first so "change" means latest minus
  // earliest in the window, not whatever order the rows happened to arrive.
  let weightChange = null;
  if (weight.length >= 2) {
    const sorted = [...weight].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
    weightChange = sorted[sorted.length - 1].weight_kg - sorted[0].weight_kg;
  }
  const totalSets = workouts.reduce((s, w) => s + (w.sets || []).length, 0);
  return { activeDays, avgCalories, avgProtein, totalWaterMl, weightChange, workoutsCount: workouts.length, totalSets, targetCalories };
}

const PDF_KPI_CARD_H = 27;
const PDF_KPI_GAP = 5;

// One "widget" card: icon medallion, big value, muted tracked-caps label,
// and EITHER a thin progress bar (avg-vs-target, only when a target exists)
// OR a one-line colored sub-note — never both, since they'd otherwise land
// on top of each other at this card height. A faux drop-shadow (a second,
// slightly offset rounded rect painted first, in a darker paper tone) gives
// the flat card real depth without relying on jsPDF's opacity/GState API,
// which the SRI-pinned CDN build isn't guaranteed to expose identically
// across jsPDF versions.
function drawKpiCard(doc, { x, y, w, h, colorKey, label, value, sub, progress }) {
  const color = PDF_METRIC_COLORS[colorKey];
  doc.setFillColor(...PDF_SHADOW);
  doc.roundedRect(x + 0.6, y + 0.9, w, h, 2.6, 2.6, "F");
  doc.setFillColor(...PDF_PAPER);
  doc.setDrawColor(...PDF_PAPER_BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2.6, 2.6, "FD");

  const bcx = x + 8.5;
  const bcy = y + 8.6;
  doc.setFillColor(...color);
  doc.circle(bcx, bcy, 4.4, "F");
  drawIcon(doc, colorKey, bcx, bcy);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...PDF_TEXT);
  doc.text(value, x + 16, y + 10.6);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...PDF_MUTED);
  doc.text(label.toUpperCase(), x + 16, y + 15.4, { charSpace: 0.4 });

  if (typeof progress === "number") {
    const barY = y + 19.4;
    const barX = x + 8.5;
    const barW = w - 17;
    doc.setFillColor(...PDF_PAPER_BORDER);
    doc.roundedRect(barX, barY, barW, 1.7, 0.85, 0.85, "F");
    doc.setFillColor(...color);
    doc.roundedRect(barX, barY, barW * Math.min(1, Math.max(0.04, progress)), 1.7, 0.85, 0.85, "F");
  } else if (sub) {
    doc.setFontSize(7.8);
    doc.setTextColor(...color);
    doc.text(sub, x + 8.5, y + 21.8);
  }
}

// 3x2 grid of independent cards (not one big card split into columns) —
// real gaps between them read as distinct widgets, the "modern card/widget
// styles" this replaced the flat Report Summary card with.
function drawKpiGrid(doc, y, cards) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const cols = 3;
  const cardW = (pageWidth - 28 - PDF_KPI_GAP * (cols - 1)) / cols;
  cards.forEach((card, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    drawKpiCard(doc, { ...card, x: 14 + col * (cardW + PDF_KPI_GAP), y: y + row * (PDF_KPI_CARD_H + PDF_KPI_GAP), w: cardW, h: PDF_KPI_CARD_H });
  });
  const rows = Math.ceil(cards.length / cols);
  return y + rows * (PDF_KPI_CARD_H + PDF_KPI_GAP) + 6;
}

const PDF_HEADER_HEIGHT = 46;

// A flat fill read as a plain banner — this fakes a subtle vertical gradient
// (jsPDF has no native gradient fill reliable across export targets) with a
// stack of thin rects interpolating color, cheap enough to not be worth a
// canvas pattern for a one-time header band.
function drawGradientBand(doc, x, y, w, h, colorTop, colorBottom, steps = 32) {
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    doc.setFillColor(
      Math.round(colorTop[0] + (colorBottom[0] - colorTop[0]) * t),
      Math.round(colorTop[1] + (colorBottom[1] - colorTop[1]) * t),
      Math.round(colorTop[2] + (colorBottom[2] - colorTop[2]) * t),
    );
    doc.rect(x, y + (h * i) / steps, w, h / steps + 0.5, "F");
  }
}

// The cover band: a stamped-medallion logo mark + tracked "IRON LOG"
// wordmark (echoing the app's own weight-plate branding), the report's real
// headline, a right-aligned "generated at" timestamp, and a row of pill
// chips summarizing the report's scope — replacing the old single line of
// plain "Data export — {range}" text with an actual designed cover.
function drawReportHeader(doc, { title, eyebrow, generatedLine, chips }) {
  const pageWidth = doc.internal.pageSize.getWidth();
  drawGradientBand(doc, 0, 0, pageWidth, PDF_HEADER_HEIGHT, PDF_INK, PDF_INK_2);
  doc.setFillColor(...PDF_BRASS);
  doc.rect(0, PDF_HEADER_HEIGHT - 0.9, pageWidth, 0.9, "F");

  const mcx = 14 + 5.2;
  const mcy = 13.5;
  doc.setDrawColor(...PDF_BRASS);
  doc.setLineWidth(0.5);
  doc.circle(mcx, mcy, 5.2, "S");
  doc.setFillColor(...PDF_BRASS);
  doc.circle(mcx, mcy, 3.2, "F");
  drawIcon(doc, "workouts", mcx, mcy, PDF_INK);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(...PDF_BRASS_SOFT);
  doc.text("IRON LOG", mcx + 9, mcy - 1.3, { charSpace: 1.1 });

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(title, mcx + 9, mcy + 5.6);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...PDF_BRASS_SOFT);
  doc.text(eyebrow, pageWidth - 14, 10.5, { align: "right", charSpace: 1 });
  doc.setFontSize(9);
  doc.setTextColor(210, 213, 222);
  doc.text(generatedLine, pageWidth - 14, 16, { align: "right" });

  let cx = 14;
  const chipY = PDF_HEADER_HEIGHT - 10;
  doc.setFontSize(8.4);
  chips.forEach((label) => {
    const w = doc.getTextWidth(label) + 9;
    doc.setFillColor(...PDF_INK_2);
    doc.roundedRect(cx, chipY, w, 7, 3.5, 3.5, "F");
    doc.setFont(PDF_FONT, "normal");
    doc.setTextColor(224, 226, 232);
    doc.text(label, cx + w / 2, chipY + 4.8, { align: "center" });
    cx += w + 4;
  });

  return PDF_HEADER_HEIGHT + 14;
}

// Combined Fiber/Sugar/Sodium into one muted "Extras" column on the Food Log
// table rather than three more full columns — sugar and sodium are real
// tracked fields (backend/models.py's DailyLogResponse) that had no home in
// the old export at all, but a 12-column table read as a cramped spreadsheet
// long before it read as cluttered data. This keeps every value present
// without three more full-width columns competing with Food/Calories/macros
// for attention.
function formatExtras(l, S) {
  return `${S.extras.fiber} ${Math.round(l.fiber || 0)}g · ${S.extras.sugar} ${Math.round(l.sugar || 0)}g · ${S.extras.sodium} ${Math.round(l.sodium || 0)}mg`;
}

// Reserves enough Source-column width up front for the widest badge label
// this export's language can produce. Needed because didParseCell (see the
// Food Log section below) blanks that column's actual cell text so it
// doesn't render underneath the badge drawSourceBadge paints on top — but
// that means autoTable's own auto-width pass, which only measures rendered
// cell text, never sees the real label and would otherwise size the column
// off the short "Source"/"Sursă" header alone. That's exactly what let a
// wider label (Romanian's "Masă salvată") overflow its cell and bleed off
// the page edge, since it's the rightmost column.
function sourceBadgeColumnWidth(doc, S) {
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(7);
  const widest = Math.max(...Object.values(S.source).map((label) => doc.getTextWidth(label)));
  // widest label + the pill's own 6mm of horizontal padding + the table's
  // cell padding on both sides. That last term is what the badge is inset by
  // now that it sits against the cell's left edge rather than centered in it;
  // without it the widest label ("Masă salvată") would land right back in
  // drawSourceBadge's shrink-then-ellipsize path, which exists as a backstop
  // and should never be reached by a label this export can actually produce.
  return widest + 6 + 2.8 * 2;
}

// Draws the Source pill, clamped to never exceed its own cell width — a hard
// backstop independent of sourceBadgeColumnWidth() above, so even a future
// source value/language longer than anything reserved for still can't push
// the pill past its cell (and, on the rightmost column, off the page).
// Shrinks the font first, then truncates with an ellipsis, before ever
// letting the pill itself exceed maxW. Font/size are set BEFORE measuring
// (not after, as before) so the measured width always matches what's drawn.
function drawSourceBadge(doc, data, S) {
  const raw = data.cell.raw;
  const label = S.source[raw] || raw;
  const color = SOURCE_BADGE_COLORS[raw] || PDF_MUTED;

  const maxW = data.cell.width - 2.8 * 2;
  doc.setFont(PDF_FONT, "bold");
  let fontSize = 7;
  doc.setFontSize(fontSize);
  let text = label;
  let textW = doc.getTextWidth(text);
  const minFontSize = 5.5;
  while (textW + 6 > maxW && fontSize > minFontSize) {
    fontSize -= 0.5;
    doc.setFontSize(fontSize);
    textW = doc.getTextWidth(text);
  }
  if (textW + 6 > maxW) {
    while (text.length > 1 && doc.getTextWidth(text + "…") + 6 > maxW) {
      text = text.slice(0, -1);
    }
    text += "…";
    textW = doc.getTextWidth(text);
  }

  const w = Math.min(textW + 6, maxW);
  const bx = data.cell.x + 2.8;
  const by = data.cell.y + (data.cell.height - 5) / 2;
  doc.setFillColor(...color);
  doc.roundedRect(bx, by, w, 5, 2.5, 2.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(text, bx + w / 2, by + 3.5, { align: "center" });
}

// A neutral (not good/bad) up/down triangle + signed delta, right-aligned to
// `rightX` and vertically centered on `centerY`. Color only distinguishes
// direction, it never judges it: a rising trend is exactly the goal for a
// user bulking rather than cutting, and a growing arm and a growing waist
// are the same arithmetic with opposite meanings. Shared by the Body Weight
// table's Change column and both delta columns of Body Measurements, so one
// number means one thing across the whole report. Returns the total width
// drawn (triangle + gap + text) so a caller laying out a row of pieces can
// keep walking leftwards from it.
const PDF_DELTA_TRIANGLE_GAP = 3.4;

function drawDeltaValue(doc, { value, unit, rightX, centerY, fontSize = 8.4 }) {
  // Rounded BEFORE the zero test, so a delta that only exists in the
  // decimals this report doesn't print (0.04 kg) renders as the "0.0" it is
  // about to display, with no arrow claiming a direction the page can't show.
  const val = Number(Number(value).toFixed(1));
  const isFlat = val === 0;
  const color = isFlat ? PDF_MUTED : val < 0 ? PDF_DELTA_DOWN : PDF_DELTA_UP;
  const text = `${val > 0 ? "+" : ""}${val.toFixed(1)}${unit ? ` ${unit}` : ""}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(fontSize);
  doc.setTextColor(...color);
  doc.text(text, rightX, centerY + 1.1, { align: "right" });
  const textW = doc.getTextWidth(text);
  if (isFlat) return textW;
  const triCx = rightX - textW - PDF_DELTA_TRIANGLE_GAP;
  const triCy = centerY - 0.3;
  doc.setFillColor(...color);
  if (val < 0) doc.triangle(triCx - 1.1, triCy - 0.9, triCx + 1.1, triCy - 0.9, triCx, triCy + 1.1, "F");
  else doc.triangle(triCx - 1.1, triCy + 1.1, triCx + 1.1, triCy + 1.1, triCx, triCy - 0.9, "F");
  return textW + PDF_DELTA_TRIANGLE_GAP + 1.1;
}

// The cell-level wrapper: same drawing, positioned inside one autoTable cell.
function drawDeltaCell(doc, data, value, unit) {
  drawDeltaValue(doc, {
    value,
    unit,
    // Exactly the table's own horizontal cell padding, so a drawn delta's
    // right edge lands on the same pixel as a typed cell's would — including
    // its right-aligned column header directly above it.
    rightX: data.cell.x + data.cell.width - 2.8,
    centerY: data.cell.y + data.cell.height / 2,
  });
}

function drawWeightDelta(doc, data) {
  drawDeltaCell(doc, data, Number(data.cell.raw), "kg");
}

// A measurement group's total change, drawn as a white pill so it reads as
// the group's headline number rather than one more delta among the rows
// underneath it — the row-level deltas below are the same shape WITHOUT the
// pill, which is exactly the hierarchy intended. White (not a tinted fill)
// because it sits on the group header's own tinted band, where a second tint
// would muddy both. Returns the pill's width, for right-to-left layout.
function drawDeltaPill(doc, { value, unit, rightX, centerY }) {
  const val = Number(Number(value).toFixed(1));
  const text = `${val > 0 ? "+" : ""}${val.toFixed(1)}${unit ? ` ${unit}` : ""}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8);
  const textW = doc.getTextWidth(text);
  const hasArrow = val !== 0;
  const innerW = textW + (hasArrow ? PDF_DELTA_TRIANGLE_GAP + 2.2 : 0);
  const w = innerW + 6;
  const h = 6;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(rightX - w, centerY - h / 2, w, h, 3, 3, "F");
  drawDeltaValue(doc, { value: val, unit, rightX: rightX - 3, centerY, fontSize: 8 });
  return w;
}

// A measurement group's readings as a small line, drawn straight into the
// group header row. It answers "which way is this going" before any number
// is read — the one question a column of dates and values makes you do work
// to answer. Deliberately unlabelled and unaxed: it's a shape, not a chart,
// and the exact values are on the rows directly beneath it.
function drawMeasurementSparkline(doc, values, { x, y, w, h, color }) {
  if (values.length < 2) return;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const points = values.map((v, i) => [
    x + (i / (values.length - 1)) * w,
    // An unchanged measurement has no meaningful vertical position, so it
    // gets the middle of the band rather than a divide-by-zero.
    range === 0 ? y + h / 2 : y + h - ((v - min) / range) * h,
  ]);
  doc.setDrawColor(...color);
  doc.setLineWidth(0.45);
  for (let i = 1; i < points.length; i++) {
    doc.line(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  // The latest reading gets a dot, so the line has a readable "you are here"
  // end rather than just stopping.
  const last = points[points.length - 1];
  doc.setFillColor(...color);
  doc.circle(last[0], last[1], 0.75, "F");
}

// Shrinks `text` until it fits `maxW` at the CURRENTLY SET font/size,
// ellipsizing rather than letting it run into whatever is drawn beside it.
// The caller sets the font first (same discipline as drawSourceBadge's own
// measure-after-setting-the-font fix) because getTextWidth measures with
// whatever is currently set, not with what the caller intended.
function fitTextToWidth(doc, text, maxW) {
  if (doc.getTextWidth(text) <= maxW) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxW) out = out.slice(0, -1);
  return `${out}…`;
}

// Base widths for Body Measurements' six columns, in mm: Date / Time /
// Value / Unit / Change / Since start. Sized for the content each holds
// ("12 Sep 2026", "14:32", "82.5", "cm", "+2.5", "-3.0" — deltas carry no
// unit, since the Unit column already states it once per row), then widened
// at render time by measurementColumnWidths below for whichever language's
// headers are longer.
// The RATIO the six columns are sized in, not their final millimetres: Date /
// Time / Value / Unit / Change / Since start. Every section in this report is
// full-bleed, so this one is too — the numbers below are scaled up to fill
// the page's full text width, keeping these proportions. They're stated as
// real widths rather than plain weights because each is also a FLOOR: no
// column may end up narrower than its own header needs.
const MEASUREMENT_COLUMN_WIDTHS = [36, 20, 26, 20, 34, 36];

// Explicit widths, rather than autoTable's own auto-width pass. Two reasons,
// and neither is cosmetic: the content here is uniformly short (a date, a
// clock time, a number, a unit), so measuring it would size the columns off
// the header text and then stretch the leftovers unevenly; and the section
// is cut into one table per page (see planPageBreaks), where a fresh
// auto-measured table could legitimately land on slightly different widths
// than the page before it, so a group's rows would stop lining up with the
// same group's rows overleaf.
//
// Each column is floored at its own header's measured width plus the cell
// padding on both sides — measured at the head row's real font and size, the
// same discipline drawSourceBadge needed — and the remaining page width is
// then shared out in proportion, so the table fills the page exactly like
// every other section's does.
function measurementColumnWidths(doc, head, units, availableWidth) {
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8.6);
  const widths = MEASUREMENT_COLUMN_WIDTHS.map((w, i) => Math.max(w, doc.getTextWidth(head[i]) + 2.8 * 2 + 1));
  // The unit is free text up to 10 characters (models.py's MeasurementCreate),
  // so "centimetri" is a legal value even though the form's placeholder says
  // "cm". Widening the column to whatever this export actually contains keeps
  // every row exactly one line tall, which is what the page planning above
  // assumes when it works out where this table's pages break.
  doc.setFont(PDF_FONT, "normal");
  const widestUnit = units.reduce((widest, unit) => Math.max(widest, doc.getTextWidth(unit || "")), 0);
  widths[3] = Math.max(widths[3], widestUnit + 2.8 * 2 + 1);

  const natural = widths.reduce((sum, w) => sum + w, 0);
  if (availableWidth <= natural) return widths;
  const scale = availableWidth / natural;
  const scaled = widths.map((w) => w * scale);
  // The last column takes the rounding remainder, so the widths sum to the
  // available width EXACTLY. Left to floating-point drift, the table's right
  // edge would sit a fraction of a millimetre off the section header's rule
  // and the footer above it — visible as a hairline overhang on a table this
  // wide.
  scaled[scaled.length - 1] = availableWidth - scaled.slice(0, -1).reduce((sum, w) => sum + w, 0);
  return scaled;
}

// One measurement group's header band: the name on the left with a muted
// "how many readings, since when" line beside it, and on the right the three
// things someone opening this report actually wants from a measurement —
// which way it's going (sparkline), where it is now (latest value), and how
// far it has moved overall (the pill). Everything is laid out right-to-left
// from the band's right edge, so the name absorbs whatever width is left
// over instead of the summary being pushed off the page by a long name.
const MEASUREMENT_GROUP_ROW_H = 9.5;
// The sparkline takes a share of the band rather than a fixed width, so it
// uses the room a full-bleed table actually has, and still degrades to
// something readable if this section is ever laid out narrower. Clamped at
// both ends: below ~24mm a six-point line is a smudge, and past ~46mm it
// stops reading as a glance and starts competing with the numbers beside it.
const MEASUREMENT_SPARKLINE_MIN_W = 24;
const MEASUREMENT_SPARKLINE_MAX_W = 46;
// Below this, the muted meta line is dropped rather than squeezed — a
// truncated name is a name, a truncated "6 readings · since 12 Jul" is noise.
const MEASUREMENT_META_MIN_NAME_W = 26;

function drawMeasurementGroupHeader(doc, data, group, S, lang) {
  const { cell } = data;
  const accent = EXPORT_SECTION_COLORS.measurements;
  const centerY = cell.y + cell.height / 2;

  // A short accent bar at the band's left edge — the same "new group starts
  // here" signal the medallion gives a section, one level down.
  doc.setFillColor(...accent);
  doc.roundedRect(cell.x + 1.6, cell.y + 1.6, 1.3, cell.height - 3.2, 0.65, 0.65, "F");

  const left = cell.x + 6;
  let cursor = cell.x + cell.width - 3.5;

  if (group.totalChange !== null) {
    cursor -= drawDeltaPill(doc, { value: group.totalChange, unit: group.unit, rightX: cursor, centerY }) + 3;
  }

  const latestText = `${formatMeasurementNumber(group.latest.value)} ${group.latest.unit}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...PDF_TEXT);
  doc.text(latestText, cursor, centerY + 1.2, { align: "right" });
  cursor -= doc.getTextWidth(latestText) + 5;

  // Two points are a line segment, not a trend — the sparkline waits for a
  // third reading rather than drawing a shape that can only ever slope one
  // way. Mixed units get no line at all (see buildMeasurementGroups).
  if (group.sameUnit && group.entries.length >= 3) {
    const sparklineW = Math.min(
      MEASUREMENT_SPARKLINE_MAX_W,
      Math.max(MEASUREMENT_SPARKLINE_MIN_W, cell.width * 0.16),
    );
    drawMeasurementSparkline(
      doc,
      group.entries.map((m) => Number(m.value)),
      { x: cursor - sparklineW, y: centerY - 3, w: sparklineW, h: 6, color: accent },
    );
    cursor -= sparklineW + 6;
  }

  const meta =
    group.entries.length === 1
      ? S.measurementGroup.single
      : `${S.measurementGroup.readings(group.entries.length)} · ${S.measurementGroup.since(
          formatPdfDate(formatCalendarDate(group.first.logged_at), lang),
        )}`;
  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.6);
  const metaW = doc.getTextWidth(meta);
  const roomForName = cursor - left;
  const showMeta = roomForName - metaW - 4 >= MEASUREMENT_META_MIN_NAME_W;

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...PDF_TEXT);
  const name = fitTextToWidth(doc, group.name, showMeta ? roomForName - metaW - 4 : roomForName);
  doc.text(name, left, centerY + 1.2);

  if (showMeta) {
    const nameW = doc.getTextWidth(name);
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_MUTED);
    doc.text(meta, left + nameW + 4, centerY + 1.1);
  }
}

// RPE is a 1-10 exertion scale — color-coding it (green/amber/red as effort
// climbs) makes a page of sets scannable for "which sets were actually
// hard" without reading every number.
function drawRpeBadge(doc, data) {
  const rpe = Number(data.cell.raw);
  const color = rpe >= 9 ? PDF_DANGER : rpe >= 7 ? PDF_METRIC_COLORS.streak : PDF_METRIC_COLORS.workouts;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8);
  doc.setTextColor(...color);
  doc.text(String(rpe), data.cell.x + data.cell.width - 2.8, data.cell.y + data.cell.height / 2 + 1.2, { align: "right" });
}

async function buildExportPdf(logs, water, weight, measurements, workouts, days, lang, targets) {
  const S = PDF_STRINGS[lang];
  const rangeLabel = { 2: S.range2, 3: S.range3, 7: S.range7 }[days] || S.range7;

  const { jsPDF } = window.jspdf;
  // Landscape, not portrait: the Food Log section alone has 10 columns
  // (Date/Time/Food/Weight/Calories/Protein/Carbs/Fats/Extras/Source), and
  // Romanian's longer header words (Carbohidrați, Greutate) push portrait's
  // ~182mm usable width past the point where autoTable can lay out every
  // column on one line — headers AND data cells (dates, times) started
  // wrapping mid-word/mid-value, verified by actually rendering both language
  // variants. Landscape's ~269mm usable width fits every column on a single
  // line in both languages, which is what makes this read as a clean report
  // instead of a cramped spreadsheet screenshot.
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  await registerPdfFonts(doc);
  const pageWidth = doc.internal.pageSize.getWidth();

  const dailySummaryRows = buildDailySummaryRows(logs, water);
  const generatedNow = new Date().toISOString();

  let y = drawReportHeader(doc, {
    title: S.reportTitle,
    eyebrow: S.eyebrow,
    generatedLine: `${S.generated} ${formatPdfDate(generatedNow, lang)}, ${formatTimeOfDay(generatedNow)}`,
    chips: [rangeLabel, S.chipEntries(logs.length), S.chipActiveDays(dailySummaryRows.length)],
  });

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8.6);
  doc.setTextColor(...PDF_MUTED);
  doc.text(S.summaryLabel.toUpperCase(), 14, y, { charSpace: 0.6 });
  y += 6;

  // Every stat here is derived entirely from data the export already
  // fetched (see downloadExportPdf), so this adds zero extra requests.
  const stats = computeReportStats(dailySummaryRows, water, weight, workouts, targets?.daily_calories);
  const calValue = stats.targetCalories
    ? `${Math.round(stats.avgCalories).toLocaleString()} / ${Math.round(stats.targetCalories).toLocaleString()}`
    : `${Math.round(stats.avgCalories).toLocaleString()}`;
  const weightValue =
    stats.weightChange === null
      ? S.reportSummary.noData
      : `${stats.weightChange > 0 ? "+" : ""}${stats.weightChange.toFixed(1)} kg`;

  y = drawKpiGrid(doc, y, [
    {
      colorKey: "calories",
      label: S.reportSummary.avgCalories,
      value: calValue,
      progress: stats.targetCalories ? stats.avgCalories / stats.targetCalories : undefined,
    },
    { colorKey: "protein", label: S.reportSummary.avgProtein, value: `${Math.round(stats.avgProtein)} g` },
    { colorKey: "water", label: S.reportSummary.totalWater, value: `${(stats.totalWaterMl / 1000).toFixed(1)} L` },
    {
      colorKey: "weight",
      label: S.reportSummary.weightChange,
      value: weightValue,
      sub: stats.weightChange === null ? undefined : S.reportSummary.weightChangeSub,
    },
    { colorKey: "workouts", label: S.reportSummary.workoutsLogged, value: `${stats.workoutsCount} · ${stats.totalSets} ${S.reportSummary.setsLabel}` },
    { colorKey: "streak", label: S.reportSummary.daysActive, value: `${stats.activeDays} / ${days}` },
  ]);

  // Sorted defensively here rather than trusted from the API response: GET
  // /logs orders by logged_at desc, which is NOT guaranteed to keep same-
  // log_date entries contiguous (log_date is a separately-assigned calendar
  // day from the day-lock system, backend/routers/day.py — it can drift from
  // a naive UTC reading of logged_at). log_date desc is the primary sort key
  // so every group below is guaranteed contiguous; logged_at desc breaks
  // ties within a day so each group's own rows are newest-time-first too.
  const sortedLogs = [...logs].sort((a, b) => b.log_date.localeCompare(a.log_date) || new Date(b.logged_at) - new Date(a.logged_at));

  // 9 columns: Time/Food/Weight/Calories/Protein/Carbs/Fats/Extras/Source —
  // "Date" is dropped from every row and shown once per group instead, via a
  // shaded divider row (same mechanic the Training Log section below uses
  // for its session dividers, PDF_DIVIDER — see workoutDividerRows/
  // workoutBody further down — tinted with this table's own accent instead
  // of a flat gray, see PDF_FOOD_DATE_DIVIDER's comment).
  const FOOD_LOG_COLUMNS = 9;
  const foodDateDividerRows = new Set();
  const foodLogBody = [];
  let lastLogDate = null;
  sortedLogs.forEach((l) => {
    if (l.log_date !== lastLogDate) {
      lastLogDate = l.log_date;
      foodDateDividerRows.add(foodLogBody.length);
      foodLogBody.push([
        { content: formatPdfDate(l.log_date, lang), colSpan: FOOD_LOG_COLUMNS, styles: { fillColor: PDF_FOOD_DATE_DIVIDER, textColor: PDF_TEXT, fontStyle: "bold", fontSize: 8.6, halign: "left" } },
      ]);
    }
    foodLogBody.push([
      formatTimeOfDay(l.logged_at),
      l.food_name,
      Math.round(l.weight_g),
      Math.round(l.calories),
      l.protein,
      l.carbs,
      l.fats,
      formatExtras(l, S),
      l.source,
    ]);
  });

  y = addExportSection(doc, {
    ...S.sections.food,
    colorKey: "food",
    count: S.counts.entries(logs.length),
    rows: foodLogBody,
    columnStyles: {
      2: { halign: "right" },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { fontSize: 7.4, textColor: PDF_MUTED },
      8: { halign: "left", cellWidth: sourceBadgeColumnWidth(doc, S) },
    },
    // Source is rendered as a colored pill, not plain text — didParseCell
    // blanks the default text so it doesn't draw underneath the badge,
    // didDrawCell then paints the badge using the cell's own raw value. Both
    // hooks skip date-divider rows first (row-index membership, same check
    // the Training Log section uses for its own divider rows) — colSpan
    // already means column.index never reaches 8 on a divider row, but the
    // explicit check is kept for the same belt-and-suspenders reason the
    // Training Log's didDrawCell keeps it too.
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (foodDateDividerRows.has(data.row.index)) {
        data.row.height = 8;
      } else if (data.column.index === 8) {
        data.cell.text = [];
      }
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 8 && !foodDateDividerRows.has(data.row.index)) {
        drawSourceBadge(doc, data, S);
      }
    },
    y,
  });

  // Water is deliberately NOT a separate raw per-entry section here — for a
  // 7-day export that could mean dozens of individual "+250ml" rows, which
  // ate a disproportionate amount of report space for the least useful level
  // of detail. A per-day total (the "Water (ml)" column below) plus the
  // report-wide total in the KPI grid above already cover what anyone
  // reviewing this export actually wants to know.
  //
  // Wraps up the nutrition side (Food Log above) before moving on to
  // body/training data below — one rolled-up row per calendar day.
  y = addExportSection(doc, {
    ...S.sections.summary,
    colorKey: "summary",
    count: S.counts.days(dailySummaryRows.length),
    rows: dailySummaryRows.map((day) => [
      formatPdfDate(day.date, lang),
      Math.round(day.calories),
      Math.round(day.protein),
      Math.round(day.carbs),
      Math.round(day.fats),
      Math.round(day.fiber),
      day.water_ml,
    ]),
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
    y,
  });

  // Sorted chronologically (weight is fetched newest-first — see
  // computeReportStats above) so the table reads top-to-bottom as an actual
  // trend, and so each row's own Change column can diff against the row
  // directly above it.
  const sortedWeight = [...weight].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
  y = addExportSection(doc, {
    ...S.sections.weight,
    colorKey: "weight",
    count: S.counts.entries(sortedWeight.length),
    rows: sortedWeight.map((w, i) => [
      formatPdfDate(formatCalendarDate(w.logged_at), lang),
      w.weight_kg,
      i === 0 ? "" : w.weight_kg - sortedWeight[i - 1].weight_kg,
    ]),
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 2 && data.cell.raw !== "") data.cell.text = [];
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 2 && data.cell.raw !== "") drawWeightDelta(doc, data);
    },
    y,
  });

  // Always the full history, unlike Food Log/Water/Daily Summary above:
  // measurements aren't part of the 7-day retention window (see
  // sql/schema.sql), so filtering them down to the same short range would
  // hide most of a user's actual measurement history for no reason.
  //
  // Grouped by measurement name (buildMeasurementGroups), one shaded band
  // per name followed by that name's own readings oldest-first, each row
  // carrying its step change and its running total against the group's first
  // reading. The old layout was one flat newest-first list across every
  // name, which is the order the rows were CREATED in, not an order anyone
  // reads them in: measurements are taken a couple at a time, weeks apart,
  // so two readings of the same body part were routinely separated by
  // everything else logged in between.
  const measurementGroups = buildMeasurementGroups(measurements);
  const MEASUREMENT_COLUMNS = 6;
  // Which row is a group band, and what each data row's two deltas are —
  // both drawn by hand in didDrawCell (the deltas as an arrow + signed
  // number, the band as a whole small layout), so neither can be carried in
  // the cell's own text. Keyed by row index, same mechanic as the Food Log's
  // date dividers and the Training Log's session dividers.
  const measurementBandRows = new Map();
  const measurementDeltaRows = new Map();
  const measurementBody = [];
  measurementGroups.forEach((group) => {
    measurementBandRows.set(measurementBody.length, group);
    measurementBody.push([
      {
        content: "",
        colSpan: MEASUREMENT_COLUMNS,
        styles: { fillColor: PDF_MEASUREMENT_GROUP_DIVIDER, minCellHeight: MEASUREMENT_GROUP_ROW_H },
      },
    ]);
    group.entries.forEach((m, i) => {
      const previous = i === 0 ? null : group.entries[i - 1];
      measurementDeltaRows.set(measurementBody.length, {
        // A step whose two readings were recorded in different units isn't a
        // number this report can honestly print, so it's left blank rather
        // than subtracting centimetres from inches (see buildMeasurementGroups).
        change: previous && previous.unit === m.unit ? Number(m.value) - Number(previous.value) : null,
        sinceStart: i > 0 && group.first.unit === m.unit ? Number(m.value) - Number(group.first.value) : null,
        unit: m.unit,
      });
      measurementBody.push([
        formatPdfDate(formatCalendarDate(m.logged_at), lang),
        formatTimeOfDay(m.logged_at),
        formatMeasurementNumber(m.value),
        m.unit,
        "",
        "",
      ]);
    });
  });

  // Explicit widths, measured against this language's own header text so a
  // longer Romanian header ("De la început") can only ever widen a column,
  // never wrap inside it — the same reasoning as sourceBadgeColumnWidth
  // above, applied to every column at once. Scaled to the same full text
  // width every other section uses, so this table's edges line up with the
  // Daily Summary above it and the Training Log below it.
  const measurementHeadWidths = measurementColumnWidths(
    doc,
    S.sections.measurements.head,
    measurements.map((m) => m.unit),
    pageWidth - 14 * 2,
  );

  y = addExportSection(doc, {
    ...S.sections.measurements,
    colorKey: "measurements",
    count: S.counts.measurements(measurementGroups.length, measurements.length),
    rows: measurementBody,
    // The report-wide rule (see its own comment above addExportSection): the
    // date, the clock time and the unit are labels, so they sit left; the
    // value and both deltas are quantities, so they sit right and line up on
    // their last digit down the page. Every header takes its column's
    // alignment with it, since addExportTable restates halign for the head
    // row — so no header is offset from the data underneath it.
    columnStyles: {
      0: { cellWidth: measurementHeadWidths[0], halign: "left" },
      1: { cellWidth: measurementHeadWidths[1], halign: "left", textColor: PDF_MUTED, fontSize: 8 },
      2: { cellWidth: measurementHeadWidths[2], halign: "right", fontStyle: "bold" },
      3: { cellWidth: measurementHeadWidths[3], halign: "left", textColor: PDF_MUTED },
      4: { cellWidth: measurementHeadWidths[4], halign: "right" },
      5: { cellWidth: measurementHeadWidths[5], halign: "right" },
    },
    // A band must never be the last row on a page with its own readings
    // stranded on the next one — see planPageBreaks. Row heights are stated
    // here because this section is the one that knows its own: a band is
    // pinned to MEASUREMENT_GROUP_ROW_H by its minCellHeight, every other row
    // is one line at the table's own font size.
    rowHeights: measurementBody.map((_, i) =>
      measurementBandRows.has(i) ? MEASUREMENT_GROUP_ROW_H : pdfRowHeight(doc, 8.6),
    ),
    keepWithNext: new Set(measurementBandRows.keys()),
    // `offset` is where this chunk starts in the full body — the maps above
    // are keyed by the row's index in that body, not in whichever per-page
    // table it ended up in.
    didParseCell: (data, offset) => {
      if (data.section !== "body") return;
      if (measurementBandRows.has(data.row.index + offset)) return;
      // Both delta columns are drawn, not typed — blank the text so nothing
      // renders underneath the arrow + number painted in didDrawCell.
      if (data.column.index === 4 || data.column.index === 5) data.cell.text = [];
    },
    didDrawCell: (data, offset) => {
      if (data.section !== "body") return;
      const band = measurementBandRows.get(data.row.index + offset);
      if (band) {
        // colSpan means the whole band arrives as column 0's cell; the guard
        // is kept anyway, same belt-and-braces as the Training Log's own.
        if (data.column.index === 0) drawMeasurementGroupHeader(doc, data, band, S, lang);
        return;
      }
      const deltas = measurementDeltaRows.get(data.row.index + offset);
      if (!deltas) return;
      if (data.column.index === 4 && deltas.change !== null) drawDeltaCell(doc, data, deltas.change, "");
      if (data.column.index === 5 && deltas.sinceStart !== null) drawDeltaCell(doc, data, deltas.sinceStart, "");
    },
    y,
  });

  // Same "always full history" reasoning as measurements above — training
  // history is also kept indefinitely (see sql/schema.sql's workout_sessions
  // comment), capped server-side at MAX_SESSION_ROWS rather than day-ranged.
  // Grouped by session with a shaded divider row (name, date, calories
  // burned) rather than the old design's flat one-row-per-set table with a
  // "Session kcal" column populated only on each session's first row — that
  // read as an artifact/near-bug (a mostly-empty column), not a deliberate
  // design choice, once actually looked at on a rendered page.
  const sortedSessions = [...workouts].sort(
    (a, b) => new Date(a.session_date) - new Date(b.session_date) || new Date(a.started_at) - new Date(b.started_at),
  );
  const workoutDividerRows = new Set();
  const workoutBody = [];
  let sessionsWithSets = 0;
  sortedSessions.forEach((session) => {
    const sets = [...(session.sets || [])].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
    if (!sets.length) return;
    sessionsWithSets += 1;
    const label = [
      session.name || S.workoutFallbackName,
      formatPdfDate(formatCalendarDate(session.started_at), lang),
      session.calories_burned ? `${Math.round(session.calories_burned)} kcal` : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
    workoutDividerRows.add(workoutBody.length);
    workoutBody.push([{ content: label, colSpan: 6, styles: { fillColor: PDF_DIVIDER, textColor: PDF_TEXT, fontStyle: "bold", fontSize: 8.6, halign: "left" } }]);
    sets.forEach((set) => {
      workoutBody.push([formatTimeOfDay(set.logged_at), set.exercise_name, set.set_number, set.reps, set.weight_kg, set.rpe ?? ""]);
    });
  });

  addExportSection(doc, {
    ...S.sections.workouts,
    colorKey: "workouts",
    count: S.counts.sessions(sessionsWithSets, stats.totalSets),
    rows: workoutBody,
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (workoutDividerRows.has(data.row.index)) {
        data.row.height = 8;
      } else if (data.column.index === 5 && data.cell.raw !== "") {
        data.cell.text = [];
      }
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 5 && !workoutDividerRows.has(data.row.index) && data.cell.raw !== "") {
        drawRpeBadge(doc, data);
      }
    },
    y,
  });

  const pageCount = doc.internal.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    // A brass rule (echoing the header's own accent) + the tracked brand
    // name on the left turns a bare page number into something that reads
    // as a finished, designed document footer instead of an afterthought
    // stamped in the corner.
    doc.setDrawColor(...PDF_BRASS);
    doc.setLineWidth(0.5);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_MUTED);
    doc.text("IRON LOG", 14, pageHeight - 8, { charSpace: 0.6 });
    doc.text(S.page(i, pageCount), pageWidth - 14, pageHeight - 8, { align: "right" });
  }

  return doc;
}

async function downloadExportPdf(logs, water, weight, measurements, workouts, days, lang, targets) {
  const doc = await buildExportPdf(logs, water, weight, measurements, workouts, days, lang, targets);
  const filename = `iron-log-export-${localDateStr()}.pdf`;
  doc.save(filename);
  // Intercept the just-generated report for the on-device PDF Archive (see
  // pdfArchiveStore.js) — fire-and-forget, same as photoStore's hero-photo
  // writes: this is a best-effort local convenience layered on top of the
  // download above, never something that should delay or fail the export
  // the user actually asked for. doc.output("blob") re-serializes the same
  // in-memory doc doc.save() just used; a second pass over one export-sized
  // PDF is cheap enough that it isn't worth restructuring save() to share it.
  archivePdfReport({ blob: doc.output("blob"), filename, days, lang }).then((record) => {
    if (record) refreshPdfArchiveBadge();
  });
}

// ---------------------------------------------------------------------------
// jsPDF + jspdf-autotable, loaded on demand instead of as static <script>
// tags in index.html — Export PDF is a rare Settings action, but the two
// libraries combined are real weight (100+ KB) that was previously fetched
// and parsed on every single page load for every user, whether they ever
// exported or not. Mirrors the dynamic-script-injection pattern
// frontend/js/auth.js already uses for the (also-optional) Turnstile
// widget, including keeping the same SRI hashes index.html used to pin
// inline — integrity is preserved, just deferred until actually needed.
// jspdf-autotable extends window.jspdf.jsPDF.API, so it must load strictly
// after jspdf itself, not in parallel.
// ---------------------------------------------------------------------------
let pdfLibsPromise = null;

function loadScript(src, integrity) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

function ensurePdfLibsLoaded() {
  if (window.jspdf?.jsPDF?.API?.autoTable) return Promise.resolve();
  if (!pdfLibsPromise) {
    pdfLibsPromise = loadScript(
      "https://cdn.jsdelivr.net/npm/jspdf@3.0.1/dist/jspdf.umd.min.js",
      "sha384-ytX5osgYad9GPnagB0k+CxKTir/bsE7AfpzvCnQ7owfeWuDd+2l2y0PSIqRK+z/2",
    ).then(() =>
      loadScript(
        "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.8/dist/jspdf.plugin.autotable.min.js",
        "sha384-5jk55M0XWoAw7LyhlXJe19ErOr3doBAPzxw9vahPFbvolqWa2yDk4fhHa2zuYeOa",
      ),
    );
  }
  return pdfLibsPromise;
}

el("export-btn").addEventListener("click", async () => {
  const days = Number(el("export-range").value);
  const lang = getActivePillType("export-lang-tabs") === "ro" ? "ro" : "en";
  const btn = el("export-btn");
  btn.disabled = true;
  try {
    const [logs, water, weight, measurements, workouts] = await Promise.all([
      ensurePdfLibsLoaded(),
      api.listLogs(days),
      api.listWaterHistory(days),
      api.listWeight(days),
      api.listMeasurements(),
      api.listWorkoutSessions(),
    ]).then(([, ...rest]) => rest);
    await downloadExportPdf(logs, water, weight, measurements, workouts, days, lang, state.targets);
    showToast(t("export.exportSuccess"), "success");
  } catch (err) {
    showToast(err.message || t("export.exportFailed"), "error");
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// PDF Archive — on-device history of every report Export Data (above) has
// generated (see pdfArchiveStore.js). `pdfArchiveEntries` is this module's
// own lazily-fetched cache of the sheet's current list (metadata only, no
// PDF bytes — see listArchivedReports), the same "re-render from local
// state, refetch on open" convention day-detail-saved-list etc. already use;
// there's no reason to keep it live once the sheet is closed.
// ---------------------------------------------------------------------------
let pdfArchiveEntries = [];
// Cached from the most recent real getArchiveUsageSummary() read — a fixed
// constant in pdfArchiveStore.js, never derived from the current entries, so
// paintPdfArchiveUsage (below) can keep showing it during a purely-local,
// optimistic update without needing its own storage read.
let pdfArchiveMaxCount = 20;

// Paints the Settings row's count badge and (if the archive sheet happens to
// be open) its own usage hint line from whatever {count, totalBytes} the
// caller already has — never reads storage itself. Deliberately separate
// from refreshPdfArchiveBadge below: during the 5s deleteWithUndo window
// (see deleteArchivedReportWithUndo) the record hasn't actually been deleted
// from storage yet, so a storage-truth read at that moment would show the
// item as still present — visibly contradicting the list, which already
// removed it optimistically. Reading count/size off pdfArchiveEntries
// instead keeps both in lockstep, same "trust local state, not the network
// round trip" convention this app's other optimistic updates already follow.
function paintPdfArchiveUsage(count, totalBytes) {
  const badge = el("pdf-archive-count-badge");
  badge.textContent = String(count);
  badge.hidden = count === 0;
  el("pdf-archive-usage-hint").textContent = t("pdfArchive.usageHint", {
    count,
    max: pdfArchiveMaxCount,
    size: formatFileSize(totalBytes),
  });
}

function pdfArchiveEntriesUsage() {
  return { count: pdfArchiveEntries.length, totalBytes: pdfArchiveEntries.reduce((sum, e) => sum + (e.sizeBytes || 0), 0) };
}

// The real, storage-backed refresh — used at boot and right after a fresh
// export, where there's no reason to believe local state has drifted from
// storage. Also refreshes the cached max values above.
async function refreshPdfArchiveBadge() {
  const usage = await getArchiveUsageSummary();
  pdfArchiveMaxCount = usage.maxCount;
  paintPdfArchiveUsage(usage.count, usage.totalBytes);
}

async function refreshPdfArchiveList() {
  pdfArchiveEntries = await listArchivedReports();
  // Ids never collide (see newArchiveId), but a stale sheet-open/close cycle
  // is a fine point to drop any prefetches that never got tapped rather than
  // let the cache grow for the life of the page.
  pdfShareFilePrefetch.clear();
  renderPdfArchive(pdfArchiveEntries);
  refreshPdfArchiveBadge();
}

el("open-pdf-archive-btn").addEventListener("click", () => {
  openSheet("pdf-archive-sheet");
  refreshPdfArchiveList();
});

// Downloads the archived PDF's bytes straight to the device — deliberately
// NOT "open in a new tab via a blob: URL" (an earlier version of this did
// exactly that, via window.open). That approach is fundamentally incompatible
// with this app's CSP, not just a popup-blocker/process-isolation quirk: a
// blob: URL document inherits its Content-Security-Policy from the context
// that created the blob (see the CSP spec's "inherit a policy" algorithm) —
// so a PDF opened that way is still bound by THIS app's strict style-src
// (no 'unsafe-inline', see index.html/CLAUDE.md's frontend security posture,
// deliberately kept that way). The browser's own built-in PDF viewer injects
// its layout/toolbar via inline styles to size itself to the tab — CSP blocks
// every one of them, so the viewer collapses to whatever minimal box survives
// (reported: "10% of a page, just a header, in a tiny scrollable rectangle").
// This isn't fixable by changing how the tab is opened (tried removing
// noopener first — that fixed a real but separate bug, the tab actually
// navigating at all, but didn't touch this CSP-inheritance issue underneath
// it) or by relaxing style-src (that would weaken the CSP for the whole app
// to fix one rarely-used viewer). A real download is immune to all of this:
// once the file lands on disk, it's opened by the OS/browser's own PDF
// handling OUTSIDE this origin entirely, so nothing here constrains it — and
// it's the exact same `<a download>`-plus-blob-URL technique jsPDF's own
// `.save()` already uses for the main Export button, which is why that one
// never had this problem. Works identically across Chrome/Edge/Firefox and
// modern Safari, with no new dependency and no CSP change.
async function downloadArchivedReport(id) {
  const entry = pdfArchiveEntries.find((e) => e.id === id);
  const file = await getArchivedReportFile(id);
  if (!file) {
    showToast(t("pdfArchive.openFailed"), "error");
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = entry?.filename || "report.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safe to revoke right away (unlike a new-tab navigation, the browser reads
  // the blob synchronously when the download starts — there's no async load
  // race to protect against here).
  URL.revokeObjectURL(url);
}

// Native share sheet when the platform actually supports sharing a file
// (mobile Safari/Chrome/Samsung Internet); falls back to the download above
// everywhere else, rather than a dead button — matches this app's
// barcode-scanning convention of never leaving an unsupported action as a
// silent no-op. Unaffected by the CSP issue above: the OS share sheet
// renders the file itself, entirely outside this app's document/CSP.
//
// User-activation is the real constraint here, not feature support. Both
// canShare({files}) and share() require a live "transient activation" token
// from the tap that's still consuming it, and any real async I/O between the
// tap and the share() call can burn through that window before share() ever
// runs — most reliably reproduced on Android in an *installed* PWA (the
// user-reported case: works in a normal browser tab, always falls back to
// download once "installed" and launched standalone), where the OPFS/
// IndexedDB read in getArchivedReportFile() is enough of a real macrotask
// delay to invalidate the gesture every single time, not just flakily. iOS
// Safari has the same underlying constraint, just a more forgiving window in
// practice, which is why this previously read as iOS-only.
//
// The fix is to do that storage read *before* the tap needs it, not after:
// prefetchArchivedShareFile() below is kicked off on pointerdown (fires
// before click, same physical tap, not itself activation-gated) so by the
// time this click handler runs, the read has almost always already resolved
// — the `await` here then settles on a microtask instead of waiting on a
// fresh IndexedDB/OPFS round trip, leaving the tap's activation window
// intact for the share() call that immediately follows. If no prefetch was
// in flight (e.g. a keyboard-triggered click with no preceding pointerdown),
// it falls back to reading inline, same as before — strictly no worse than
// the old behavior, just no longer the common case.
//
// The canShare() check AND the share() call itself are both wrapped in the
// same try/catch, and any failure (not just an unsupported/absent API) falls
// through to the download fallback. AbortError (user dismissed the native
// share sheet) is the one case that intentionally does NOT fall back to
// download — that's a deliberate cancel, not a failure.
const pdfShareFilePrefetch = new Map();

// Builds the exact File the OS share sheet will receive: real bytes wrapped
// fresh with a filename that's guaranteed to end in `.pdf` (entry.filename
// already does — see downloadExportPdf — but re-deriving it here means this
// stays correct even if that ever changes) and an explicit
// `type: "application/pdf"`, since neither the OPFS engine's File (its on-
// disk name is the archive id, not the report filename, and OPFS doesn't
// reliably preserve the blob's MIME type) nor the IndexedDB engine's raw
// Blob (no name at all) is shareable as-is. Mobile share sheets are strict
// about both fields — a missing/wrong extension or MIME type is enough for
// canShare() to quietly return false.
function buildShareableReportFile(entry, blob) {
  if (!entry || !blob) return null;
  const filename = entry.filename?.toLowerCase().endsWith(".pdf") ? entry.filename : `${entry.filename || "report"}.pdf`;
  return new File([blob], filename, { type: "application/pdf" });
}

function prefetchArchivedShareFile(id) {
  if (!id || pdfShareFilePrefetch.has(id)) return;
  const entry = pdfArchiveEntries.find((e) => e.id === id);
  const promise = getArchivedReportFile(id)
    .then((blob) => buildShareableReportFile(entry, blob))
    .catch(() => null);
  pdfShareFilePrefetch.set(id, promise);
}

async function shareArchivedReport(id) {
  const entry = pdfArchiveEntries.find((e) => e.id === id);
  const pending = pdfShareFilePrefetch.get(id);
  pdfShareFilePrefetch.delete(id);
  const file = pending ? await pending : buildShareableReportFile(entry, await getArchivedReportFile(id));
  if (!file) {
    showToast(t("pdfArchive.openFailed"), "error");
    return;
  }
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: entry.filename });
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  await downloadArchivedReport(id);
}

// Same toast-with-5s-undo convention as every other delete in this app (see
// ui.js's deleteWithUndo) — deleteArchivedReport never throws (best-effort,
// like every pdfArchiveStore export), so the revert branch only ever fires
// via an actual Undo tap, not a failed delete.
async function deleteArchivedReportWithUndo(id) {
  await animateItemRemoval("pdf-archive-list", id);
  vibrate(10);
  const previousEntries = pdfArchiveEntries;
  deleteWithUndo({
    removeNow: () => {
      pdfArchiveEntries = pdfArchiveEntries.filter((e) => e.id !== id);
      renderPdfArchive(pdfArchiveEntries);
      const { count, totalBytes } = pdfArchiveEntriesUsage();
      paintPdfArchiveUsage(count, totalBytes);
    },
    restore: () => {
      pdfArchiveEntries = previousEntries;
      renderPdfArchive(pdfArchiveEntries);
      const { count, totalBytes } = pdfArchiveEntriesUsage();
      paintPdfArchiveUsage(count, totalBytes);
    },
    callDelete: () => deleteArchivedReport(id),
    removedToastKey: "pdfArchive.deletedToast",
    revertToastKey: "pdfArchive.deleteFailedToast",
  });
}

// pointerdown fires (and completes hit-testing) before the click's own
// activation-gated work runs, on the same physical tap — starting the
// storage read here, instead of inside the click handler, is what gives
// shareArchivedReport's prefetch cache above a real head start. Not
// activation-gated itself, so kicking off async work here doesn't consume
// anything the later share() call needs.
el("pdf-archive-list").addEventListener("pointerdown", (e) => {
  const btn = e.target.closest("button[data-action='share-report']");
  if (!btn) return;
  const id = btn.closest("[data-id]")?.dataset.id;
  if (id) prefetchArchivedShareFile(id);
});

el("pdf-archive-list").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const id = btn.closest("[data-id]")?.dataset.id;
  if (!id) return;
  if (btn.dataset.action === "download-report") downloadArchivedReport(id);
  else if (btn.dataset.action === "share-report") shareArchivedReport(id);
  else if (btn.dataset.action === "delete-report") {
    pdfShareFilePrefetch.delete(id);
    deleteArchivedReportWithUndo(id);
  }
});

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
setGreeting();
initScan({
  logNewFood: submitNewLog,
  announceLogged: announceLoggedFood,
  // Re-paints Today's Journal once a just-confirmed scan's thumbnail is
  // actually ready in scan.js's cache — the log itself already appeared
  // (the optimistic insert), just without a photo yet until this fires.
  onThumbnailsUpdated: () => render(),
  onReturnToEdit: returnToEditWithMergedIngredients,
});
// Perf audit Phase 2 — initTutorial/initProgress/initAnalytics/initCoachChat/
// initMealSuggester/initDiscover all used to run unconditionally right here,
// at boot. Each now runs from inside its own loadXModule() (top of file)
// instead, the first time that module is actually dynamically imported —
// see each loader's own comment for exactly when that is. initWorkoutDiary/
// initRoutines stay here unchanged (those two modules are still statically
// imported — see the import block's own comment for why).
initWorkoutDiary();
// js/workouts/ must not import switchView (app.js imports IT, so that would
// close a cycle) — the one route it needs is injected here instead.
setOpenTrainTab(() => switchView("train"));
initRoutines();
// analyticsContextBridge (not a direct setAnalyticsContext call) — analytics.js
// isn't loaded yet at this point in a cold boot; the bridge queues this and
// forwards it the moment loadProgressModule() actually loads analytics.js
// (see that loader's own comment).
analyticsContextBridge.push({
  getTargetsPayload: () => (state.targets ? currentTargetsPayload() : null),
  onTargetsUpdated: (updated) => {
    state.targets = updated;
    syncProfileUi(state.targets);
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
initDamageControl({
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
initFastingTimer();
initSheetDragToDismiss();
// System back closes the top sheet, then returns to the dashboard, then
// leaves — see backButton.js. After the sheets are wired, before sign-in.
initBackButton({ closeSheet });
initJournalSwipe();
initTabSwipe();
// Same "zero backend dependency, wire up directly" reasoning as
// initFastingTimer() above — capability detection + DOM wiring only, no
// network/auth involved, so there's no reason to gate this behind sign-in.
initPhotoStore();
initPhotoLightbox();
initPdfArchiveStore().then(refreshPdfArchiveBadge);
// Same "zero backend dependency, wire up directly" reasoning as
// initFastingTimer() above — this is a pure document-level event delegation
// setup (see its own comment in ui.js), so it belongs in the boot sequence
// rather than gated behind sign-in.
initNumericInputGuards();
// Same "zero backend dependency, wire up directly" reasoning as
// initFastingTimer() above — pure DOM/scroll wiring, needed before the auth
// screen's own scroll even happens.
initScrollProgress();

// .view-boot-in (index.html) plays the cold-boot entrance once, then is
// meant to never fire again — its own CSS comment already documents this as
// resting on one specific, empirically-observed (Chrome, 2026) behavior:
// toggling `[hidden]` on an element doesn't restart an already-finished CSS
// animation, "not a spec guarantee — nothing requires every engine to agree,
// now or later." initTabSwipe's armDrag routinely flips #view-dashboard's
// `hidden` back to false mid-gesture (every drag that arms toward it), so on
// any engine where that assumption doesn't hold (mobile Safari/WebKit is
// exactly the kind of engine known to diverge here), `view-in`'s own
// `transform: translateY(...)` keyframe would replay on top of — and, since
// a running CSS animation overrides an inline style for the properties it
// animates, fight with and clobber — the drag's own live `translate3d()`
// tracking, which reads as the view instantly snapping/flashing instead of
// sliding smoothly. Removing the class for good the instant the real
// one-time entrance finishes makes this structurally impossible on every
// engine, instead of quietly depending on today's Chrome behavior.
el("view-dashboard").addEventListener("animationend", (e) => {
  if (e.animationName === "view-in") el("view-dashboard").classList.remove("view-boot-in");
});
initPullToRefresh("view-dashboard", loadAll);

// ---------------------------------------------------------------------------
// Offline banner — a persistent connectivity indicator (see the HTML comment
// above #offline-banner). navigator.onLine can false-positive as "online" on
// some captive-portal setups, but it's still the right primary signal here:
// it's instant and free, and going online is exactly when a drain attempt is
// worth making. updateQueueIndicator() (called from drainWriteQueue's
// `finally`, and once here at boot) is what actually owns the banner's
// visibility once a queue exists — see its own comment for why a non-empty
// queue keeps the banner up even past a premature "online" flip.
// ---------------------------------------------------------------------------
function updateOfflineBanner() {
  el("offline-banner").hidden = navigator.onLine;
  if (navigator.onLine) drainWriteQueue();
}
window.addEventListener("online", updateOfflineBanner);
window.addEventListener("offline", updateOfflineBanner);
updateOfflineBanner();
updateQueueIndicator();

// Safety net for the rare case a real 'online' event never fires even though
// connectivity is back (some mobile OS/browser combinations are unreliable
// about it) — a queue is otherwise silently stuck until the user's next
// online action happens to succeed. Cheap enough to poll: countQueuedWrites()
// is a single IndexedDB read, and drainWriteQueue() itself no-ops instantly
// whenever the queue is already empty.
setInterval(() => {
  if (navigator.onLine) drainWriteQueue();
}, 30000);

initAuth({
  onSignedIn: () => {
    // Checked BEFORE closeAllSheets() below, since that call itself would
    // otherwise look identical to a real dismissal — see scan.js's
    // wasScanSheetOpenBeforeReload() docs for why a `hidden` flip alone can't
    // tell "the user closed it" apart from "the sheet was just never
    // reopened yet on this fresh boot".
    const reopenScanSheet = wasScanSheetOpenBeforeReload();
    closeAllSheets(); // guard against a sheet left open by a previous session
    switchView("dashboard");
    loadAll();
    // Per sign-in, not once at boot — see loadNotificationState's comment.
    loadNotificationState();
    // If this boot came from tapping the Sunday recap push, open that sheet
    // now (after closeAllSheets, so it isn't immediately dismissed) and
    // strip the ?view= param. The sheet fetches its own data, so it doesn't
    // need to wait on loadAll().
    maybeOpenRecapFromDeepLink();
    // Perf audit Phase 2 — tutorial.js is dynamically imported here rather
    // than statically bundled; maybeAutoStartTutorial()'s own internal
    // check (localStorage — has this user already seen it?) decides
    // whether anything visible actually happens. See loadTutorialModule()'s
    // own comment for why this is the one loader triggered from sign-in
    // rather than a tab click.
    loadTutorialModule().then((mod) => mod.maybeAutoStartTutorial());
    // Catches a queue left over from a previous offline session immediately
    // on sign-in, rather than waiting for the next 'online' event or the
    // 30s safety-net poll (see below) to notice it.
    if (navigator.onLine) drainWriteQueue();
    else updateQueueIndicator();
    // The "WhatsApp bug" fix: an installed PWA getting memory-discarded and
    // reloaded while the AI scan sheet was open (see scan.js's DRAFT_KEY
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
    resetNotificationState();
    state = {
      targets: null,
      logs: [],
      water: { total_ml: 0, target_ml: 3000, entries: [] },
      savedMeals: [],
      savedFilters: new Set(),
      // Per-user data — must not survive into the next account's session.
      customFoods: [],
      customFoodsLoaded: false,
      dayState: null,
      editingLogId: null,
    };
    manualTargetDate = null;
    dayDetailDate = null;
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
