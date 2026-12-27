// The words of the workout screens (i18n/chunks/train.ts). lazy.ts brings them
// together with the screens, so they are always here.
import { useCallback } from "react";
import { useLanguage } from "../i18n";
import { counted, countedSets } from "../i18n/counted";
import type { ChunkKeys } from "../i18n/keys.generated";
import { getLanguage, getLocale, type TranslateArgs, translate } from "../i18n/runtime";
import type { Exercise } from "./exercises/catalogue";
import { exerciseNamed, nameOf } from "./exercises/find";
import { daysBetween, groupsWorked, type Past, type Worked } from "./history";
import type { LoggedSet } from "./sessionModel";

type Keys = ChunkKeys["train"];
export type GymKey = keyof Keys & string;
export type GymT = <K extends GymKey>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

export const gt: GymT = (key, ...vars) => translate(key, vars[0]);

/** gt() for components: draws them again when the language changes. */
export function useGT(): GymT {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<GymT>((key, ...vars) => translate(key, vars[0]), [lang]);
}

/** 1234.5 as it is written here: "1.234,5". */
export const number = (n: number): string => n.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
const some = (n: number, one: GymKey, many: GymKey) => counted(n, translate(one), translate(many), getLanguage());
/** The word alone, for under a large figure. */
export const wordFor = (n: number, one: GymKey, many: GymKey): string => translate(n === 1 ? one : many);
export const countedReps = (n: number): string => some(n, "gym.rep", "gym.reps");
export const countedSeconds = (n: number): string => some(n, "gym.second", "gym.seconds");
export const countedMinutes = (n: number): string => some(n, "gym.minute", "gym.minutes");

/** A sentence with its figures, put into words only when it is shown: the
 *  rules that make one (advice.ts, review.ts) know nothing of languages. */
export interface Say {
  key: GymKey;
  /** `kg`, `n` and `more` are numbers; `reps` and `secs` come with their word. */
  vars?: Record<string, number | string>;
  /** The day it compares with, for "than Thursday". */
  day?: string;
}

const inWords: Record<string, (n: number) => string> = { reps: countedReps, secs: countedSeconds };

export function say({ key, vars = {}, day }: Say): string {
  const words = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === "number" ? (inWords[k] ?? number)(v) : v]));
  return translate(key, { ...words, when: day ? weekday(day) : gt("gym.lastTimeWord") });
}

const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);
/** "joi", "Thursday". */
export const weekday = (iso: string): string => dateOf(iso).toLocaleDateString(getLocale(), { weekday: "long" });
/** "joi, 24 decembrie". */
export const longDay = (iso: string): string => dateOf(iso).toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" });
export const capital = (text: string): string => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

/** "piept, umeri și triceps" */
export function listed(items: string[]): string {
  const last = items[items.length - 1] ?? "";
  return items.length < 2 ? last : gt("gym.and", { list: items.slice(0, -1).join(", "), last });
}

export const groupName = (group: Worked): string => gt(`gym.group.${group}`);
export const equipmentOf = (exercise: Exercise): string => gt(`gym.equipment.${exercise.equipment}`);
/** The word that says it, without its ending: "gantere" is in "cu gantera". */
const stem = (words: string) => words.slice(words.lastIndexOf(" ") + 1, -1);
/** The small line under a name: what it is done with, or, when the name says
 *  that already, what else it is called and what it works. */
export function hintOf(exercise: Exercise): string {
  const name = exercise[getLanguage()].toLowerCase();
  const equipment = equipmentOf(exercise);
  if (!name.includes(stem(equipment))) return equipment;
  if (exercise.en.toLowerCase() !== name) return exercise.en;
  return listed(exercise.muscles.map(muscleName));
}
export const muscleName = (muscle: string): string => translate(`gym.muscle.${muscle}`);
export const shownName = (stored: string): string => nameOf(stored, getLanguage());

/** "60 kg × 8, 8, 7", or each set on its own when the weight changed. */
export function setsInWords(sets: readonly Pick<LoggedSet, "weight_kg" | "reps">[], unit: "kg" | "reps" | "time" = "kg"): string {
  if (unit === "time") return sets.length === 1 ? countedSeconds(sets[0]?.reps ?? 0) : `${sets.map((s) => s.reps).join(", ")} ${gt("gym.seconds")}`;
  const weight = sets[0]?.weight_kg || 0;
  if (sets.every((s) => (s.weight_kg || 0) === weight)) {
    const reps = sets.map((s) => s.reps).join(", ");
    return weight ? `${number(weight)} kg × ${reps}` : sets.length === 1 ? countedReps(sets[0]?.reps ?? 0) : `${reps} ${gt("gym.reps")}`;
  }
  return sets.map((s) => (s.weight_kg ? `${number(s.weight_kg)} kg × ${s.reps}` : String(s.reps))).join(" · ");
}

/** "4 × 8", or "3 × 40 s" where seconds are counted; null without both. */
export function schemeOf(ex: { exercise_name: string; target_sets?: number | null; target_reps?: number | null }): string | null {
  if (!ex.target_sets || !ex.target_reps) return null;
  return `${ex.target_sets} × ${ex.target_reps}${exerciseNamed(ex.exercise_name)?.unit === "time" ? " s" : ""}`;
}

/** "Joi: 60 kg × 8, 8, 7", or "Data trecută: …" when Thursday would not say
 *  which one. */
export function pastLine(past: Past, unit: "kg" | "reps" | "time", today: string): string {
  const sets = setsInWords(past.sets, unit);
  const days = daysBetween(past.date, today);
  return days > 0 && days < 7 ? gt("gym.on", { day: capital(weekday(past.date)), sets }) : gt("gym.lastLine", { sets });
}

/** What a workout is called: the name it was given, or what was worked in it. */
export function titleOf(
  session: { name?: string | null; sets?: readonly { exercise_name: string; category?: string | null }[] | undefined; cardio?: readonly unknown[] | undefined } | null | undefined,
): string {
  if (session?.name) return session.name;
  const groups = groupsWorked(session?.sets ?? []);
  if (!groups.length) return gt(!session?.sets?.length && session?.cardio?.length ? "gym.cardio" : "gym.workout");
  return groupsTitle(groups);
}

export function groupsTitle(groups: Worked[]): string {
  if (groups.length > 3) return gt("gym.whole");
  return listed(groups.map((g, i) => (i ? groupName(g).toLocaleLowerCase(getLocale()) : groupName(g))));
}

export { countedSets };
