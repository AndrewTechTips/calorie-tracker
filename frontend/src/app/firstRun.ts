// The first time with the app (UPGRADE_PLAN.md Phase 2.6, src/onboarding/;
// was in js/app.js). A new account is asked about itself, its targets are
// saved, and it logs a first meal; the dashboard then shows "Your first week",
// and each tab explains itself once. One from before all that is offered it
// in a card. The screens are React, loaded only by those who are shown one.
import { styled } from "./screenStyles";
import { api } from "../api/api";
import { showToast } from "../components/toast";
import { currentAccount, thisVisit } from "../data/accountStorage";
import { state, todayDate, todaysLogs, todaysTotals } from "../data/appState";
import { addWater, WATER_GLASS_ML } from "../dashboard/water";
import { t } from "../i18n";
import { blockIfDayLocked, submitNewLog } from "../log/logging";
import { openScanSheetFresh } from "../log/scan";
import { openSheet } from "../components/sheets";
import { activateFirstSteps, enableTips, firstStepsOn, resetTips, showsFirstSteps, showsWhatsNew, tipPending, unhideFirstSteps } from "../onboarding/firstStepsModel";
import { type Answers, doneOnDevice, markDoneOnDevice, needsOnboarding, type QuickFood, resumableDraft, type Targets, valid, waterFor } from "../onboarding/model";
import type { View } from "../router/routes";
import { canOfferReminders, turnOnDailyReminder } from "../settings/notifications";
import { targetsPayload } from "../settings/targetsPayload";
import { shellHost } from "../shell/shellHost";
import { switchView, viewEl } from "../shell/views";
import { loadFirstRun } from "./lazy";
import type { Loaded } from "./load";
import { render } from "./render";

/** What takes each off the screen, while it is on it. */
let closeOnboarding: (() => void) | null = null;
let closeCard: (() => void) | null = null;
/** The account whose tabs may explain themselves: not before it is known
 *  whether it is a new one, which the onboarding shows first. */
let tipsFor: string | null = null;

/** After a sign-in's first load. */
export async function startFirstRun(userId: string, { fresh }: Loaded): Promise<void> {
  const { targets } = state;
  tipsFor = userId;
  if (!targets) return;
  // The app was closed after the targets were saved, on the first meal or the
  // reminder: that goes on, connection or not. Anything else is decided on
  // what the server says, never on an old copy.
  const resumable = resumableDraft(userId);
  const isNew =
    (fresh || resumable) &&
    needsOnboarding({
      onboardingCompletedAt: targets.onboarding_completed_at,
      daysLogged: targets.days_logged ?? 0,
      hasLogs: state.logs.length > 0,
      completedOnDevice: doneOnDevice(userId),
      resumable,
    });
  if (isNew) await onboard(userId);
  else if (showsWhatsNew(userId, targets.onboarding_completed_at)) await showWhatsNew(userId);
  else await showFirstSteps(userId);
}

/** Sign-out. */
export function endFirstRun(): void {
  tipsFor = null;
  tabTips?.hideTabTip();
  closeOnboarding?.();
  closeCard?.();
  closeOnboarding = null;
  closeCard = null;
}

// -------------------------------------------------------------- the onboarding
async function onboard(userId: string): Promise<void> {
  const here = thisVisit();
  const mod = await loadFirstRun();
  if (!here() || closeOnboarding) return;
  // Skipped or finished, it is over, here and on the server. (The server has
  // been told already if the targets were saved; twice does no harm.)
  const over = () => {
    markDoneOnDevice(userId);
    api.completeOnboarding().catch(() => {});
    activateFirstSteps(userId);
    enableTips(userId);
  };
  closeOnboarding = mod.mountOnboarding({
    userId,
    saveTargets,
    openScan,
    logQuickFood,
    today: () => ({ eaten: todaysTotals().calories, target: state.targets?.daily_calories ?? 0 }),
    remindersAvailable: canOfferReminders(),
    turnOnReminder: turnOnDailyReminder,
    onSkip: over,
    onDone: over,
    onClosed: () => {
      closeOnboarding = null;
      if (here()) void showFirstSteps(userId);
    },
  });
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** The new numbers, and the answers they came from. Everything a PUT leaves
 *  out is reset by the server: the rest goes along as it is. */
function newTargets(targets: Targets, answers: Answers): Parameters<typeof api.updateTargets>[0] {
  if (!state.targets) throw new Error(t("toast.couldNotLoadTargets"));
  const saved = targetsPayload(state.targets);
  const numbers = {
    ...saved,
    daily_calories: targets.calories,
    daily_protein: targets.protein,
    daily_carbs: targets.carbs,
    daily_fats: targets.fats,
    goal_type: answers.goal ?? saved.goal_type ?? "maintain",
  };
  if (answers.manualCalories !== undefined) return numbers; // typed, not worked out
  const age = valid(answers, "age");
  return {
    ...numbers,
    age: age === null ? null : Math.round(age),
    height_cm: valid(answers, "height"),
    biological_sex: answers.sex,
    activity_level: answers.activity ?? saved.activity_level,
  };
}

/** Throws if they cannot be saved: the onboarding stays, and says so. */
async function saveTargets(targets: Targets, answers: Answers): Promise<void> {
  const here = thisVisit();
  const payload = newTargets(targets, answers);
  const water = waterFor(answers);
  const updated = await api.updateTargets(water ? { ...payload, daily_water_ml: water } : payload);
  if (!here()) return;
  // The rest may fail: the targets are what was asked for.
  const weight = valid(answers, "weight");
  if (weight !== null) api.addWeight(oneDecimal(weight)).catch(() => {});
  // So that another device does not ask again. This one is marked at the end:
  // closed now, it goes on from here.
  const marked = await api.completeOnboarding().catch(() => null);
  if (!here()) return;
  state.targets = { ...updated, onboarding_completed_at: marked?.onboarding_completed_at ?? null };
  render();
}

/** The app's own scan. True, once it closes, if it logged something. */
function openScan(mode: "photo" | "describe" | "barcode"): Promise<boolean> {
  return new Promise((resolve) => {
    const sheet = document.getElementById("scan-sheet");
    if (!sheet || blockIfDayLocked() || !openScanSheetFresh(mode)) {
      resolve(false);
      return;
    }
    const before = todaysLogs().length;
    openSheet("scan-sheet");
    const closing = new MutationObserver(() => {
      if (!sheet.hidden) return;
      closing.disconnect();
      resolve(todaysLogs().length > before);
    });
    closing.observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
  });
}

/** With no AI and no connection: a common food, as model.ts prices it. */
function logQuickFood({ key: _, ...food }: QuickFood, name: string): boolean {
  const before = todaysLogs().length;
  void submitNewLog({ food_name: name, ...food, source: "manual" });
  return todaysLogs().length > before;
}

// ------------------------------------------- the card for accounts from before
async function showWhatsNew(userId: string): Promise<void> {
  const here = thisVisit();
  const root = document.getElementById("first-steps-root");
  if (!root || closeCard) return;
  const mod = await loadFirstRun();
  if (!here() || closeCard) return;
  closeCard = mod.mountWhatsNew(root, {
    userId,
    onRecalc: () => void recalculate(userId),
    onTips: () => {
      resetTips(userId);
      showToast(t("tips.resetToast"), "success");
    },
    onClosed: () => {
      closeCard = null;
    },
  });
}

const oneOf = <T extends string>(value: string | null | undefined, ...known: T[]): T | undefined => known.find((k) => k === value);
const asTyped = (value: number | null | undefined): string | undefined => (value === null || value === undefined ? undefined : String(value));

/** The onboarding from the goal on, filled in with what this account said
 *  before. It ends on the numbers it has beside the new ones. */
async function recalculate(userId: string): Promise<void> {
  const { targets } = state;
  if (closeOnboarding || !targets) return;
  const here = thisVisit();
  const [weighIns, mod] = await Promise.all([api.listWeight(30).catch(() => []), loadFirstRun()]);
  if (!here() || closeOnboarding) return;
  const latest = weighIns.reduce<(typeof weighIns)[number] | null>((last, w) => (!last || w.logged_at > last.logged_at ? w : last), null);
  const weightBefore = latest && oneDecimal(latest.weight_kg);

  closeOnboarding = mod.mountOnboarding({
    userId,
    recalc: {
      answers: {
        goal: oneOf(targets.goal_type, "cut", "maintain", "bulk"),
        sex: oneOf(targets.biological_sex, "female", "male"),
        age: asTyped(targets.age),
        height: asTyped(targets.height_cm),
        weight: asTyped(weightBefore),
        activity: oneOf(targets.activity_level, "sedentary", "light", "moderate", "active", "very_active"),
      },
      current: { calories: targets.daily_calories, protein: targets.daily_protein, carbs: targets.daily_carbs, fats: targets.daily_fats },
    },
    // Not the water target, which the two columns do not show. The weight is
    // logged only if it is another.
    saveTargets: async (next, answers) => {
      const updated = await api.updateTargets(newTargets(next, answers));
      if (!here()) return;
      const weight = valid(answers, "weight");
      if (weight !== null && oneDecimal(weight) !== weightBefore) api.addWeight(oneDecimal(weight)).catch(() => {});
      if (state.targets) state.targets = { ...state.targets, ...updated };
      render();
    },
    openScan: () => Promise.resolve(false),
    logQuickFood: () => false,
    today: () => ({ eaten: 0, target: 0 }),
    remindersAvailable: false,
    turnOnReminder: () => Promise.resolve("failed"),
    onSkip: () => {},
    onDone: () => showToast(t("tips.targetsUpdated"), "success"),
    onClosed: () => {
      closeOnboarding = null;
    },
  });
}

// ------------------------------------------------------------- the first week
/** Its Undo comes while the card may still be folding away. */
const FOLD_MS = 600;

async function showFirstSteps(userId: string): Promise<void> {
  const here = thisVisit();
  const root = document.getElementById("first-steps-root");
  if (!root || closeCard || !showsFirstSteps(userId) || firstStepsOn(userId, todayDate()).hidden) return;
  const mod = await loadFirstRun();
  if (!here() || closeCard) return;
  closeCard = mod.mountFirstSteps(root, {
    userId,
    actions: {
      meal: () => document.getElementById("fab-add")?.click(),
      water: () => addWater(WATER_GLASS_ML),
      favourite: () => switchView("saved"),
      ollie: () => shellHost.openCoach(),
      progress: () => switchView("progress"),
      discover: () => switchView("discover"),
      train: () => switchView("train"),
    },
    onHidden: () =>
      showToast(t("tips.firstStepsHidden"), "default", {
        label: t("common.undoAction"),
        onClick: () => {
          if (!here()) return;
          unhideFirstSteps(userId);
          setTimeout(() => here() && void showFirstSteps(userId), FOLD_MS);
        },
      }),
    onClosed: () => {
      closeCard = null;
    },
  });
}

// ------------------------------------------------------- each tab, the first time
let tabTips: typeof import("../onboarding/tabTips") | null = null;

export function maybeShowTabTip(view: View): void {
  tabTips?.hideTabTip();
  const userId = tipsFor;
  if (!userId || closeOnboarding || !tipPending(userId, view)) return;
  const here = thisVisit();
  styled(import("../onboarding/tabTips"))
    .then((mod) => {
      tabTips = mod;
      const stillThere = () => here() && !viewEl(view).hidden && !document.querySelector(".sheet-overlay:not([hidden])");
      return mod.showTabTip(userId, view, stillThere);
    })
    .catch(() => {});
}

/** Settings' "Show tips again". False when nobody is signed in. */
export function resetTabTips(): boolean {
  const userId = currentAccount();
  if (userId) resetTips(userId);
  return !!userId;
}
