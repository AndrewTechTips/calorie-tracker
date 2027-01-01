// Where the app starts (start.ts loads it, once the words are here). It only
// connects: each part asks for what it needs from the others through its init,
// given here, so none has to import them all.
//
// No lazily loaded module may import this file: the build would then put what
// they share into the first download.
import { couldNotOpen } from "./components/couldNotOpen";
import { api } from "./api/api";
import { followNotifications } from "./app/destination";
import { maybeShowTabTip } from "./app/firstRun";
import { initErrorReports } from "./app/errorReports";
import { analyticsContext, initLazy, loadCoach, loadDiscover, loadMealSuggester, loadPantry, loadProgress, loadSettings, pantry } from "./app/lazy";
import { loadAll, retryToast, waitForHome, watchTheDay } from "./app/load";
import { initNewVersion } from "./app/newVersion";
import { render } from "./app/render";
import { initServiceWorker } from "./app/serviceWorker";
import { onSignedIn, onSignedOut } from "./app/session";
import { initAuth } from "./auth/session";
import { setDamageControlHooks } from "./coach/damageModel";
import { openFastingSheet } from "./coach/fastingModel";
import { PetHud } from "./coach/petModel";
import { checkBadges } from "./coach/wardrobe";
import { isBackdropTap } from "./components/backdrop";
import { closeSheet, initSheetDragToDismiss, initSheetEscape, openSheet } from "./components/sheets";
import { showToast } from "./components/toast";
import { initDay } from "./dashboard/day";
import { initOllie } from "./dashboard/ollie";
import { cardKey, initJournal, leaveCard } from "./dashboard/journal";
import { initLogAgain } from "./dashboard/logAgain";
import { initWater } from "./dashboard/water";
import { thisVisit } from "./data/accountStorage";
import { type DayState, setDayState, state, todayDate } from "./data/appState";
import { onExternalUpdate } from "./data/cacheBridge";
import { askToKeepStorage } from "./data/files";
import { initWriteQueue, showQueue } from "./data/writeQueue";
import { initI18n, onLanguageChange } from "./i18n/runtime";
import { t } from "./i18n";
import { initNumericInputGuards } from "./lib/numberInputs";
import { initDayDetail, openDay } from "./log/dayDetail";
import { deleteLog, type FoodLog, initFoodLogs } from "./log/foodLogs";
import { loadCachedFoodNames } from "./log/foodNames";
import { announceLoggedFood, blockIfDayLocked, logEntryAgain, logMealSuggestion, logNow, logSavedItem, submitNewLog } from "./log/logging";
import { initManualSheet, openManualSheet, returnToEdit, withIngredients } from "./log/manualSheet";
import { openPhoto } from "./log/photoViewerStore";
import { askHowToSave, initSaveMeal } from "./log/saveMeal";
import { initScan, openScanSheetFresh } from "./log/scan";
import { initCustomFood, openCustomFood } from "./pantry/customFood";
import { customFoodChanged, deleteCustomFood, deleteSavedMeal, loadCustomFoods, loadPantryMemory, reloadSavedMeals, renderPantry, sweepOrphanedPhotos } from "./pantry/library";
import { initInstallPrompt } from "./settings/installPrompt";
import { initNotifications, releaseDevice } from "./settings/notifications";
import { targetsPayload } from "./settings/targetsPayload";
import { initTheme } from "./settings/theme";
import { initBackButton } from "./shell/backButton";
import { initPullToRefresh } from "./shell/pullRefresh";
import { initRest } from "./shell/rest";
import { initScrollThumb } from "./shell/scrollThumb";
import { type AddChoice, initShell, shellHost, type SettingsSection } from "./shell/shellHost";
import { initTabSwipe } from "./shell/tabSwipe";
import { initViews, subscribeView, switchView, viewEl } from "./shell/views";
import { showHeader } from "./shell/whoIsIn";
import { initTrain, loadWorkoutSessions, onTrainTabOpened, setOpenTrainTab } from "./train/index";
import { getSessions, subscribeSessions } from "./train/sessionsStore";


initErrorReports();

// Before anything is on the screen.
initTheme();
initI18n();
onLanguageChange(() => {
  void showQueue();
  render();
});

// ------------------------------------------------------------------- the state
// Settings (React) writes new targets into the shared cache.
onExternalUpdate((slice, data) => {
  if (slice === "dayState") setDayState(data as DayState);
  else (state as unknown as Record<string, unknown>)[slice] = data;
  if (slice === "pet") PetHud.setHearts(state.pet);
  render();
});
initWater({
  get: () => state.water,
  set: (water) => {
    state.water = water;
    render(undefined, ["water"]);
  },
  dayEnded: () => !!state.dayState?.ended,
  queueChanged: showQueue,
});
initFoodLogs({
  get: () => state.logs,
  set: (logs) => {
    state.logs = logs;
  },
  paint: (highlight) => render(highlight),
  today: todayDate,
  queueChanged: showQueue,
});
async function changeDay(request: () => Promise<DayState>): Promise<void> {
  const here = thisVisit();
  const day = await request();
  if (!here()) return;
  setDayState(day);
  render();
}
initOllie();
subscribeSessions(() => checkBadges({ workouts: getSessions().length }));
initDay({
  openCoach: (at) => shellHost.openCoach(at),
  openTargets: () => shellHost.openSettings("targets"),
  endDay: () => changeDay(api.endDay),
  reopenDay: () => changeDay(api.reopenDay),
});

// ---------------------------------------------------------------- logging food
/** On an ended day there is nothing to add to: no sheet, no camera, no AI. */
function openScan(mode?: "photo" | "describe"): void {
  if (!blockIfDayLocked() && openScanSheetFresh(mode)) openSheet("scan-sheet");
}
initJournal({
  edit: (log) => openManualSheet({ kind: "log", log }),
  remove: (log) => void deleteLog(log, () => leaveCard(cardKey(log))),
  saveAsMeal: askHowToSave,
  openPhoto,
  scan: openScan,
});
initLogAgain({ log: ({ meal, log }) => (meal ? logSavedItem(meal) !== null : logEntryAgain(log)) });
initDayDetail({
  logs: () => state.logs,
  savedMeals: () => state.savedMeals,
  locked: blockIfDayLocked,
  add: (date) => openManualSheet({ kind: "new", date }),
  edit: (log: FoodLog) => openManualSheet({ kind: "log", log }),
  log: (entry) => void logNow(entry),
});
initSaveMeal({ withIngredients, added: reloadSavedMeals });
initCustomFood({ changed: customFoodChanged, forget: (food) => void deleteCustomFood(food) });
initManualSheet();
initScan({
  logNewFood: submitNewLog,
  announceLogged: announceLoggedFood,
  onThumbnailsUpdated: () => render(),
  onReturnToEdit: returnToEdit,
});

// ------------------------------------------------------ what is loaded on demand
initLazy({
  openDay,
  reload: loadAll, // waited for: what is said about a log comes after it
  logSuggestion: logMealSuggestion,
  pantry: {
    logMeal: logSavedItem,
    editMeal: (meal) => openManualSheet({ kind: "meal", meal }),
    deleteMeal: (id) => void deleteSavedMeal(id),
    editCustomFood: openCustomFood,
    deleteCustomFood: (food) => void deleteCustomFood(food),
    newSaved: (type) => openManualSheet({ kind: "newMeal", type }),
    addSavedMeal: reloadSavedMeals,
    back: () => switchView("dashboard"), // it has no button of its own below
  },
});
analyticsContext.push({
  getTargetsPayload: () => (state.targets ? targetsPayload(state.targets) : null),
  onTargetsUpdated: (targets) => {
    state.targets = targets;
    showHeader(targets);
  },
});

// -------------------------------------------------------------- getting around
initViews({
  load(view) {
    if (view === "progress") {
      return loadProgress().then(({ progressMod, analyticsMod }) => {
        if (state.targets) progressMod.renderProgress(state.targets, state.logs, state.savedMeals);
        analyticsMod.renderAnalyticsInsights(); // not waited for
      });
    }
    if (view === "discover") return loadDiscover().then((mod) => mod.onDiscoverTabOpened());
    return undefined;
  },
  opening(view) {
    if (view === "train") onTrainTabOpened();
    if (view === "saved") {
      void loadCustomFoods();
      void sweepOrphanedPhotos();
    }
  },
  shown(view) {
    maybeShowTabTip(view);
    if (view !== "saved") return;
    // The one moment it may change its order: later it would move the card
    // being reached for.
    const enter = (mod: NonNullable<typeof pantry>) => {
      mod.onPantryEntered();
      renderPantry();
    };
    if (pantry) enter(pantry);
    else loadPantry().then(enter).catch(couldNotOpen);
  },
});
setOpenTrainTab(() => switchView("train"));
followNotifications();

async function addFood(choice: AddChoice): Promise<void> {
  if (choice === "scan") return openScan();
  if (blockIfDayLocked()) return;
  if (choice === "manual") openManualSheet();
  else if (choice === "saved") switchView("saved");
  else {
    const here = thisVisit();
    const mod = await loadMealSuggester();
    if (here()) mod.openMealSuggesterSheet();
  }
}

/** With no targets yet (still loading, or that failed) it gets them itself:
 *  the button must not do nothing. */
async function openSettings(section?: SettingsSection): Promise<void> {
  const here = thisVisit();
  const mod = await loadSettings();
  if (here() && !state.targets) {
    showToast(t("toast.loadingData"), "default");
    try {
      const targets = await api.getTargets();
      if (!here()) return;
      state.targets = targets;
      render();
    } catch (err) {
      if (here()) showToast((err as Error).message || t("toast.couldNotLoadTargets"), "error");
      return;
    }
  }
  if (here()) mod.openSettings(section);
}

initShell({
  openCoach: (at) => void loadCoach().then((mod) => mod.openCoachSheet(at)).catch(couldNotOpen),
  openFasting: () => void openFastingSheet().catch(couldNotOpen),
  openSettings: (section) => void openSettings(section).catch(couldNotOpen),
  add: (choice) => void addFood(choice).catch(couldNotOpen),
}).then((there) => {
  if (!there) retryToast(t("common.openFailed"), () => location.reload());
});
// Under the skeleton, ready by the time the data is.
waitForHome(
  import("./dashboard/mount").then((mod) => mod.mountDashboard()).catch((err) => console.error("The dashboard failed to load", err)),
);

// ----------------------------------------------------- the sheets in index.html
for (const button of document.querySelectorAll<HTMLElement>("[data-close]")) {
  button.addEventListener("click", () => closeSheet(button.dataset.close as string));
}
for (const overlay of document.querySelectorAll<HTMLElement>(".sheet-overlay")) {
  overlay.addEventListener("click", (e) => {
    if (isBackdropTap(e)) closeSheet(overlay.id);
  });
  // The page under it is locked already; on iOS a drag that starts on the
  // backdrop still made it flash at the edges.
  overlay.addEventListener("touchmove", (e) => e.target === overlay && e.preventDefault(), { passive: false });
}
initSheetDragToDismiss();
initSheetEscape();
initBackButton({ closeSheet }); // once the sheets are wired, before sign-in

// -------------------------------------------------------------------- the rest
setDamageControlHooks({
  openWorkout: async ({ activity, durationMinutes }) => {
    const here = thisVisit();
    try {
      const session = await api.createWorkoutSession({ activity, duration_minutes: durationMinutes });
      if (!here()) return;
      await loadWorkoutSessions();
      if (!here()) return;
      showToast(t("damageControl.moveItLogged", { minutes: durationMinutes }), "success", {
        label: t("damageControl.moveItUndo"),
        onClick: () => {
          // Fails quietly: the Train tab reads them again when it is opened.
          api.deleteWorkoutSession(session.id).then(loadWorkoutSessions).catch(() => {});
        },
      });
    } catch {
      if (here()) showToast(t("damageControl.moveItError"), "error");
    }
  },
  // For tomorrow: today's numbers stay. The page turning (appState.ts) or the
  // next load brings it in.
  onTrim: ({ temp_calorie_override, temp_override_date }) => {
    if (state.targets) state.targets = { ...state.targets, temp_calorie_override, temp_override_date };
  },
});
initInstallPrompt(() => showToast(t("install.installedToast"), "success"));
initServiceWorker();
initNewVersion();
initTrain();
initNotifications();
initTabSwipe();
initRest(subscribeView);
void askToKeepStorage();
initNumericInputGuards();
initScrollThumb(subscribeView);
initPullToRefresh(viewEl("dashboard"), loadAll);
loadPantryMemory();
loadCachedFoodNames();
watchTheDay();
initWriteQueue();

// Last: it may sign in at once, and everything above must be ready for that.
initAuth({ onSignedIn, onLeaving: releaseDevice, onSignedOut });
