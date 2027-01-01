// Ollie's wardrobe: what he can wear, what he has and what he has on.
// No React: the home screen draws him dressed on its first frame. The panel
// is WardrobePanel.tsx, the drawings are index.html's #wear- symbols, and the
// 3D ones are nodes of ollie.glb with the same names (ollie3d.ts).
//
// Each thing comes with a badge of the Progress tab, or with a season: then it
// is a present for whoever comes by. Badges are worked out from
// what is there now, and some of that goes (a deleted meal), so what was once
// earned is kept: here, and on the server (PUT /pet/wardrobe), which only ever
// adds to it. A change that could not be sent waits and goes with the next one,
// or the next visit.
import { api } from "../api/api";
import type { components } from "../api/schema";
import { onAccountChange, readAccountItem, thisVisit, writeAccountItem } from "../data/accountStorage";
import { localDateStr } from "../lib/dates";

/** One thing in each. `face` is worn together with any hat, and shown with them. */
export const PLACES = ["head", "face", "body", "hand"] as const;
export type Place = (typeof PLACES)[number];
export type ThingId =
  | "flower"
  | "chef"
  | "headphones"
  | "crown"
  | "santa"
  | "beanie"
  | "sunglasses"
  | "glasses"
  | "bowtie"
  | "scarf"
  | "medal"
  | "cape"
  | "belt"
  | "duck"
  | "dumbbell"
  | "carrot"
  | "teddy"
  | "balloon";
export type Look = Partial<Record<Place, ThingId | null>>;
/** The wardrobe's tabs. */
export const TABS = ["head", "body", "hand"] as const;
export type Tab = (typeof TABS)[number];
export const tabOf = ({ place }: Thing): Tab => (place === "face" ? "head" : place);

/** What the badges below are counted from. */
export interface Counts {
  taps: number;
  savedMeals: number;
  bestStreak: number;
  workouts: number;
  meals: number;
  /** From here on, from the Progress tab's data, which come a little after the
   *  rest. Days in a row with the water target met, with enough fibre, and with
   *  Ollie looked after. */
  measurements: number;
  waterDays: number;
  fiberDays: number;
  careDays: number;
}
/** The badge that brings it, how much of what: the same as in
 *  progress/milestonesMath.ts (a unit test compares them). */
interface FromBadge {
  badge: string;
  of: keyof Counts;
  target: number;
  season?: undefined;
}
/** From one day of the year to another ("MM-DD"), both included: his for good
 *  once somebody has come by in it. */
interface FromSeason {
  season: readonly [from: string, to: string];
  badge?: undefined;
}
export type Thing = {
  id: ThingId;
  place: Place;
  /** How far over his own head it goes, in the model's metres. */
  height?: number;
} & (FromBadge | FromSeason);

/** In the order they are shown: by place, the easiest first. */
export const THINGS: readonly Thing[] = [
  { id: "flower", place: "head", badge: "ollieFirstHello", of: "taps", target: 1 },
  { id: "chef", place: "head", badge: "mealPrepper", of: "savedMeals", target: 5, height: 0.24 },
  { id: "headphones", place: "head", badge: "consistentLifter", of: "workouts", target: 10 },
  { id: "crown", place: "head", badge: "streak30", of: "bestStreak", target: 30, height: 0.08 },
  { id: "santa", place: "head", season: ["12-01", "01-07"], height: 0.2 },
  { id: "beanie", place: "head", season: ["01-08", "02-29"], height: 0.14 },
  { id: "sunglasses", place: "face", badge: "ollieHydration", of: "waterDays", target: 3 },
  { id: "glasses", place: "face", badge: "bodyTracker", of: "measurements", target: 5 },
  { id: "bowtie", place: "body", badge: "firstLog", of: "meals", target: 1 },
  { id: "scarf", place: "body", badge: "streak3", of: "bestStreak", target: 3 },
  { id: "medal", place: "body", badge: "streak7", of: "bestStreak", target: 7 },
  { id: "cape", place: "body", badge: "streak14", of: "bestStreak", target: 14 },
  { id: "belt", place: "body", badge: "ironVeteran", of: "workouts", target: 50 },
  { id: "duck", place: "body", season: ["06-01", "08-31"] },
  { id: "dumbbell", place: "hand", badge: "firstWorkout", of: "workouts", target: 1 },
  { id: "carrot", place: "hand", badge: "fiberStreak", of: "fiberDays", target: 3 },
  { id: "teddy", place: "hand", badge: "olliePerfectCaretaker", of: "careDays", target: 5 },
  { id: "balloon", place: "hand", badge: "ollieDevotedFriend", of: "taps", target: 25 },
];
const byId = new Map<unknown, Thing>(THINGS.map((thing) => [thing.id, thing]));
export const thing = (id: ThingId): Thing => byId.get(id) as Thing;
export const thingFor = (badge: string): Thing | undefined => THINGS.find((one) => one.badge === badge);

export interface Wardrobe {
  owned: readonly ThingId[];
  worn: Look;
  /** Earned and not looked at yet, on this device. */
  fresh: readonly ThingId[];
  /** Still in its box, until somebody opens it. The dot of `fresh` goes away
   *  once the wardrobe has been open; the box waits, and does not ask. */
  wrapped: readonly ThingId[];
  /** Not his yet, held up to him while the panel is open. */
  trying: ThingId | null;
  open: boolean;
  counts: Counts;
}

// ------------------------------------------------------------- pure
const known = (ids: unknown): ThingId[] => {
  const all = new Set(Array.isArray(ids) ? ids : []);
  return THINGS.filter(({ id }) => all.has(id)).map(({ id }) => id);
};
/** Only what we know, in its own place, and his. */
function wornOf(worn: unknown, owned: readonly ThingId[]): Look {
  const look: Look = {};
  for (const [place, id] of Object.entries((worn as Record<string, unknown> | null) ?? {})) {
    const one = byId.get(id);
    if (one && one.place === place && owned.includes(one.id)) look[one.place] = one.id;
  }
  return look;
}
/** `day`: "MM-DD". A season may go over New Year. */
export const inSeason = ([from, to]: FromSeason["season"], day: string): boolean => (from <= to ? day >= from && day <= to : day >= from || day <= to);
export const earnedWith = (counts: Counts, day: string): ThingId[] =>
  THINGS.filter((one) => (one.season ? inSeason(one.season, day) : counts[one.of] >= one.target)).map(({ id }) => id);

/** What is seen on him: what he has on, and over it what is tried on. */
export function lookOf({ worn, trying }: Pick<Wardrobe, "worn" | "trying">): Look {
  return trying ? { ...worn, [thing(trying).place]: trying } : worn;
}

// ------------------------------------------------------------- the store
const KEY = "ironlog_wardrobe";
const SEND_AFTER_MS = 700;
const NOTHING: Counts = { taps: 0, savedMeals: 0, bestStreak: 0, workouts: 0, meals: 0, measurements: 0, waterDays: 0, fiberDays: 0, careDays: 0 };
const empty = (): Wardrobe => ({ owned: [], worn: {}, fresh: [], wrapped: [], trying: null, open: false, counts: NOTHING });

const his = (ids: readonly ThingId[], owned: readonly ThingId[]) => ids.filter((id) => owned.includes(id));

let state = empty();
/** The server has not been told of the last change. */
let unsent = false;
/** When the last change here was. */
let changedAt = 0;
/** It has answered this visit: what it has is not news here. */
let heard = false;
/** Its database has nowhere to keep them (before migration 0007). */
let kept = true;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const getWardrobe = (): Wardrobe => state;
export function subscribeWardrobe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(patch: Partial<Wardrobe>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
function save(): void {
  writeAccountItem(KEY, JSON.stringify({ owned: state.owned, worn: state.worn, fresh: state.fresh, wrapped: state.wrapped, unsent }));
}
function load(): void {
  clearTimeout(timer);
  heard = false;
  kept = true;
  changedAt = 0;
  let copy: { owned?: unknown; worn?: unknown; fresh?: unknown; wrapped?: unknown; unsent?: unknown } = {};
  try {
    copy = JSON.parse(readAccountItem(KEY, { adopt: false }) ?? "{}") ?? {};
  } catch {
    // written half-way, or by hand
  }
  const owned = known(copy.owned);
  unsent = copy.unsent === true;
  set({ ...empty(), owned, worn: wornOf(copy.worn, owned), fresh: his(known(copy.fresh), owned), wrapped: his(known(copy.wrapped ?? copy.fresh), owned) });
}
onAccountChange(load);

/** Somebody changed something: kept at once, sent when they stop. */
function changed(patch: Partial<Wardrobe>): void {
  unsent = true;
  changedAt = Date.now();
  set(patch);
  save();
  send();
}
function send(): void {
  clearTimeout(timer);
  if (!kept) return;
  const here = thisVisit();
  timer = setTimeout(async () => {
    const { owned, worn } = state;
    try {
      await api.updateWardrobe({ owned: [...owned], worn });
      if (!here() || owned !== state.owned || worn !== state.worn) return;
      unsent = false;
      save();
    } catch {
      // It waits: the next change or the next visit sends it.
    }
  }, SEND_AFTER_MS);
}

// ------------------------------------------------------------- what happens to it
/** The server's word on him (src/app/load.ts), asked for at `asked`. An older
 *  one says nothing of clothes, and then this device's copy is all there is. */
export function hearWardrobe({ owned, worn }: Pick<components["schemas"]["PetStateResponse"], "owned" | "worn">, asked = Date.now()): void {
  heard = true;
  kept = Array.isArray(owned);
  if (kept) {
    // Changed here since: what it says is from before that.
    const older = unsent || changedAt > asked;
    const all = known(older ? [...state.owned, ...(owned ?? [])] : owned);
    set({ owned: all, worn: wornOf(older ? state.worn : worn, all), fresh: his(state.fresh, all), wrapped: his(state.wrapped, all) });
    save();
    if (unsent) send();
  }
  checkBadges({});
}

let tellNews: (() => void) | null = null;
/** petModel.ts, which has the words for it. */
export function setNewsResponder(fn: () => void): void {
  tellNews = fn;
}

/** Something a badge is counted from moved. */
export function checkBadges(moved: Partial<Counts>): void {
  const counts = { ...state.counts, ...moved };
  if (Object.keys(counts).some((key) => counts[key as keyof Counts] !== state.counts[key as keyof Counts])) set({ counts });
  if (!heard) return; // it may be his since long ago, on another phone
  const news = earnedWith(counts, localDateStr().slice(5)).filter((id) => !state.owned.includes(id));
  if (!news.length) return;
  changed({ owned: known([...state.owned, ...news]), fresh: known([...state.fresh, ...news]), wrapped: known([...state.wrapped, ...news]) });
  tellNews?.();
}

/** On him, or off if he has it on. What is not his is only tried on. Returns
 *  whether he has it on now. */
export function putOn(id: ThingId): boolean {
  const { place } = thing(id);
  if (!state.owned.includes(id)) {
    const trying = state.trying === id ? null : id;
    set({ trying });
    return !!trying;
  }
  const on = lookOf(state)[place] !== id;
  const patch = { worn: { ...state.worn, [place]: on ? id : null }, fresh: state.fresh.filter((one) => one !== id), wrapped: state.wrapped.filter((one) => one !== id), trying: null };
  // Something was held up there, over this: it is what he has on already.
  if (on && state.worn[place] === id) set({ ...patch, worn: state.worn });
  else changed(patch);
  return on;
}

export function setWardrobeOpen(open: boolean): void {
  if (open === state.open) return;
  // Seen, all of it, once it has been open.
  if (open) set({ open });
  else {
    set({ open, trying: null, fresh: [] });
    save();
  }
}
