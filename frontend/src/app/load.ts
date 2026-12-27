// Loading the account's day, at sign-in and whenever it is asked for again
// (was in js/app.js), and noticing when that day is over.
import { styled } from "./screenStyles";
import { api, type RequestError, warmBackend } from "../api/api";
import type { components } from "../api/schema";
import OLLIE_GLB from "../coach/ollie.glb?url";
import { PetHud } from "../coach/petModel";
import { hearWardrobe } from "../coach/wardrobe";
import { showToast } from "../components/toast";
import { currentAccount, readAccountItem, thisVisit, writeAccountItem } from "../data/accountStorage";
import { type AppState, setDayState, state, turnPage } from "../data/appState";
import { adoptCachedSlice, cachedBootSlice, fetchBootSlice } from "../data/cacheBridge";
import { type BootSlice, BOOT_SLICES } from "../data/queryClient";
import { t } from "../i18n";
import { bringLanguage, otherLanguage } from "../i18n/runtime";
import { withLaterGlasses } from "../dashboard/water";
import { localDateStr } from "../lib/dates";
import { finishDeletes, withUnsent } from "../log/foodLogs";
import { mountManualForm } from "../log/manualMount";
import { purgeStalePhotos } from "../log/photoStore";
import { mountScanSheet } from "../log/scanMount";
import { refreshThumbnailCache } from "../log/scanThumbs";
import { loadSmallSheets } from "../log/smallSheetsMount";
import { prewarmTrain } from "../train/index";
import { loadWeeklyPlan } from "../train/weeklyPlan";
import { loadDiscover, loadPantry, loadProgress } from "./lazy";
import { render } from "./render";

/** Asked once, as the page opens: the first load waits for the server to
 *  answer at all, which it does not for some seconds during a deploy. */
const backendUp = warmBackend();

/** This account's copy from last time has been read from the device. Set by
 *  session.ts at each sign-in. */
let copyRead: Promise<unknown> = Promise.resolve();
export function waitForCopy(reading: Promise<unknown>): void {
  copyRead = reading;
}

const SLOW_SERVER_MS = 3000;
/** The retry is the only way out of an empty dashboard: not the 6 s an Undo
 *  gets, which may be over before the connection is back. */
const RETRY_TOAST_MS = 20_000;
export const retryToast = (message: string, retry: () => void): void =>
  showToast(message, "error", { label: t("common.retry"), onClick: retry }, { durationMs: RETRY_TOAST_MS });

export interface Loaded {
  /** The server itself said who this is and what they logged, not the copy. */
  fresh: boolean;
}

export async function loadAll(): Promise<Loaded> {
  await copyRead;
  if (!currentAccount()) return { fresh: false };
  // At once, what was there last time; what the server says goes over it.
  const copyFrom = state.targets ? null : await showCopy(thisVisit());
  const slow = setTimeout(() => {
    if (currentAccount()) showToast(t("toast.connectingServer"), "default");
  }, SLOW_SERVER_MS);
  await backendUp;
  clearTimeout(slow);
  if (!currentAccount()) return { fresh: false }; // signed out while it waited
  const here = thisVisit();

  // Before asking for the day and the logs, so the answer is right already.
  await syncTimezone();
  await finishDeletes();
  if (!here()) return { fresh: false };

  const asked = Date.now();
  const { failed, signedOut } = await fetchAll(here, asked);
  if (!here()) {
    // Signed out by the server's own refusal: that is worth saying.
    if (signedOut) showToast(signedOut, "error");
    return { fresh: false };
  }
  const unreachable = failed.targets && failed.logs && failed.water;
  if (!failed.targets && !failed.logs) writeAccountItem(LAST_SYNCED_KEY, String(asked));
  // Opened, or pulled down, on a new day that the server cannot confirm.
  if (failed.dayState) turnPage();

  render();
  void warmUp();

  const failure = failed.targets ?? failed.logs ?? failed.water ?? failed.savedMeals;
  if (unreachable && copyFrom !== null) showToast(t("toast.showingOfflineSnapshot", { time: ago(copyFrom) }), "default");
  else if (failure) retryToast(failure.message || t("toast.someDataFailed"), () => void loadAll());
  return { fresh: !failed.targets && !failed.logs };
}

type Boot = components["schemas"]["BootstrapResponse"];
type Failures = Partial<Record<BootSlice, Error>>;

/** Puts what the server has into the state. A part it could not give fails
 *  alone, and leaves what was there. The screen is in use meanwhile: what was
 *  changed there since is newer than the answer, and stays. */
async function fetchAll(here: () => boolean, asked: number): Promise<{ failed: Failures; signedOut: string | null }> {
  // One request for all of it. A server from before that route answers 404
  // (the two deploy separately): each part is asked for on its own.
  let signedOut: string | null = null;
  const boot: Promise<Boot | null> = api.getBootstrap().catch((err: RequestError) => {
    if (err.status === 404 || err.status === 405) return null;
    if (err.sessionExpired) signedOut = err.message;
    throw err;
  });
  const failed: Failures = {};
  const before = { ...state };
  // Through the shared cache: another asking meanwhile gets the same answer.
  const part = async <T>(slice: BootSlice, key: keyof Boot, alone: () => Promise<T>, put: (value: T) => unknown) => {
    try {
      const value = await fetchBootSlice(slice, async () => {
        const all = await boot;
        if (!all) return alone();
        if (all[key] == null) throw new Error(t("toast.someDataFailed"));
        return all[key] as T;
      });
      if (here()) await put(value);
    } catch (err) {
      failed[slice] = err as Error;
    }
  };
  await Promise.all([
    part("targets", "targets", api.getTargets, (targets) => {
      if (state.targets === before.targets) state.targets = targets;
    }),
    part("logs", "logs", () => api.listLogs(), async (logs) => {
      const all = await withUnsent(logs, asked, before.logs);
      if (here()) state.logs = all;
    }),
    part("water", "water", api.getTodayWater, (water) => {
      state.water = withLaterGlasses(water, before.water);
    }),
    part("savedMeals", "saved_meals", api.listSavedMeals, (meals) => {
      if (state.savedMeals === before.savedMeals) state.savedMeals = meals;
    }),
    part("dayState", "day", api.getDayState, (day) => {
      if (state.dayState === before.dayState) setDayState(day);
    }),
    part("pet", "pet", api.getPetState, (pet) => {
      state.pet = pet;
      PetHud.setHearts(pet);
      hearWardrobe(pet, asked);
    }),
    // On this device, and quick: the journal is drawn with its photos.
    refreshThumbnailCache(),
    purgeStalePhotos(),
    loadWeeklyPlan(boot.then((all) => (all ? all.weekly_plan : api.getWeeklyPlan()), () => [])),
  ]);
  return { failed, signedOut };
}

// ------------------------------------------------------- before the server answers
/** When the server was last heard from. The copy's own times move with each
 *  thing logged offline. */
const LAST_SYNCED_KEY = "ironlog_last_synced";

/** Shows this account's copy from last time. When that was, or null if there
 *  is none. */
async function showCopy(here: () => boolean): Promise<number | null> {
  if (!cachedBootSlice("targets")) return null;
  let newest = 0;
  let dayHeardAt = 0;
  for (const slice of BOOT_SLICES) {
    const copy = cachedBootSlice<never>(slice);
    if (!copy) continue;
    state[slice] = copy.data;
    adoptCachedSlice(slice);
    newest = Math.max(newest, copy.updatedAt);
    if (slice === "dayState") dayHeardAt = copy.updatedAt;
  }
  if (state.dayState) setDayState(state.dayState, new Date(dayHeardAt));
  PetHud.setHearts(state.pet);
  turnPage();
  // With its photos, or they come in a moment later.
  const [logs] = await Promise.all([withUnsent(state.logs, Date.now()), refreshThumbnailCache()]);
  if (!here()) return null;
  state.logs = logs;
  render();
  return Number(readAccountItem(LAST_SYNCED_KEY, { adopt: false })) || newest;
}

/** "5m ago": roughly how old it is. */
function ago(at: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (minutes < 1) return t("time.justNow");
  if (minutes < 60) return t("time.minutesAgo", { count: minutes });
  const hours = Math.round(minutes / 60);
  return hours < 24 ? t("time.hoursAgo", { count: hours }) : t("time.daysAgo", { count: Math.round(hours / 24) });
}

const SYNCED_TIMEZONE_KEY = "ironlog_synced_timezone";
/** Everything the server calls "today" is in the profile's time zone. Sent
 *  only when it is not the one sent last; a failure is tried again next time. */
async function syncTimezone(): Promise<void> {
  const here = thisVisit();
  try {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    if (!timeZone || readAccountItem(SYNCED_TIMEZONE_KEY, { adopt: false }) === timeZone) return;
    await api.updateTimezone(timeZone);
    if (here()) writeAccountItem(SYNCED_TIMEZONE_KEY, timeZone);
  } catch {
    // the profile keeps the one it has
  }
}

// ------------------------------------------------------ ahead of being asked for
/** The home screen has been drawn. Told by main.ts. */
let homeUp: Promise<unknown> = Promise.resolve();
export function waitForHome(drawing: Promise<unknown>): void {
  homeUp = drawing;
}

/** Nothing better to do, or two seconds have passed. */
const idle = (): Promise<void> =>
  new Promise((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), { timeout: 2000 });
    else setTimeout(resolve, 300);
  });

let warm = false;
/** The other screens, so that they are ready when they are opened: once the
 *  home screen is there, and one after the other. All at once, as the data
 *  arrived, they took the line from React, and the ring waited for them.
 *  Nothing here is waited for, and what fails is tried again when needed. */
async function warmUp(): Promise<void> {
  const here = thisVisit();
  const next = async (screen: () => Promise<unknown>): Promise<void> => {
    await idle();
    if (here()) await screen().catch(() => {});
  };
  await homeUp;
  await next(async () => {
    // One tap away from here.
    mountManualForm();
    mountScanSheet();
    loadSmallSheets();
  });
  await next(async () => {
    const { progressMod, analyticsMod } = await loadProgress();
    if (!here() || !state.targets) return;
    progressMod.renderProgress(state.targets, state.logs, state.savedMeals, { silent: true });
    progressMod.setPulsePet({ ...state.pet, mood: PetHud.getMood() });
    analyticsMod.renderAnalyticsInsights();
  });
  await next(async () => {
    const mod = await loadDiscover();
    if (here() && state.targets) mod.onDiscoverTabOpened();
  });
  await next(loadPantry);
  if (warm || !here()) return;
  warm = true;
  prewarmTrain();
  await next(async () => (await import("../dashboard/ollieAlive")).enliven());
  // So that it can be chosen offline too.
  await next(() => bringLanguage(otherLanguage()));
  await next(warmCoach);
}

/** Downloaded only. Setting the coach up decodes his 3D model, which blocked
 *  the page for a sheet most sessions never open. The model and what draws it
 *  are 600 kB, a third of everything the app downloads: on a slow line, or a
 *  saved one, they wait until he is asked for. */
async function warmCoach(): Promise<void> {
  await Promise.all([styled(import("../coach/coachSheet")), import("../coach/coachInsight")]);
  const { connection } = navigator as { connection?: { saveData?: boolean; effectiveType?: string } };
  if (connection?.saveData || (connection?.effectiveType ?? "4g") !== "4g") return;
  await (await fetch(OLLIE_GLB, { priority: "low" })).arrayBuffer(); // to its end, or it is not kept
  await (await import("../coach/modelViewerLoader")).lazyLoadModelViewer();
}

// -------------------------------------------------------------------- a new day
/** Tries again this many times when the server still says yesterday: its
 *  clock may be behind this one, or its time zone another. */
const TRIES = 10;
const CHECK_MS = 60_000;
let day = localDateStr();
let tries = 0;
let checking = false;

/** The app left open past midnight: which day it is, its water, and its
 *  budget ("Trim tomorrow" was for this day). Costs nothing until the
 *  device's own date changes. */
export async function checkForNewDay(): Promise<void> {
  const today = localDateStr();
  if (today === day || checking) return;
  if (!state.targets) {
    day = today; // whoever signs in next loads it all
    return;
  }
  const here = thisVisit();
  checking = true;
  try {
    const [dayState, water, targets] = await Promise.all([api.getDayState(), api.getTodayWater(), api.getTargets()]);
    if (!here()) return;
    Object.assign(state, { water, targets } satisfies Partial<AppState>);
    setDayState(dayState);
    if (dayState.date === today || ++tries >= TRIES) {
      day = today;
      tries = 0;
    }
  } catch {
    // No connection. The new day starts all the same, and the server is asked
    // again at the next check.
    if (!here() || !turnPage()) return;
  } finally {
    checking = false;
  }
  render();
}

/** Boot. */
export function watchTheDay(): void {
  setInterval(checkForNewDay, CHECK_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkForNewDay();
  });
}
