// What the PDF report says, worked out before anything is drawn. Pure.
import type { components } from "../api/schema";
import { type Lang, localeOf, translate } from "../i18n/runtime";
import { localDateStr, pad2 } from "../lib/dates";
import { machineLabelKey, paramsSummary } from "../train/cardioModel";
import type { Words } from "./words";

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

/** "21 Jul 2026" in both languages: day first, never the locale's order. */
export function dayLabel(date: string, lang: Lang): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[lang][(m ?? 1) - 1]} ${y}`;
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

/** With its sign, one decimal: "+2.5". */
export function signed(value: number, lang: Lang): string {
  const text = num(value, lang, 1, 1);
  return rounded(value) > 0 ? `+${text}` : text;
}
/** As printed: a change too small to print has no direction either. */
export const rounded = (value: number): number => Number(value.toFixed(1));

/** A name with only what the embedded font can draw (font.ts). Letters typed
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
 *  Measurements and workouts are always the whole history. */
export function withinDays(data: ReportData, from: string): ReportData {
  return {
    ...data,
    logs: data.logs.filter((l) => l.log_date >= from),
    water: data.water.filter((w) => w.log_date >= from),
    weight: data.weight.filter((w) => dayOf(w.logged_at) >= from),
  };
}

// --- Per day, and the cards on top ------------------------------------------

export interface DayTotals {
  date: string;
  meals: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  water: number;
}

export function dailyTotals(logs: readonly FoodLog[], water: readonly Water[]): DayTotals[] {
  const days = new Map<string, DayTotals>();
  const day = (date: string): DayTotals => {
    let d = days.get(date);
    if (!d) {
      d = { date, meals: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, water: 0 };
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
  }
  for (const w of water) day(w.log_date).water += w.amount_ml;
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const byTime = (a: { logged_at: string }, b: { logged_at: string }) => Date.parse(a.logged_at) - Date.parse(b.logged_at);
export const oldestFirst = <T extends { logged_at: string }>(rows: readonly T[]): T[] => [...rows].sort(byTime);

/** Something was done in it: sets, cardio, or an activity logged as burn alone. */
const trained = (s: Session): boolean => !!(s.sets?.length || s.cardio?.length || s.calories_burned);

/** `data` already cut to the chosen days, `from` for the workouts. */
export function reportStats(data: ReportData, days: readonly DayTotals[], from: string) {
  // A day with only water has no meals to average in: it used to count as one
  // of zero calories.
  const fed = days.filter((d) => d.meals > 0);
  const average = (key: "calories" | "protein") => (fed.length ? fed.reduce((sum, d) => sum + d[key], 0) / fed.length : null);
  const weight = oldestFirst(data.weight);
  const [first, last] = [weight[0], weight.at(-1)];
  const workouts = data.workouts.filter((s) => s.session_date >= from && trained(s));
  return {
    activeDays: days.length,
    calories: average("calories"),
    protein: average("protein"),
    water: data.water.reduce((sum, w) => sum + w.amount_ml, 0),
    weightChange: first && last && weight.length > 1 ? last.weight_kg - first.weight_kg : null,
    workouts: workouts.length,
    sets: workouts.reduce((sum, s) => sum + (s.sets?.length ?? 0), 0),
    cardioMinutes: workouts.flatMap((s) => s.cardio ?? []).reduce((sum, c) => sum + (c.duration_minutes || 0), 0),
  };
}

// --- Body measurements, by name ---------------------------------------------

export interface MeasurementGroup {
  name: string;
  entries: Measurement[];
  first: Measurement;
  latest: Measurement;
  sameUnit: boolean;
  /** Null with one reading, or readings in different units. */
  change: number | null;
}

/** Every reading of one thing together, oldest first. "Waist" and "waist" are
 *  the same; anything fuzzier could join two the user meant apart, and a wrong
 *  join prints a wrong change. The last spelling is the one shown. */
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
      // Centimetres minus inches is not a number worth printing.
      const sameUnit = entries.every((m) => m.unit === latest.unit);
      const change = sameUnit && entries.length > 1 ? latest.value - first.value : null;
      return [{ name: printable(latest.name), entries, first, latest, sameUnit, change }];
    })
    // What is measured now leads. By day, not by minute: things measured in
    // one sitting are ordered by how much history they have instead.
    .sort(
      (a, b) =>
        dayOf(b.latest.logged_at).localeCompare(dayOf(a.latest.logged_at)) || b.entries.length - a.entries.length || a.name.localeCompare(b.name),
    );
}

/** What a reading adds to its row: the step from the one before, and the way
 *  from the first. */
export function readingChange(group: MeasurementGroup, i: number): { step: number | null; total: number | null } {
  const [m, before] = [group.entries[i], group.entries[i - 1]];
  if (!m || !before) return { step: null, total: null };
  return {
    step: before.unit === m.unit ? m.value - before.value : null,
    total: group.first.unit === m.unit ? m.value - group.first.value : null,
  };
}

// --- Workouts ---------------------------------------------------------------

export type WorkoutRow =
  | { kind: "set"; time: string; name: string; set: number; reps: number; weight: number; rpe: number | null }
  | { kind: "cardio"; time: string; name: string; detail: string };

export interface WorkoutBlock {
  label: string;
  rows: WorkoutRow[];
}

/** One block per session, oldest first, its sets and cardio in the order they
 *  happened. */
export function workoutBlocks(sessions: readonly Session[], lang: Lang, w: Words): WorkoutBlock[] {
  return sessions
    .filter(trained)
    .sort((a, b) => a.session_date.localeCompare(b.session_date) || Date.parse(a.started_at) - Date.parse(b.started_at))
    .map((s) => {
      const rows: (WorkoutRow & { at: string })[] = [
        ...(s.sets ?? []).map((x) => ({
          kind: "set" as const,
          at: x.logged_at,
          time: clock(x.logged_at),
          name: printable(x.exercise_name),
          set: x.set_number,
          reps: x.reps,
          weight: x.weight_kg,
          rpe: x.rpe ?? null,
        })),
        ...(s.cardio ?? []).map((c) => {
          const label = machineLabelKey(c.machine);
          const parts = [
            `${num(c.duration_minutes, lang)} min`,
            printable(paramsSummary(c.params, (key) => translate(key, undefined, lang))),
            c.calories_burned ? `${num(c.calories_burned, lang)} kcal${c.is_estimate ? ` (${w.estimate})` : ""}` : "",
          ];
          return {
            kind: "cardio" as const,
            at: c.logged_at,
            time: clock(c.logged_at),
            name: label ? translate(label, undefined, lang) : printable(c.machine),
            detail: parts.filter((p) => p && p !== "—").join("  ·  "),
          };
        }),
      ];
      rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const name = s.name ? printable(s.name) : "—";
      const parts = [name === "—" ? w.workout : name, dayLabel(s.session_date, lang), s.calories_burned ? `${num(s.calories_burned, lang)} kcal` : ""];
      return { label: parts.filter(Boolean).join("  ·  "), rows };
    });
}
