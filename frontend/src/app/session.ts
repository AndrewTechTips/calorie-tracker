// What follows from signing in and out (was the end of js/app.js). Who is
// signed in is src/auth/session.ts's.
//
// Whatever this account put on the screen, in memory or on the device goes
// when it signs out: signing out does not reload the page, and the next one
// may be somebody else's. A new store of such things is cleared here.
import { resetDamageControl } from "../coach/damageModel";
import { resetPet } from "../coach/petModel";
import { dropPendingDeletes } from "../components/deleteWithUndo";
import { closeAllSheets, openSheet } from "../components/sheets";
import { showToast } from "../components/toast";
import { resetLogAgain } from "../dashboard/logAgain";
import { showWater } from "../dashboard/water";
import { currentAccount, setAccount, thisVisit } from "../data/accountStorage";
import { resetState, state } from "../data/appState";
import { resetBridge } from "../data/cacheBridge";
import { clearAiResponses, clearDashboardSnapshot, clearWorkoutSessionsCache, setQueueOwner } from "../data/db";
import { endCacheSession, startCacheSession } from "../data/persist";
import { queryClient } from "../data/queryClient";
import { sendQueue, showQueue } from "../data/writeQueue";
import { t } from "../i18n";
import { resetDayDetail } from "../log/dayDetail";
import { forgetFoodNames, loadPopularFoodNames } from "../log/foodNames";
import { resetManualSheet } from "../log/manualSheet";
import { resetPhotoViewer } from "../log/photoViewerStore";
import { closeSaveChoice } from "../log/saveMeal";
import { clearDraft as clearScanDraft, openScanSheetFresh, wasScanSheetOpenBeforeReload } from "../log/scan";
import { forgetSharedPhoto } from "../log/sharedPhoto";
import { resetCustomFood } from "../pantry/customFood";
import { resetReadyNow } from "../pantry/library";
import { clearAllSavedMealPhotos } from "../pantry/savedMealPhotos";
import { clearAllSavedMealStats } from "../pantry/savedMealStats";
import { loadNotificationState, resetNotificationState } from "../settings/notifications";
import { setAddOpen } from "../shell/shellHost";
import { switchView } from "../shell/views";
import { showHeader } from "../shell/whoIsIn";
import { resetTrain } from "../train/index";
import { goTo, takeDestination } from "./destination";
import { endFirstRun, startFirstRun } from "./firstRun";
import { coachContext, discoverContext, loadCoach, loadDiscover, loadMealSuggester, loadPantry, loadProgress, readyNowContext, suggesterContext, suggesterDayLock } from "./lazy";
import { loadAll, waitForCopy } from "./load";
import { paintDay, paintJournal } from "./render";

export function onSignedIn(session: { user: { id: string } }): Promise<unknown> {
  const userId = session.user.id;
  setQueueOwner(userId);
  setAccount(userId);
  const here = thisVisit();
  resetBridge();
  const copyRead = startCacheSession(queryClient, userId).catch(() => {});
  waitForCopy(copyRead);
  forgetOldVersions();

  // Before the sheets are closed, which it would otherwise read as given up.
  const wasScanning = wasScanSheetOpenBeforeReload();
  closeAllSheets();
  const destination = takeDestination();
  switchView(destination?.kind === "view" ? destination.view : "dashboard");

  const loaded = loadAll();
  loaded.then((boot) => (here() ? startFirstRun(userId, boot) : undefined)).catch(() => {});
  void loadNotificationState();
  loadPopularFoodNames();
  if (destination?.kind === "sheet") goTo(destination);
  // What waited since the last visit. After the copy, which it adds to.
  copyRead.then(() => {
    if (!here()) return;
    if (navigator.onLine) void sendQueue();
    else void showQueue();
  });
  // The phone closed the app behind the camera, or another app, in the middle
  // of a scan: it goes on where it was. Unless they have asked for something
  // else since.
  if (wasScanning && destination?.kind !== "sheet" && openScanSheetFresh()) {
    openSheet("scan-sheet");
    showToast(t("scan.restoredInProgress"), "default");
  }
  return loaded;
}

export function onSignedOut(): void {
  // This runs at start-up too, with nobody signed in: a photo shared just now
  // is then for whoever signs in next.
  if (currentAccount()) void forgetSharedPhoto();
  // Whose device it is, first: whatever is still waiting for an answer then
  // finds that it is no longer wanted.
  dropPendingDeletes();
  setQueueOwner(null);
  setAccount(null);
  resetState();

  endFirstRun();
  resetNotificationState();
  resetTrain();
  resetPet();
  resetDamageControl();
  resetPhotoViewer();
  resetLazyModules();

  // The copy on the device.
  resetBridge();
  waitForCopy(endCacheSession(queryClient, { forget: true }).catch(() => {}));
  void clearAllSavedMealStats();
  void clearAllSavedMealPhotos();
  void clearAiResponses();
  forgetFoodNames();
  clearScanDraft();

  // The screen.
  void showQueue();
  paintDay();
  paintJournal();
  resetLogAgain();
  showWater(state.water);
  showHeader(null);
  setAddOpen(false);
  resetManualSheet();
  resetDayDetail();
  closeSaveChoice();
  resetCustomFood();
  closeAllSheets();
  switchView("dashboard");
}

/** Only those that were asked for; and what waits for the others is dropped. */
function resetLazyModules(): void {
  for (const context of [coachContext, discoverContext, suggesterContext, suggesterDayLock, readyNowContext]) context.forget();
  resetReadyNow();
  const quietly = (reset: Promise<unknown> | undefined) => void reset?.catch(() => {});
  quietly(loadDiscover.started()?.then((m) => m.resetDiscover()));
  quietly(loadProgress.started()?.then(({ progressMod }) => progressMod.resetProgress()));
  quietly(loadPantry.started()?.then((m) => m.resetPantryScreen()));
  quietly(loadMealSuggester.started()?.then((m) => m.resetMealSuggester()));
  quietly(loadCoach.started()?.then((m) => m.resetCoachSheet()));
  // Progress may have told the coach a weight forecast without his sheet ever
  // being opened.
  quietly(import("../coach/coachInsight").then((m) => m.resetContext()));
}

/** What earlier versions kept for the whole device. */
function forgetOldVersions(): void {
  void clearDashboardSnapshot();
  void clearWorkoutSessionsCache();
  try {
    localStorage.removeItem("ironlog_tutorial_seen");
    localStorage.removeItem("ironlog_tutorial_resume_step");
  } catch {
    // storage is blocked: there is nothing in it
  }
}
