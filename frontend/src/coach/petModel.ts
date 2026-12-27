// Ollie's pet state (was js/petHud.js): hearts,
// the mood they and today's eating make, the hunger and hydration meters,
// and his reactions to what the user just did. No React here: src/app/render.ts
// calls this on every render and every log, at boot cost, and the HUD that
// shows it (PetHudView.tsx) is mounted with the coach sheet.
//
// The same `PetHud` object as before (setHearts, render, pulseFeed, ...), so
// its callers changed only their import.
//
// Hearts are the server's (GET /pet/state, judged once a day from real logs,
// never client-writable). Hunger and hydration are not stored anywhere: they
// are today's calories and water as a share of target, computed by src/app/render.ts's
// render() like every other dashboard number.
import { countedSets } from "../i18n/counted";
import { getLocale, translate } from "../i18n/runtime";
import { type Clip, PetController } from "./ollie3d";
import { getWardrobe, setNewsResponder } from "./wardrobe";

export type Mood = "happy" | "content" | "hungry" | "worried" | "sick";
export const MOOD_KEYS: Record<Mood, string> = {
  happy: "aiCoach.petMoodHappy",
  content: "aiCoach.petMoodContent",
  hungry: "aiCoach.petMoodHungry",
  worried: "aiCoach.petMoodWorried",
  sick: "aiCoach.petMoodSick",
};
const MOOD_RANK: Record<Mood, number> = { happy: 0, content: 1, hungry: 2, worried: 3, sick: 4 };

export function worseMood(a: Mood | null, b: Mood | null): Mood {
  if (!a) return b || "happy";
  if (!b) return a;
  return MOOD_RANK[a] >= MOOD_RANK[b] ? a : b;
}

// How much of today's target a person would plausibly have reached by a
// given hour. Without it every morning would open on "not doing great": 0%
// at 08:00 is normal, and an app that scolds you before breakfast is one you
// stop opening. Judgment starts at 10:00 and ramps to 95% by 21:00.
const NEED_JUDGMENT_START_HOUR = 10;
const NEED_JUDGMENT_FULL_HOUR = 21;
const NEED_EXPECTED_BY_END = 0.95;
export function expectedFractionForHour(hours: number): number {
  if (hours < NEED_JUDGMENT_START_HOUR) return 0;
  const t = Math.min(1, (hours - NEED_JUDGMENT_START_HOUR) / (NEED_JUDGMENT_FULL_HOUR - NEED_JUDGMENT_START_HOUR));
  return Math.max(0.08, t * NEED_EXPECTED_BY_END);
}
const NEED_RATIO_TIERS: [number, Mood][] = [
  [0.85, "happy"],
  [0.6, "content"],
  [0.35, "hungry"],
  [0.15, "worried"],
];
/** Early in the day the need side can only go so far: a late lunch is not
 *  an emergency. */
const NEED_SEVERITY_CAPS: [number, Mood][] = [
  [13, "hungry"],
  [17, "worried"],
];
function capNeedMood(mood: Mood, hours: number): Mood {
  const cap = NEED_SEVERITY_CAPS.find(([hour]) => hours < hour);
  if (!cap) return mood;
  return MOOD_RANK[mood] > MOOD_RANK[cap[1]] ? cap[1] : mood;
}

/** The mood today's eating and drinking alone would give, or null when it
 *  says nothing yet (no numbers, or before judgment starts). */
export function needMoodFor(caloriesPct: number | null, waterPct: number | null, now = new Date()): Mood | null {
  const measurable = [caloriesPct, waterPct].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!measurable.length) return null;
  const hours = now.getHours() + now.getMinutes() / 60;
  const expected = expectedFractionForHour(hours);
  if (expected <= 0) return null;
  const ratio = Math.min(...measurable) / 100 / expected;
  const tier = NEED_RATIO_TIERS.find(([floor]) => ratio >= floor);
  return capNeedMood(tier ? tier[1] : "sick", hours);
}

const FEED_LINE_KEYS = ["petFeedLine1", "petFeedLine2", "petFeedLine3", "petFeedLine4"];
const HYDRATE_LINE_KEYS = ["petHydrateLine1", "petHydrateLine2", "petHydrateLine3", "petHydrateLine4"];
const COOK_LINE_KEYS = ["petCookLine1", "petCookLine2", "petCookLine3", "petCookLine4"];
const TRAIN_LINE_KEYS = ["petTrainLine1", "petTrainLine2", "petTrainLine3", "petTrainLine4"];
const TRAIN_EVENT_LINES: Record<string, string> = {
  pr: "petTrainPrLine",
  volume: "petTrainVolumeLine",
  routine: "petTrainRoutineLine",
  coverage: "petTrainCoverageLine",
};
const POKE_GREETING_KEYS = ["petPokeGreeting1", "petPokeGreeting2", "petPokeGreeting3"];
const POKE_SPAM_KEYS = ["petPokeSpam1", "petPokeSpam2", "petPokeSpam3"];
/** Pokes closer together than this count as one run. */
export const POKE_SPAM_WINDOW_MS = 6000;
/** After this many in a run he gets playfully exasperated... */
export const POKE_SPAM_THRESHOLD = 3;
/** ...and after this many, stops answering. */
export const POKE_SILENCE_AFTER = 7;

/** A random line, never the same one twice in a row. */
const lastPicked = new Map<readonly string[], string>();
function randomKey(keys: readonly string[]): string {
  if (keys.length < 2) return keys[0] as string;
  const previous = lastPicked.get(keys);
  const pool = keys.filter((k) => k !== previous);
  const key = pool[Math.floor(Math.random() * pool.length)] as string;
  lastPicked.set(keys, key);
  return key;
}

export type BurstKind = "feed" | "hydrate" | "workout" | "gift";
export type LastAction = { kind: "feed"; food: string | null } | { kind: "hydrate"; amountMl: number } | { kind: "train"; sets: number } | null;

export interface Reaction {
  id: number;
  at: number;
  kind: BurstKind;
  undo: boolean;
  /** What he does in 3D. */
  clip: Clip;
  line: string;
  /** The same without a name in it, for where there is less room. */
  short?: string;
}

export interface PetState {
  hearts: number;
  maxHearts: number;
  heartsMood: Mood;
  mood: Mood;
  caloriesPct: number | null;
  waterPct: number | null;
  /** Hearts just lost, for their one-shot animation, keyed per loss. */
  lost: { indices: number[]; key: number };
  bursts: { id: number; kind: BurstKind; undo: boolean }[];
  /** What was just done, for the Ollie on the home screen (ollie.ts). */
  reaction: Reaction | null;
  lastAction: LastAction;
}

const initial: PetState = {
  hearts: 4,
  maxHearts: 4,
  heartsMood: "happy",
  mood: "happy",
  caloriesPct: null,
  waterPct: null,
  lost: { indices: [], key: 0 },
  bursts: [],
  reaction: null,
  lastAction: null,
};

let state = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<PetState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export function subscribePet(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function getPet(): PetState {
  return state;
}

/** The effective mood: the worse of the hearts' and today's need. Pushed to
 *  the 3D stage only when it changes (its data-mood restarts the idle bob). */
function syncMood(): boolean {
  // Before render() has given real totals both are null, which needMoodFor
  // reads as "says nothing yet": GET /pet/state can land first at boot, and
  // 0% of everything must not flash the sick face.
  const need = needMoodFor(state.caloriesPct, state.waterPct);
  const next = worseMood(state.heartsMood, need);
  if (next === state.mood) return false;
  // OllieStage.tsx reads it into the 3D stage's data-mood.
  set({ mood: next });
  return true;
}

const CLIP_FOR: Record<BurstKind, Clip> = { feed: "eat", hydrate: "drink", workout: "flex", gift: "celebrate" };
/** Later than this, a log is not what his hello is about. */
const FRESH_MS = 5 * 60_000;

let reactionId = 0;
/** Both of him answer: the 3D one, if his sheet is open, and the one on the
 *  home screen, when it is next in front. */
function react(kind: BurstKind, line: string, { undo = false, short, clip = undo ? "react" : CLIP_FOR[kind] }: { undo?: boolean; short?: string; clip?: Clip } = {}) {
  burst(kind, undo);
  set({ reaction: { id: ++reactionId, at: Date.now(), kind, undo, clip, line, short } });
  PetController.answer(line, clip);
}

let burstId = 0;
/** A one-shot particle over the HUD, only while the sheet is open to see it. */
function burst(kind: BurstKind, undo = false) {
  if (document.getElementById("ai-coach-sheet")?.hidden !== false) return;
  set({ bursts: [...state.bursts, { id: ++burstId, kind, undo }] });
}
export function endBurst(id: number): void {
  set({ bursts: state.bursts.filter((b) => b.id !== id) });
}

/** After what he says to the thing that brought it. */
export const NEWS_AFTER_MS = 4500;
let newsTimer: ReturnType<typeof setTimeout> | undefined;
setNewsResponder(() => {
  clearTimeout(newsTimer);
  newsTimer = setTimeout(() => {
    const { fresh, open } = getWardrobe();
    if (!fresh.length || open) return; // seen by now, or signed out
    const here = document.getElementById("ai-coach-sheet")?.hidden === false;
    if (here) react("gift", translate("aiCoach.petGiftHereLine"));
    else react("gift", translate(fresh.length > 1 ? "aiCoach.petGiftsLine" : "aiCoach.petGiftLine", { count: fresh.length }), { short: translate("aiCoach.petGiftShort") });
  }, NEWS_AFTER_MS);
});

let lostKey = 0;
let pokeCount = 0;
let lastPokeAt = 0;

/** What a poke on the 3D Ollie says: what you last did, a greeting, or,
 *  poked too often, exasperation and then silence. `line`: what he has to say
 *  to being touched just there. */
export function recallLine(now = Date.now(), line?: string | null): string | null {
  if (line) return line; // that is playing, not poking
  pokeCount = now - lastPokeAt > POKE_SPAM_WINDOW_MS ? 1 : pokeCount + 1;
  lastPokeAt = now;
  if (pokeCount > POKE_SILENCE_AFTER) return null;
  if (pokeCount > POKE_SPAM_THRESHOLD) return translate(`aiCoach.${randomKey(POKE_SPAM_KEYS)}`);
  const last = state.lastAction;
  if (last?.kind === "feed") return last.food ? translate("aiCoach.petRecallFeedLine", { food: last.food }) : translate("aiCoach.petFedGeneric");
  if (last?.kind === "hydrate") return translate("aiCoach.petRecallHydrateLine", { amount: last.amountMl.toLocaleString(getLocale()) });
  if (last?.kind === "train") return translate("aiCoach.petRecallTrainLine", { sets: countedSets(last.sets) });
  return translate(`aiCoach.${randomKey(POKE_GREETING_KEYS)}`);
}

PetController.setPokeResponder((line) => recallLine(Date.now(), line));

export const PetHud = {
  setHearts({ hearts, mood, max_hearts }: { hearts?: number; mood?: string | null; max_hearts?: number } = {}): void {
    if (typeof hearts !== "number") return;
    const previous = state.hearts;
    const lost = hearts < previous ? { indices: Array.from({ length: previous - hearts }, (_, i) => hearts + i), key: ++lostKey } : state.lost;
    set({
      hearts,
      heartsMood: (mood as Mood) || state.heartsMood,
      maxHearts: typeof max_hearts === "number" ? max_hearts : state.maxHearts,
      lost,
    });
    syncMood();
  },
  getMood(): Mood {
    return state.mood;
  },
  getMaxHearts(): number {
    return state.maxHearts;
  },
  /** From src/app/render.ts: today's totals as a share of target. Returns
   *  whether the mood changed. */
  render({ caloriesPct, waterPct }: { caloriesPct?: number | null; waterPct?: number | null }): boolean {
    set({
      caloriesPct: Number.isFinite(caloriesPct) ? (caloriesPct as number) : null,
      waterPct: Number.isFinite(waterPct) ? (waterPct as number) : null,
    });
    return syncMood();
  },
  pulseFeed(log?: { food_name?: string | null } | null): void {
    const food = log?.food_name || null;
    set({ lastAction: { kind: "feed", food } });
    const short = translate("aiCoach.petFedGeneric");
    react("feed", food ? translate(`aiCoach.${randomKey(FEED_LINE_KEYS)}`, { food }) : short, { short });
  },
  pulseRecipe(recipeName?: string | null): void {
    set({ lastAction: { kind: "feed", food: recipeName || null } });
    const short = translate("aiCoach.petFedGeneric");
    react("feed", recipeName ? translate(`aiCoach.${randomKey(COOK_LINE_KEYS)}`, { dish: recipeName }) : short, { short });
  },
  pulseHydrate(amountMl?: number): void {
    const amount = Math.round(amountMl || 0);
    set({ lastAction: { kind: "hydrate", amountMl: amount } });
    react("hydrate", translate(`aiCoach.${randomKey(HYDRATE_LINE_KEYS)}`, { amount: amount.toLocaleString(getLocale()) }));
  },
  /** A reaction, never a reward: hearts are judged on nutrition alone. */
  pulseWorkout(event: { kind?: string; sets?: number; volume?: number; routine?: string; exercise?: string; est?: number } = {}): void {
    set({ lastAction: { kind: "train", sets: Math.round(event.sets || 0) } });
    const best = TRAIN_EVENT_LINES[event.kind || "session"];
    const key = best || randomKey(TRAIN_LINE_KEYS);
    react(
      "workout",
      translate(`aiCoach.${key}`, {
        sets: countedSets(Math.round(event.sets || 0)),
        volume: Math.round(event.volume || 0).toLocaleString(getLocale()),
        routine: event.routine || "",
        exercise: event.exercise || "",
        est: Math.round(event.est || 0),
      }),
      best ? { clip: "celebrate" } : {},
    );
  },
  /** An undone or rolled-back log. If it was the one Ollie remembers, he
   *  forgets it (a later poke must not recall food that was never eaten).
   *  `quiet`: a rollback the user is already getting an error toast for. */
  pulseUndo(entry: { kind?: "feed" | "hydrate"; food?: string | null; amountMl?: number } = {}, { quiet = false } = {}): void {
    const { kind, food, amountMl } = entry;
    const last = state.lastAction;
    const remembered =
      !!last &&
      last.kind === kind &&
      (kind === "hydrate" ? Math.round((last as { amountMl: number }).amountMl || 0) === Math.round(amountMl || 0) : ((last as { food: string | null }).food || null) === (food || null));
    if (remembered) {
      set({ lastAction: null, reaction: null });
    }
    if (quiet) return;
    const short = translate("aiCoach.petUndoGeneric");
    react(
      kind === "hydrate" ? "hydrate" : "feed",
      kind === "hydrate"
        ? translate("aiCoach.petUndoHydrateLine", { amount: Math.round(amountMl || 0).toLocaleString(getLocale()) })
        : food
          ? translate("aiCoach.petUndoFeedLine", { food })
          : short,
      { undo: true, short },
    );
  },
  /** His sheet opening: eating what was just logged, or a wave. Opened at his
   *  wardrobe, that is what he talks about. */
  greet({ wardrobe = false, now = Date.now() } = {}): void {
    const { reaction } = state;
    if (wardrobe) {
      PetController.greet("wave", translate("aiCoach.petWardrobeLine"));
      return;
    }
    PetController.greet(reaction && !reaction.undo && now - reaction.at < FRESH_MS ? reaction.clip : "wave");
  },
  /** In his own sheet he has already answered. */
  heard(): void {
    set({ reaction: null });
  },
};

/** Sign-out: the next account's hearts arrive with its boot data, and
 *  Ollie must not recall this account's last meal. */
export function resetPet(): void {
  pokeCount = 0;
  lastPokeAt = 0;
  set({ ...initial, lost: { indices: [], key: ++lostKey } });
}
