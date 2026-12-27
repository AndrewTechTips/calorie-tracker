// Choosing exercises: what is on offer, what is ticked, and what happens with
// it. Two ways in: to start a workout, and to add to something (the workout
// under way, a routine being written).
//
// What is on screen keeps its order while it is there: ticking a row never
// moves it.
import { useSyncExternalStore } from "react";
import { CATEGORY, EXERCISES, type Exercise, type Group, STARTERS } from "./exercises/catalogue";
import { exerciseById, exerciseNamed, findExercises, keyOf } from "./exercises/find";
import { exercisesOf, groupOfSet, type Sessions } from "./history";
import type { PlannedExercise } from "./sessionModel";
import { getSessions } from "./sessionsStore";

/** One that can be ticked: ours, or somebody's own. */
export interface Choice {
  name: string;
  category: string | null;
}
export type Tab = "today" | "gear" | Group;

interface Picker {
  open: boolean;
  /** Counts openings: the search and the scroll start over with each. */
  opens: number;
  /** Null starts a workout; otherwise what was chosen goes there. */
  onDone: ((chosen: PlannedExercise[]) => void) | null;
  groups: Group[];
  tab: Tab;
  query: string;
  chosen: Choice[];
  /** Chosen when this tab was opened: they are at the top of it, and stay. */
  pinned: Choice[];
  /** Already where they would be added to. */
  there: ReadonlySet<string>;
  /** Somebody's own exercise, being asked what it works. */
  naming: string | null;
}

let state: Picker = { open: false, opens: 0, onDone: null, groups: [], tab: "today", query: "", chosen: [], pinned: [], there: new Set(), naming: null };
const listeners = new Set<() => void>();
function set(next: Partial<Picker>) {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const getPicker = (): Picker => state;
export const usePicker = (): Picker => useSyncExternalStore(subscribe, getPicker);

export const choiceOf = (e: Exercise): Choice => ({ name: e.en, category: CATEGORY[e.group] });
const keyed = (list: readonly Choice[]) => new Set(list.map((c) => keyOf(c.name)));

/** How many to suggest: a workout is about five exercises, more or less,
 *  however many groups are in it. */
export const eachOf = (groups: number): number => (groups < 2 ? 5 : groups === 2 ? 3 : Math.max(1, Math.floor(8 / groups)));

/** What was done for a group the last time it was trained; for somebody with
 *  no history, a first workout. */
export function suggested(sessions: Sessions, groups: readonly Group[]): Choice[] {
  const newest = [...sessions].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  const chosen: Choice[] = [];
  for (const group of groups) {
    const most = eachOf(groups.length);
    let own: Choice[] = [];
    for (const s of newest) {
      own = exercisesOf(s).filter((d) => groupOfSet({ exercise_name: d.name, category: d.category }) === group);
      if (own.length) break;
    }
    const list = own.length ? own.map(({ name, category }) => ({ name, category })) : STARTERS[group].flatMap((id) => exerciseById(id) ?? []).map(choiceOf);
    const taken = keyed(chosen);
    chosen.push(...list.filter((c) => !taken.has(keyOf(c.name))).slice(0, most));
  }
  return chosen;
}

/** Everything done lately, the newest first, each once. */
export function doneLately(sessions: Sessions, most = 40): Choice[] {
  const seen = new Set<string>();
  const list: Choice[] = [];
  for (const s of [...sessions].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))) {
    for (const { name, category } of exercisesOf(s)) {
      if (seen.has(keyOf(name))) continue;
      seen.add(keyOf(name));
      list.push({ name, category });
    }
    if (list.length >= most) break;
  }
  return list;
}

export interface Section {
  key: "chosen" | "recent" | "own" | "popular" | "others" | "results";
  choices: Choice[];
}

const POPULAR_SHOWN = 12;
const RECENT_SHOWN = 8;

/** The list under the tabs. */
export function sectionsFor({ tab, query, groups, pinned, there }: Pick<Picker, "tab" | "query" | "groups" | "pinned" | "there">, sessions: Sessions): Section[] {
  const free = (list: Choice[]) => list.filter((c) => !there.has(keyOf(c.name)));
  const lately = doneLately(sessions);
  const isOwn = (c: Choice) => !exerciseNamed(c.name);
  const sections: Section[] = [];
  const shown = new Set<string>();
  const add = (key: Section["key"], list: Choice[]) => {
    const choices = free(list).filter((c) => !shown.has(keyOf(c.name)));
    for (const c of choices) shown.add(keyOf(c.name));
    if (choices.length) sections.push({ key, choices });
  };

  const asked = query.trim();
  if (asked) {
    const folded = keyOf(asked).replace(/^own:/, "");
    const own = lately.filter((c) => isOwn(c) && keyOf(c.name).includes(folded));
    add("results", [...own, ...findExercises(asked).slice(0, 25).map(choiceOf)]);
    return sections;
  }
  if (tab === "gear") {
    const free = EXERCISES.filter((e) => e.equipment === "body");
    add("popular", free.filter((e) => e.popular).map(choiceOf));
    add("others", free.filter((e) => !e.popular).map(choiceOf));
    return sections;
  }
  if (tab === "today") {
    const wanted = new Set<string>(groups);
    const fits = (c: Choice) => !wanted.size || wanted.has(groupOfSet({ exercise_name: c.name, category: c.category }) ?? "");
    add("chosen", pinned);
    add("recent", lately.filter(fits).slice(0, RECENT_SHOWN));
    add("popular", EXERCISES.filter((e) => e.popular).map(choiceOf).filter(fits).slice(0, POPULAR_SHOWN));
    return sections;
  }
  const inGroup = (c: Choice) => groupOfSet({ exercise_name: c.name, category: c.category }) === tab;
  add("own", lately.filter((c) => isOwn(c) && inGroup(c)));
  add("popular", EXERCISES.filter((e) => e.group === tab && e.popular).map(choiceOf));
  add("others", EXERCISES.filter((e) => e.group === tab && !e.popular).map(choiceOf));
  return sections;
}

// ---------------------------------------------------------------------------
// Opening, choosing
// ---------------------------------------------------------------------------
function openWith(next: Partial<Picker>) {
  set({ open: true, opens: state.opens + 1, onDone: null, groups: [], tab: "today", query: "", chosen: [], pinned: [], there: new Set(), naming: null, ...next });
}

export function pickToStart(groups: Group[]): void {
  const chosen = suggested(getSessions() as Sessions, groups);
  openWith({ groups, chosen, pinned: chosen });
}

export function pickToAdd(there: readonly string[], onDone: (chosen: PlannedExercise[]) => void): void {
  openWith({ there: new Set(there.map(keyOf)), onDone });
}

export const closePicker = (): void => {
  if (state.open) set({ open: false, onDone: null, naming: null });
};

export const setTab = (tab: Tab): void => set({ tab, query: "", naming: null, pinned: state.chosen });
export const setQuery = (query: string): void => set({ query: query.slice(0, 100), naming: null, ...(query.trim() ? {} : { pinned: state.chosen }) });
export const isChosen = (name: string): boolean => state.chosen.some((c) => keyOf(c.name) === keyOf(name));

export function toggle(choice: Choice): void {
  const key = keyOf(choice.name);
  const without = state.chosen.filter((c) => keyOf(c.name) !== key);
  set({ chosen: without.length < state.chosen.length ? without : [...state.chosen, choice] });
}

/** May what was typed be added as somebody's own? Not when it is the name of
 *  one there is. */
export const canAddOwn = (query: string): boolean => query.trim().length > 1 && !exerciseNamed(query);
export const askAboutOwn = (): void => set({ naming: state.query.trim().replace(/\s+/g, " ") });
export const backToSearch = (): void => set({ naming: null });

export function addOwn(group: Group | null): void {
  const { naming } = state;
  if (!naming) return;
  const choice: Choice = { name: naming.charAt(0).toLocaleUpperCase() + naming.slice(1), category: group ? CATEGORY[group] : null };
  const chosen = isChosen(choice.name) ? state.chosen : [...state.chosen, choice];
  set({ chosen, pinned: chosen, tab: "today", query: "", naming: null });
}

export const asPlan = (chosen: readonly Choice[]): PlannedExercise[] => chosen.map((c) => ({ exercise_name: c.name, category: c.category }));
