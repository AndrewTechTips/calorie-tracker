// What somebody did before, per exercise, and what it counts as. A set
// logged under an old name counts with the new one (exercises/find.ts).
import { CATEGORY, type Exercise, type Group, GROUPS } from "./exercises/catalogue";
import { exerciseNamed, keyOf } from "./exercises/find";
import { estimateOneRepMax } from "./oneRepMax";
import type { LoggedSet, LoggerSession } from "./sessionModel";

const DAY_MS = 86_400_000;

export type Sessions = readonly Pick<LoggerSession, "id" | "session_date" | "started_at" | "ended_at" | "sets">[];

/** One earlier workout's sets of an exercise, in order. */
export interface Past {
  sessionId: string;
  date: string;
  sets: LoggedSet[];
}

const inOrder = (sets: readonly LoggedSet[]) => [...sets].sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at));

export function setsOf(session: { sets?: readonly LoggedSet[] } | null | undefined, name: string): LoggedSet[] {
  const key = keyOf(name);
  return inOrder((session?.sets ?? []).filter((s) => keyOf(s.exercise_name) === key));
}

const newerFirst = (a: Sessions[number], b: Sessions[number]) =>
  a.session_date === b.session_date ? Date.parse(b.started_at) - Date.parse(a.started_at) : a.session_date < b.session_date ? 1 : -1;

/** Every workout with this exercise before `than`, the latest first. */
export function pastOf(sessions: Sessions, name: string, than: { id: string; session_date: string; started_at: string } | null = null): Past[] {
  return sessions
    .filter((s) => !than || (s.id !== than.id && newerFirst(s, than as Sessions[number]) > 0))
    .map((s) => ({ s, sets: setsOf(s, name) }))
    .filter((x) => x.sets.length > 0)
    .sort((a, b) => newerFirst(a.s, b.s))
    .map(({ s, sets }) => ({ sessionId: s.id, date: s.session_date, sets }));
}

/** On an assisted pull-up the kilograms are help, not load. */
export const isHelp = (exercise: Exercise | null): boolean => exercise?.id === "assisted-pull-up";

/** The kilograms a set moved. Seconds are not repetitions, and help is not
 *  load. */
export function loadOf(set: Pick<LoggedSet, "exercise_name" | "weight_kg" | "reps">): number {
  const exercise = exerciseNamed(set.exercise_name);
  if (exercise?.unit === "time" || isHelp(exercise)) return 0;
  return (set.weight_kg || 0) * (set.reps || 0);
}

export const loadOfSession = (session: { sets?: readonly Pick<LoggedSet, "exercise_name" | "weight_kg" | "reps">[] | undefined } | null | undefined): number =>
  (session?.sets ?? []).reduce((sum, s) => sum + loadOf(s), 0);

/** The most a set says somebody could lift once, or null where that means
 *  nothing (seconds, help, no weight, too many repetitions). */
export function strengthOf(set: Pick<LoggedSet, "exercise_name" | "weight_kg" | "reps">): number | null {
  return loadOf(set) > 0 ? estimateOneRepMax(set.weight_kg, set.reps) : null;
}

/** The best set of each workout with this exercise, oldest first. */
export function strengthOverTime(sessions: Sessions, name: string): { date: string; est: number }[] {
  return pastOf(sessions, name)
    .map((p) => ({ date: p.date, est: Math.max(0, ...p.sets.map((s) => strengthOf(s) ?? 0)) }))
    .filter((p) => p.est > 0)
    .reverse();
}

// ---------------------------------------------------------------------------
// What a workout was
// ---------------------------------------------------------------------------
/** "arms" is only for somebody's own exercise from before the groups split. */
export type Worked = Group | "arms";

const FROM_CATEGORY: Record<string, Worked> = {
  ...Object.fromEntries(GROUPS.map((g) => [CATEGORY[g].toLowerCase(), g])),
  core: "abs",
  arms: "arms",
};

export function groupOfSet(set: { exercise_name: string; category?: string | null }): Worked | null {
  return exerciseNamed(set.exercise_name)?.group ?? FROM_CATEGORY[(set.category ?? "").trim().toLowerCase()] ?? null;
}

const ORDER: Worked[] = [...GROUPS, "arms"];

/** What was worked, in the order it is spoken of. */
export function groupsWorked(sets: readonly { exercise_name: string; category?: string | null }[]): Worked[] {
  const worked = new Set(sets.map(groupOfSet));
  return ORDER.filter((g) => worked.has(g));
}

export interface Done {
  name: string;
  category: string | null;
  sets: LoggedSet[];
}

/** A workout's exercises in the order they were first done. */
export function exercisesOf(session: { sets?: readonly LoggedSet[] } | null | undefined): Done[] {
  const byKey = new Map<string, Done>();
  for (const s of inOrder(session?.sets ?? [])) {
    const key = keyOf(s.exercise_name);
    const done = byKey.get(key);
    if (done) done.sets.push(s);
    else byKey.set(key, { name: s.exercise_name, category: s.category ?? null, sets: [s] });
  }
  return [...byKey.values()];
}

export const daysBetween = (olderIso: string, newerIso: string): number => Math.round((Date.parse(newerIso) - Date.parse(olderIso)) / DAY_MS);

/** The sets of each exercise the last time it was done, by its key: one pass
 *  for a whole list. */
export function lastByExercise(sessions: Sessions): Map<string, LoggedSet[]> {
  const last = new Map<string, LoggedSet[]>();
  for (const s of [...sessions].sort(newerFirst)) {
    for (const done of exercisesOf(s)) {
      const key = keyOf(done.name);
      if (!last.has(key)) last.set(key, done.sets);
    }
  }
  return last;
}

/** How long a workout took, or null when nobody can tell. One never finished
 *  ends at its last set. */
export function minutesOf(session: Pick<LoggerSession, "started_at" | "ended_at" | "sets">): number | null {
  const lastSet = Math.max(0, ...(session.sets ?? []).map((s) => Date.parse(s.logged_at) || 0));
  const end = session.ended_at ? Date.parse(session.ended_at) : lastSet;
  const minutes = Math.round((end - Date.parse(session.started_at)) / 60_000);
  return minutes >= 1 && minutes <= 12 * 60 ? minutes : null;
}
