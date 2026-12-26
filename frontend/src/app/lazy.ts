// The parts of the app that are downloaded when they are needed, or warmed
// once the dashboard is up (was the top of js/app.js).
//
// Each loads once, whoever asks, and is set up as part of that. One that
// could not be downloaded (offline) is tried again by the next to ask.
//
// Some are told things before they are there: render.ts hands out today's
// numbers on every change. A Relay keeps the latest until its module loads.
import { couldNotOpen } from "../components/couldNotOpen";
import { registerDictionary } from "../i18n/runtime";
import { styled } from "./screenStyles";

/** Runs `load` the first time, and again after a failure. */
export function once<T>(load: () => Promise<T>): { (): Promise<T>; started(): Promise<T> | null } {
  let loading: Promise<T> | null = null;
  const get = () => {
    if (!loading) {
      const mine = load();
      loading = mine;
      mine.catch(() => {
        if (loading === mine) loading = null;
      });
    }
    return loading;
  };
  /** Already asked for: to tidy up a module nobody may have loaded. */
  get.started = () => loading;
  return get;
}

export interface Relay<T> {
  push(value: T): void;
  /** The module is here: it gets the latest at once, and each one after. */
  bind(receive: (value: T) => void): void;
  /** Sign-out: a module that loads later must not get this account's. */
  forget(): void;
}
export function relay<T>(): Relay<T> {
  let latest: { value: T } | null = null;
  let receive: ((value: T) => void) | null = null;
  return {
    push(value) {
      latest = { value };
      receive?.(value);
    },
    bind(to) {
      receive = to;
      if (latest) to(latest.value);
    },
    forget() {
      latest = null;
    },
  };
}

/** What the modules call back into; set once by main.ts, before any loads. */
interface Host {
  openDay(day: Parameters<typeof import("../log/dayDetail").openDay>[0]): void;
  /** Asks the server for everything again. */
  reload(): Promise<unknown>;
  logSuggestion: Parameters<typeof import("../coach/mealSuggester").initMealSuggester>[0]["logSuggestion"];
  pantry: import("../pantry/pantryStore").PantryHooks;
}
let host: Host;
export function initLazy(h: Host): void {
  host = h;
}

type Args<F extends (...args: never[]) => unknown> = Parameters<F>[0];
export const coachContext = relay<Args<typeof import("../coach/coachInsight").setContext>>();
export const discoverContext = relay<Args<typeof import("../discover/index").setDiscoverContext>>();
export const suggesterContext = relay<Args<typeof import("../coach/mealSuggester").setContext>>();
export const suggesterDayLock = relay<Args<typeof import("../coach/mealSuggester").setDayLocked>>();
export const analyticsContext = relay<Args<typeof import("../progress/analytics").setContext>>();
export const readyNowContext = relay<Args<typeof import("../pantry/index").setReadyNowContext>>();

type Progress = typeof import("../progress/index");
/** Once loaded. render.ts keeps it up to date, but does not load it: it reads
 *  everything afresh when its tab opens. */
export let progress: Progress | null = null;
export const loadProgress = once(async () => {
  const [progressMod, analyticsMod, words, analyticsWords] = await Promise.all([
    styled(import("../progress/index")),
    import("../progress/analytics"),
    import("../i18n/chunks/progress"),
    import("../i18n/chunks/analytics"),
  ]);
  registerDictionary(words);
  registerDictionary(analyticsWords);
  progress = progressMod;
  analyticsContext.bind(analyticsMod.setContext);
  progressMod.initProgress({ onDayClick: (day) => host.openDay(day) });
  return { progressMod, analyticsMod };
});

export const loadDiscover = once(async () => {
  const [mod, words] = await Promise.all([styled(import("../discover/index")), import("../i18n/chunks/discover")]);
  registerDictionary(words);
  discoverContext.bind(mod.setDiscoverContext);
  mod.initDiscover({ onDataChanged: () => host.reload() });
  return mod;
});

export const loadMealSuggester = once(async () => {
  const [mod, words] = await Promise.all([import("../coach/mealSuggester"), import("../i18n/chunks/mealSuggester")]);
  registerDictionary(words);
  suggesterContext.bind(mod.setContext);
  suggesterDayLock.bind(mod.setDayLocked);
  await mod.initMealSuggester({ logSuggestion: (suggestion) => host.logSuggestion(suggestion) });
  return mod;
});

type Pantry = typeof import("../pantry/index");
/** Once its screen is mounted. */
export let pantry: Pantry | null = null;
export const loadPantry = once(async () => {
  const mod = await styled(import("../pantry/index"));
  await mod.initPantry(host.pantry);
  pantry = mod;
  readyNowContext.bind(mod.setReadyNowContext);
  return mod;
});

export const loadCoach = once(async () => {
  const [mod, insight, words] = await Promise.all([
    styled(import("../coach/coachSheet")),
    import("../coach/coachInsight"),
    import("../i18n/chunks/coach"),
  ]);
  registerDictionary(words);
  coachContext.bind(insight.setContext);
  mod.initCoachChat();
  return mod;
});

export const loadSettings = once(() => styled(import("../settings/mount.tsx")));
export const loadFirstRun = once(() => styled(import("../onboarding/mount.tsx")));

/** On its own: a notification opens it without the coach or his 3D model. */
export function openWeeklyRecap(): void {
  import("../recap/index").then((mod) => mod.openWeeklyRecapSheet()).catch(couldNotOpen);
}
