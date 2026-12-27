// The workout on screen: its exercises, the rows to fill in, and which one is
// in front. What is LOGGED lives in the shared list of sessions; this is the
// sheet of paper it is ticked off on.
//
// The one under way is kept on the device as it stands, so closing it, a
// reload or a phone that ran out of battery all come back to the same page.
//
// SessionLogger.tsx and WorkoutReview.tsx draw it.
import { useSyncExternalStore } from "react";
import { readAccountItem, writeAccountItem } from "../data/accountStorage";
import { getLanguage } from "../i18n/runtime";
import { vibrate } from "../lib/haptics";
import { type Advice, advise, step } from "./advice";
import type { CelebrationKind } from "./celebrations";
import { CATEGORY } from "./exercises/catalogue";
import { exerciseNamed, keyOf } from "./exercises/find";
import { exercisesOf, isHelp, pastOf, setsOf } from "./history";
import { activeSessionId, closeSession, type OpenOptions, PLAN_ITEM, subscribeLogger } from "./logger";
import { forField, newKey, type Row, settleRows, stepped, typed } from "./rows";
import { discardEmpty, finishSession, logSet, rateSet, realId, takeBackSet } from "./sessionActions";
import { type LoggerSession, type PlannedExercise, todayIso, underWay } from "./sessionModel";
import { findSession, getSessions, isTempId, subscribeSessions, tempId } from "./sessionsStore";

export interface Item {
  key: number;
  name: string;
  category: string | null;
  rows: Row[];
  /** A bodyweight exercise done with weight added. */
  weighted?: boolean;
}

export interface Rest {
  endAt: number;
  totalMs: number;
}

interface Workout {
  /** The session the page is for; null when none is open. */
  sessionId: string | null;
  items: Item[];
  at: number;
  /** It began from a routine: done in full, that is worth a word. */
  routine: PlannedExercise[];
  /** A finished workout being changed. */
  editing: boolean;
  /** Finished just now, and what for it is praised. */
  finished: CelebrationKind | null;
  finishing: boolean;
  rest: Rest | null;
}

const NOTHING: Workout = { sessionId: null, items: [], at: 0, routine: [], editing: false, finished: null, finishing: false, rest: null };
let state: Workout = NOTHING;
const listeners = new Set<() => void>();

function set(next: Partial<Workout>, { keep = true } = {}) {
  state = { ...state, ...next };
  if (keep) save();
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const getWorkout = (): Workout => state;
export const useWorkout = (): Workout => useSyncExternalStore(subscribe, getWorkout);

const session = () => findSession(state.sessionId) as LoggerSession | null;
const comma = () => getLanguage() === "ro";

// ---------------------------------------------------------------------------
// Kept on the device
// ---------------------------------------------------------------------------
type Kept = Pick<Workout, "sessionId" | "items" | "at" | "routine">;

/** Only the one under way: a finished one is made again from its sets. */
function save() {
  const { sessionId, items, at, routine, editing } = state;
  const open = session();
  if (!sessionId || editing || !open || !underWay(open)) return;
  writeAccountItem(PLAN_ITEM, JSON.stringify({ sessionId, items, at, routine } satisfies Kept));
}

function kept(sessionId: string): Kept | null {
  try {
    const found = JSON.parse(readAccountItem(PLAN_ITEM) ?? "null") as Kept | null;
    if (found?.sessionId !== sessionId || !Array.isArray(found.items)) return null;
    // The keys were another visit's.
    return { ...found, items: found.items.map((item) => ({ ...item, key: newKey(), rows: item.rows.map((row) => ({ ...row, key: newKey() })) })) };
  } catch {
    return null;
  }
}

/** Is there a page begun for this workout, even with nothing logged yet? */
export const isPlanned = (sessionId: string): boolean => (state.sessionId === sessionId ? state.items.length > 0 : (kept(sessionId)?.items.length ?? 0) > 0);

/** Draws the caller again when that may have changed, and not at every digit
 *  typed into the page. */
export const usePlannedChange = (): string => useSyncExternalStore(subscribe, () => `${state.sessionId}:${state.items.length > 0}`);

// ---------------------------------------------------------------------------
// Filling it in
// ---------------------------------------------------------------------------
/** What to try for an exercise today, from what was done before this workout. */
export function adviceFor(item: Pick<Item, "name">, planned?: PlannedExercise | null): Advice {
  const open = session();
  return advise(exerciseNamed(item.name), pastOf(getSessions() as LoggerSession[], item.name, open)[0] ?? null, open?.session_date ?? todayIso(), planned?.target_sets, planned?.target_reps);
}

function newItem(planned: PlannedExercise): Item {
  const name = planned.exercise_name;
  const exercise = exerciseNamed(name);
  const rows = adviceFor({ name }, planned).rows.map(({ w, r }): Row => {
    const text = forField(w, comma());
    return { key: newKey(), w: text, r: String(r), setId: null, given: text };
  });
  return { key: newKey(), name, category: exercise ? CATEGORY[exercise.group] : (planned.category ?? null), rows };
}

/** Puts the page in step with what is logged. */
function settled(items: Item[]): Item[] {
  const open = session();
  if (!open) return items;
  const next = items.map((item) => {
    const rows = settleRows(item.rows, setsOf(open, item.name), comma(), realId);
    return rows === item.rows ? item : { ...item, rows };
  });
  const here = new Set(items.map((item) => keyOf(item.name)));
  for (const done of exercisesOf(open)) {
    if (here.has(keyOf(done.name))) continue;
    next.push({ key: newKey(), name: done.name, category: done.category, rows: settleRows([], done.sets, comma(), realId) });
  }
  return next.length === items.length && next.every((item, i) => item === items[i]) ? items : next;
}

const isDone = (item: Item) => item.rows.length > 0 && item.rows.every((row) => row.setId);

/** Adds exercises to the page; one that is there already is not there twice.
 *  Returns where the first of them is. */
function withExercises(items: Item[], planned: readonly PlannedExercise[]): { items: Item[]; first: number } {
  const next = [...items];
  let first = -1;
  for (const p of planned) {
    let at = next.findIndex((item) => keyOf(item.name) === keyOf(p.exercise_name));
    if (at < 0) at = next.push(newItem(p)) - 1;
    if (first < 0) first = at;
  }
  return { items: next, first };
}

/** Opens the page for the workout on screen. Called by mount.tsx. */
export function openWorkout({ plan = null, prefill = null, routine = false }: OpenOptions = {}): void {
  const sessionId = activeSessionId();
  const open = findSession(sessionId) as LoggerSession | null;
  if (!sessionId || !open) return;
  if (state.sessionId !== sessionId) {
    const page = underWay(open) ? kept(sessionId) : null;
    state = { ...NOTHING, sessionId, items: page?.items ?? [], at: page?.at ?? 0, routine: page?.routine ?? [] };
  }
  let items = settled(state.items);
  let at = Math.min(state.at, Math.max(0, items.length - 1));
  if (plan?.length) {
    const added = withExercises(items, plan);
    items = added.items;
    at = added.first;
  }
  if (prefill) {
    const added = withExercises(items, [{ exercise_name: prefill.exerciseName, category: prefill.category ?? null, target_reps: prefill.reps ?? null }]);
    items = added.items;
    at = added.first;
  }
  set({ items, at, ...(routine && plan ? { routine: [...plan] } : {}) });
}

export function addExercises(planned: readonly PlannedExercise[]): void {
  const { items, first } = withExercises(state.items, planned);
  set({ items, ...(first >= 0 ? { at: first } : {}) });
}

export function goTo(at: number): void {
  if (state.items[at]) set({ at });
}

/** The next one with something left to do, looking round past the end. */
export function nextToDo(): number | null {
  const n = state.items.length;
  for (let i = 1; i < n; i++) {
    const at = (state.at + i) % n;
    if (!isDone(state.items[at] as Item)) return at;
  }
  return null;
}

/** Only one with nothing logged: what was done stays. */
export function leaveOut(at: number): void {
  if (state.items[at]?.rows.some((row) => row.setId)) return;
  const items = state.items.filter((_, i) => i !== at);
  set({ items, at: Math.min(at, Math.max(0, items.length - 1)) });
}

const change = (at: number, edit: (item: Item) => Item) => set({ items: state.items.map((item, i) => (i === at ? edit(item) : item)) });
const changeRow = (at: number, key: number, edit: (row: Row) => Row) => change(at, (item) => ({ ...item, rows: item.rows.map((row) => (row.key === key ? edit(row) : row)) }));

type Field = "w" | "r";
export const MOST_KG = 499;
export const MOST_REPS = 200;

export function typeRow(at: number, key: number, field: Field, text: string): void {
  const clean = field === "w" ? text.replace(/[^\d.,]/g, "").slice(0, 6) : text.replace(/\D/g, "").slice(0, 3);
  changeRow(at, key, (row) => ({ ...row, [field]: clean }));
}

/** How much one tap changes it. */
export function stepOf(item: Item, row: Row, field: Field): number {
  const exercise = exerciseNamed(item.name);
  if (field === "r") return exercise?.unit === "time" ? 5 : 1;
  return step(exercise, typed(row.w) ?? 0);
}

export function stepRow(at: number, key: number, field: Field, direction: 1 | -1): void {
  const item = state.items[at];
  const row = item?.rows.find((r) => r.key === key);
  if (!item || !row) return;
  const text = stepped(row[field], direction * stepOf(item, row, field), field === "r" ? 1 : 0, field === "r" ? MOST_REPS : MOST_KG, comma());
  if (text === row[field]) return;
  vibrate(8);
  changeRow(at, key, (r) => ({ ...r, [field]: text }));
}

export function addRow(at: number): void {
  change(at, (item) => {
    const last = item.rows[item.rows.length - 1];
    const row: Row = { key: newKey(), w: last?.w ?? "", r: last?.r ?? "10", setId: null, given: last?.w ?? "" };
    return { ...item, rows: [...item.rows, row] };
  });
}

/** Does the page ask for kilograms? A bodyweight exercise does once somebody
 *  adds weight, or did last time. */
export function asksWeight(item: Item): boolean {
  const unit = exerciseNamed(item.name)?.unit ?? "kg";
  return unit === "kg" || (unit === "reps" && (Boolean(item.weighted) || item.rows.some((row) => (typed(row.w) ?? 0) > 0)));
}
export const addWeight = (at: number): void => change(at, (item) => ({ ...item, weighted: true }));

/** Ticks a set. What is missing is returned instead, to be asked for: a
 *  weight left out by mistake used to be kept as 0 kg. */
export function tick(at: number, key: number): Field | null {
  const item = state.items[at];
  const row = item?.rows.find((r) => r.key === key);
  const { sessionId } = state;
  if (!item || !row || row.setId || !sessionId) return null;
  const exercise = exerciseNamed(item.name);
  const weight = Math.min(MOST_KG, typed(row.w) ?? 0);
  const reps = Math.min(MOST_REPS, Math.round(typed(row.r) ?? 0));
  // Somebody's own exercise may well have no weight; and no help is a fine
  // amount of help.
  if (exercise?.unit === "kg" && !isHelp(exercise) && weight <= 0) return "w";
  if (reps < 1) return "r";

  const id = tempId("set");
  const after = item.rows.indexOf(row);
  change(at, (it) => ({
    ...it,
    rows: it.rows.map((r, i) => {
      if (r.key === key) return { ...r, setId: id, r: String(reps) };
      // The sets still to come follow a changed weight, unless they were
      // changed by hand.
      return i > after && !r.setId && r.w === (r.given ?? "") && row.w !== r.w ? { ...r, w: row.w, given: row.w } : r;
    }),
  }));
  vibrate(12);
  logSet({ id, sessionId, name: item.name, category: item.category, weightKg: exercise?.unit === "time" ? 0 : weight, reps }, { quiet: state.editing });
  if (!state.editing && (nextToDo() !== null || !isDone(state.items[at] as Item))) startRest();
  return null;
}

export function untick(at: number, key: number): void {
  const row = state.items[at]?.rows.find((r) => r.key === key);
  const { sessionId } = state;
  if (!row?.setId || !sessionId) return;
  const id = row.setId;
  changeRow(at, key, (r) => ({ ...r, setId: null }));
  vibrate(8);
  if (!state.editing) skipRest();
  void takeBackSet(sessionId, id);
}

// ---------------------------------------------------------------------------
// How it felt: three words, kept as the scale of 1 to 10 the server prices by.
// "About right" is the middle of it, which changes nothing.
// ---------------------------------------------------------------------------
export const FEELS = { easy: 5, right: 7.5, hard: 9 } as const;
export type Feel = keyof typeof FEELS;

const lastSet = (item: Item) => {
  const sets = setsOf(session(), item.name);
  return sets[sets.length - 1];
};

/** null: nothing said. undefined: cannot be said yet. */
export function feelOf(item: Item): Feel | null | undefined {
  if (!isDone(item)) return undefined;
  const last = lastSet(item);
  if (!last || isTempId(last.id)) return undefined;
  if (last.rpe == null) return null;
  return last.rpe <= 5.5 ? "easy" : last.rpe >= 9 ? "hard" : "right";
}

export function feel(item: Item, how: Feel): void {
  const last = lastSet(item);
  if (!last || !state.sessionId) return;
  vibrate(8);
  void rateSet(state.sessionId, last.id, feelOf(item) === how ? null : FEELS[how]);
}

// ---------------------------------------------------------------------------
// The rest between sets. An absolute end, not a countdown, so a phone that
// locked meanwhile shows the right figure when it wakes.
// ---------------------------------------------------------------------------
const REST_ITEM = "rest-seconds";
export const REST_SECONDS = 90;
const LEAST_REST = 15;
const MOST_REST = 600;

const restSeconds = (): number => {
  const mine = Number(readAccountItem(REST_ITEM));
  return mine >= LEAST_REST && mine <= MOST_REST ? mine : REST_SECONDS;
};

export function startRest(seconds = restSeconds()): void {
  set({ rest: { endAt: Date.now() + seconds * 1000, totalMs: seconds * 1000 } }, { keep: false });
}

export function skipRest(): void {
  if (state.rest) set({ rest: null }, { keep: false });
}

/** Ends it with a buzz once its time is up. */
export function finishRestIfDue(now = Date.now()): void {
  if (!state.rest || state.rest.endAt > now) return;
  set({ rest: null }, { keep: false });
  vibrate([30, 80, 30]);
}

/** Longer or shorter, from now on too: the next rest is as long as this one
 *  was made. */
export function adjustRest(bySeconds: number): void {
  const { rest } = state;
  if (!rest) return;
  const seconds = Math.min(MOST_REST, Math.max(LEAST_REST, rest.totalMs / 1000 + bySeconds));
  // It cannot be made shorter, so less of it is none of it.
  if (bySeconds < 0 && seconds * 1000 === rest.totalMs) {
    skipRest();
    return;
  }
  writeAccountItem(REST_ITEM, String(seconds));
  set({ rest: { endAt: rest.endAt + seconds * 1000 - rest.totalMs, totalMs: seconds * 1000 } }, { keep: false });
  finishRestIfDue();
}

// ---------------------------------------------------------------------------
// The end
// ---------------------------------------------------------------------------
export async function finishWorkout(): Promise<void> {
  const { sessionId, routine, finishing } = state;
  const open = session() as (LoggerSession & { cardio?: unknown[] }) | null;
  if (!sessionId || !open || finishing) return;
  skipRest();
  if (!open.sets?.length && !open.cardio?.length) {
    closeSession();
    void discardEmpty(sessionId);
    return;
  }
  set({ finishing: true }, { keep: false });
  const headline = await finishSession(sessionId, routine);
  if (state.sessionId !== sessionId) return; // closed meanwhile, or signed out
  const done = Boolean(session()?.ended_at);
  set({ finishing: false, ...(done ? { finished: headline?.kind ?? "session" } : {}) }, { keep: false });
}

export const editWorkout = (): void => set({ editing: true, at: 0, finished: null }, { keep: false });
export const stopEditing = (): void => set({ editing: false }, { keep: false });

// ---------------------------------------------------------------------------
// Following along
// ---------------------------------------------------------------------------
/** Another workout on screen, or none: the page is not for it. One that got
 *  its real id from the server is the same workout, its page kept under it. */
subscribeLogger(() => {
  const id = activeSessionId();
  if (id === state.sessionId) return;
  if (id && state.sessionId && isTempId(state.sessionId) && !findSession(state.sessionId)) {
    state = { ...state, sessionId: id };
    set({ items: settled(state.items) });
    return;
  }
  if (!id) set(NOTHING, { keep: false });
});

subscribeSessions(() => {
  if (!state.sessionId) return;
  if (!session()) return; // deleted: whoever did it closes the page
  const items = settled(state.items);
  if (items !== state.items) set({ items });
});
