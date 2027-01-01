// The report's figures: what belongs to the chosen days, totals, groups and how
// each is written. Pure; contents.ts makes the report out of them.
import type { components } from "../api/schema";
import { type Lang, localeOf } from "../i18n/runtime";
import { localDateStr, pad2 } from "../lib/dates";
import { keyOf } from "../train/exercises/find";

type S = components["schemas"];
export type FoodLog = S["DailyLogListItem"];
export type Water = S["WaterLogResponse"];
export type Weight = S["WeightLogResponse"];
export type Measurement = S["MeasurementResponse"];
export type Session = S["WorkoutSessionResponse"];

/** Everything the report is made from, as the API gave it. */
export interface ReportData {
  logs: FoodLog[];
  water: Water[];
  weight: Weight[];
  measurements: Measurement[];
  workouts: Session[];
}

// --- Dates, numbers and names as printed ------------------------------------

const MONTHS: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ro: ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sep.", "oct.", "noi.", "dec."],
};

const WEEKDAYS: Record<Lang, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  ro: ["Duminică", "Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă"],
};
const partsOf = (date: string) => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return { y, m, d };
};

/** "21 Jul" in both languages: day first, never the locale's order. */
export function shortDay(date: string, lang: Lang): string {
  const { m, d } = partsOf(date);
  return `${d} ${MONTHS[lang][m - 1]}`;
}
/** "21 Jul 2026". */
export const dayLabel = (date: string, lang: Lang): string => `${shortDay(date, lang)} ${partsOf(date).y}`;

export function weekday(date: string, lang: Lang): string {
  const { y, m, d } = partsOf(date);
  return WEEKDAYS[lang][new Date(y, m - 1, d).getDay()] ?? "";
}

/** "25–31 Dec 2026", and as much more as the two ends do not share. */
export function period(from: string, to: string, lang: Lang, year = true): string {
  const [a, b] = [partsOf(from), partsOf(to)];
  const end = year ? dayLabel(to, lang) : shortDay(to, lang);
  if (from === to) return end;
  if (a.y !== b.y && year) return `${dayLabel(from, lang)} – ${end}`;
  return a.m === b.m && a.y === b.y ? `${a.d}–${end}` : `${shortDay(from, lang)} – ${end}`;
}

export const clock = (iso: string): string => {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** The device's calendar day of something that only has a moment (weight,
 *  measurements). Food, water and workouts carry their own day. */
export const dayOf = (iso: string): string => localDateStr(new Date(iso));

/** In the report's language, not the device's: "2,870.5" or "2.870,5". */
export function num(value: number, lang: Lang, max = 0, min = 0): string {
  // A plain 0, never "-0".
  return new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: max, minimumFractionDigits: min }).format(value).replace(/^-(?=[0.,]+$)/, "");
}

/** With its sign, one decimal: "+2.5", "−0.8". A change too small to print has
 *  no direction either. */
export function signed(value: number, lang: Lang): string {
  const rounded = Number(value.toFixed(1));
  const text = num(Math.abs(rounded), lang, 1, 1);
  return rounded > 0 ? `+${text}` : rounded < 0 ? `−${text}` : text;
}

/** A name with only what the embedded font can draw (design/fonts/make_report_fonts.py). Letters typed
 *  with separate accents, as some keyboards do, are joined first: they used
 *  to lose the accent. Emoji go; a name in another alphabet becomes a dash,
 *  not an empty cell. */
export function printable(text: string | null | undefined): string {
  const kept = (text ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/[^\u0020-\u007e\u00a0-\u024f\u2010-\u2027\u20ac]/gu, "")
    .replace(/ {2,}/g, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(kept) ? kept : "—";
}

// --- The chosen days --------------------------------------------------------

/** The first day of a report over the last `days` days, today included. */
export function firstDay(today: string, days: number): string {
  const [y = 0, m = 1, d = 1] = today.split("-").map(Number);
  return localDateStr(new Date(y, m - 1, d - (days - 1)));
}

/** What belongs to the chosen days. The server cuts by the hour ("the last
 *  48 hours"), which is parts of three days: "Last 2 days" listed three.
 *  Measurements stay whole: each is shown with where it started. */
export function withinDays(data: ReportData, from: string): ReportData {
  return {
    ...data,
    logs: data.logs.filter((l) => l.log_date >= from),
    water: data.water.filter((w) => w.log_date >= from),
    weight: data.weight.filter((w) => dayOf(w.logged_at) >= from),
    workouts: data.workouts.filter((s) => s.session_date >= from && trained(s)),
  };
}

// --- Per day ------------------------------------------

export interface DayTotals {
  date: string;
  meals: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  sugar: number;
  sodium: number;
  water: number;
}

export function dailyTotals(logs: readonly FoodLog[], water: readonly Water[]): DayTotals[] {
  const days = new Map<string, DayTotals>();
  const day = (date: string): DayTotals => {
    let d = days.get(date);
    if (!d) {
      d = { date, meals: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0, water: 0 };
      days.set(date, d);
    }
    return d;
  };
  for (const l of logs) {
    const d = day(l.log_date);
    d.meals++;
    d.calories += l.calories;
    d.protein += l.protein;
    d.carbs += l.carbs;
    d.fats += l.fats;
    d.fiber += l.fiber || 0;
    d.sugar += l.sugar || 0;
    d.sodium += l.sodium || 0;
  }
  for (const w of water) day(w.log_date).water += w.amount_ml;
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const byTime = (a: { logged_at: string }, b: { logged_at: string }) => Date.parse(a.logged_at) - Date.parse(b.logged_at);
export const oldestFirst = <T extends { logged_at: string }>(rows: readonly T[]): T[] => [...rows].sort(byTime);

/** Something was done in it: sets, cardio, or an activity logged as burn alone. */
const trained = (s: Session): boolean => !!(s.sets?.length || s.cardio?.length || s.calories_burned);

// --- Body measurements, by name ---------------------------------------------

export interface MeasurementGroup {
  name: string;
  entries: Measurement[];
  first: Measurement;
  latest: Measurement;
}

/** Every reading of one thing together, oldest first. "Waist" and "waist" are
 *  the same; anything fuzzier could join two the user meant apart. The last spelling is the one shown. */
export function measurementGroups(measurements: readonly Measurement[]): MeasurementGroup[] {
  const groups = new Map<string, Measurement[]>();
  for (const m of oldestFirst(measurements)) {
    const key = m.name.normalize("NFC").trim().toLocaleLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return [...groups.values()]
    .flatMap((entries): MeasurementGroup[] => {
      const [first, latest] = [entries[0], entries.at(-1)];
      if (!first || !latest) return [];
      return [{ name: printable(latest.name), entries, first, latest }];
    })
    // What is measured now leads. By day, not by minute: things measured in
    // one sitting are ordered by how much history they have instead.
    .sort(
      (a, b) =>
        dayOf(b.latest.logged_at).localeCompare(dayOf(a.latest.logged_at)) || b.entries.length - a.entries.length || a.name.localeCompare(b.name),
    );
}

// --- Workouts ---------------------------------------------------------------

/** Minutes, or null when it was never finished or was left open. */
export function minutesOf(s: Session): number | null {
  const minutes = s.ended_at ? Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60_000) : 0;
  return minutes > 0 && minutes <= 360 ? minutes : null;
}

export interface ExerciseSets {
  /** As it was stored. */
  name: string;
  sets: Session["sets"];
}

/** The sets of each exercise together, in the order they were done. */
export function byExercise(sets: Session["sets"]): ExerciseSets[] {
  const found = new Map<string, ExerciseSets>();
  for (const set of oldestFirst(sets)) {
    const key = keyOf(set.exercise_name);
    const exercise = found.get(key) ?? { name: set.exercise_name, sets: [] };
    exercise.sets.push(set);
    found.set(key, exercise);
  }
  return [...found.values()];
}

/** The heaviest; of those as heavy, or without a weight, the one with the most
 *  in it. */
export const bestSet = (sets: Session["sets"]): Session["sets"][number] | null =>
  sets.reduce<Session["sets"][number] | null>(
    (best, set) => (!best || set.weight_kg > best.weight_kg || (set.weight_kg === best.weight_kg && set.reps > best.reps) ? set : best),
    null,
  );
