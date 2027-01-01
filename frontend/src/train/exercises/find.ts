// Finding an exercise: by what somebody types, and by the name a set was
// stored under. No DOM and no request: the whole list is here.
import { distance, stem, words } from "../../lib/words";
import { EXERCISES, type Exercise, type Group } from "./catalogue";

const flat = (text: string) => words(text).join(" ");

// ---------------------------------------------------------------------------
// By a stored name. Sets were logged under wger's English names, the workout
// plans' and whatever people typed themselves before the app had a list of its
// own; all of them must go on counting as the same exercise.
// ---------------------------------------------------------------------------
/** Old names that fit more than one exercise, or none by its words. */
const OLD_NAMES: Record<string, string> = {
  dip: "chest-dip",
  dips: "chest-dip",
  "leg curl": "lying-leg-curl",
  "leg curls": "lying-leg-curl",
  "incline dumbbell press": "db-incline-press",
  "cable pushdown": "triceps-pushdown",
  "walking lunges": "walking-lunge",
  "calf raise": "standing-calf-raise",
  "calf raises": "standing-calf-raise",
  shrug: "db-shrug",
  shrugs: "db-shrug",
  "lunge jump": "jump-lunge",
  pushdown: "triceps-pushdown",
};

const byId = new Map(EXERCISES.map((e) => [e.id, e]));
const byName = new Map<string, Exercise>();
{
  // A word shared by two exercises names neither.
  const shared = new Set<string>();
  for (const e of EXERCISES) {
    for (const word of new Set(e.words.map(flat))) {
      if (byName.has(word)) shared.add(word);
      byName.set(word, e);
    }
  }
  for (const word of shared) byName.delete(word);
  for (const e of EXERCISES) for (const name of [e.en, e.ro]) byName.set(flat(name), e);
  for (const [name, id] of Object.entries(OLD_NAMES)) byName.set(name, byId.get(id) as Exercise);
}

export const exerciseById = (id: string): Exercise | null => byId.get(id) ?? null;

/** The exercise a stored name means, or null for one somebody made up. */
export const exerciseNamed = (name: string | null | undefined): Exercise | null => byName.get(flat(name || "")) ?? null;

/** What two names have in common when they are the same exercise. */
export function keyOf(name: string | null | undefined): string {
  return exerciseNamed(name)?.id ?? `own:${flat(name || "") || (name || "").trim()}`;
}

export const sameExercise = (a: string | null | undefined, b: string | null | undefined): boolean => keyOf(a) === keyOf(b);

/** A stored name as it is shown. Somebody's own exercise stays as they wrote it. */
export function nameOf(stored: string, lang: string): string {
  const e = exerciseNamed(stored);
  return e ? (lang === "ro" ? e.ro : e.en) : stored;
}

// ---------------------------------------------------------------------------
// By typing
// ---------------------------------------------------------------------------
const SMALL = new Set(["cu", "la", "de", "pe", "in", "din", "a", "al", "the", "with", "si", "and", "pentru", "for", "un", "o"]);
const stems = (list: string[]) => list.filter((w) => !SMALL.has(w)).map(stem);

const GROUP_WORDS: Record<Group, string> = {
  chest: "piept chest",
  back: "spate back",
  shoulders: "umeri shoulders",
  biceps: "biceps brate arms",
  triceps: "triceps brate arms",
  legs: "picioare coapse legs",
  glutes: "fese fund glutes",
  calves: "gambe calves",
  abs: "abdomen burta abs core",
  full: "corp intreg full body",
};

interface Looked {
  exercise: Exercise;
  names: { text: string; stems: string[] }[];
  all: string[];
}
const LOOKED: Looked[] = EXERCISES.map((exercise) => {
  const names = [exercise.ro, exercise.en, ...exercise.words].map(words);
  return {
    exercise,
    names: names.map((w) => ({ text: w.join(" "), stems: stems(w) })),
    all: [...names.flat(), ...words(GROUP_WORDS[exercise.group])].map(stem),
  };
});
const VOCABULARY = [...new Set(LOOKED.flatMap((l) => l.names.flatMap((n) => n.text.split(" "))).filter((w) => w.length > 3))];

/** A slip of the finger: "genuflexuni", "pept". Only for a word that begins
 *  nothing in the list, so a word half typed is left alone. */
function mended(word: string): string {
  if (word.length < 4 || VOCABULARY.some((v) => v.startsWith(stem(word)))) return word;
  let best = word;
  let least = word.length < 8 ? 2 : 3;
  for (const v of VOCABULARY) {
    if (Math.abs(v.length - word.length) >= least) continue;
    // Four letters are close to many words: only one that begins the same.
    if (word.length === 4 && v[0] !== word[0]) continue;
    const d = distance(word, v);
    if (d < least) {
      least = d;
      best = v;
    }
  }
  return best;
}

const meets = (asked: string, has: string) => (has === asked ? 1 : Math.min(asked.length, has.length) > 2 && (has.startsWith(asked) || asked.startsWith(has)) ? 0.8 : 0);

function score(text: string, asked: string[], { exercise, names, all }: Looked): number {
  let best = 0;
  names.forEach((name, i) => {
    if (name.text === text) best = Math.max(best, i > 1 ? 99 : 100);
    else if (name.text.startsWith(text)) best = Math.max(best, 80);
    else if (asked.length) {
      const hits = asked.map((a) => Math.max(0, ...name.stems.map((s) => meets(a, s))));
      if (hits.every(Boolean)) best = Math.max(best, (60 * hits.reduce((x, y) => x + y)) / hits.length - name.stems.length / 2);
    }
  });
  // "triceps cablu": words spread over the name, the other words and the group.
  if (asked.length && asked.every((a) => all.some((s) => s.startsWith(a)))) best = Math.max(best, 30);
  return best && best + (exercise.popular ? 5 : 0);
}

/** Best first. Nothing typed, or nothing like it, is an empty list. */
export function findExercises(query: string): Exercise[] {
  const typed = words(query).map(mended);
  const text = typed.join(" ");
  if (!text) return [];
  const asked = stems(typed);
  return LOOKED.map((l) => ({ exercise: l.exercise, points: score(text, asked, l) }))
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points)
    .map((r) => r.exercise);
}
