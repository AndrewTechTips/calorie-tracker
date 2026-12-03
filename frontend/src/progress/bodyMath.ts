// The Weight and Measurements sections' pure parts (UPGRADE_PLAN.md Phase
// 3.4a; was the body half of js/progress.js): the current-weight stat, the
// measurement names, the date/time inputs' values, and the signatures that
// tell a refetch carrying the same data apart from a real change.
import type { components } from "../api/schema";
import { computeLinearTrendRate } from "../../js/nutritionMath.js";

export type WeightEntry = components["schemas"]["WeightLogResponse"];
export type MeasurementEntry = components["schemas"]["MeasurementResponse"];

/** Points before the linear-regression rate is shown. Two is enough to
 *  compute one, but a two-point "rate" is the same information the delta
 *  beside it already shows; from three the smoothing adds something. */
export const WEIGHT_TREND_RATE_MIN_ENTRIES = 3;

export interface WeightStat {
  /** The newest weigh-in, kg. */
  latest: number;
  /** Change from the weigh-in before it, rounded to 0.1 kg; null with one. */
  delta: number | null;
  /** kg/week over every weigh-in; null under the minimum. */
  rate: number | null;
}

/** `entries` newest-first, as the API returns them. Null when empty. */
export function weightStat(entries: readonly WeightEntry[]): WeightStat | null {
  const latest = entries[0];
  if (!latest) return null;
  const previous = entries[1];
  const delta = previous ? Math.round((latest.weight_kg - previous.weight_kg) * 10) / 10 : null;
  const rate =
    entries.length < WEIGHT_TREND_RATE_MIN_ENTRIES
      ? null
      : (computeLinearTrendRate([...entries].reverse(), "weight_kg") as number | null);
  return { latest: latest.weight_kg, delta, rate };
}

/** The CSS modifier a signed change reads as. */
export function trendClass(value: number): "" | " trend-up" | " trend-down" {
  return value > 0 ? " trend-up" : value < 0 ? " trend-down" : "";
}

/** "+0.4", "-1.2", "0". */
export function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value}`;
}

/** Every measurement name the user has logged, sorted. */
export function distinctMeasurementNames(entries: readonly MeasurementEntry[]): string[] {
  return [...new Set(entries.map((e) => e.name))].sort((a, b) => a.localeCompare(b));
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** A local date as an <input type="date"> value. */
export const dateInputValue = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** A local time as an <input type="time"> value. */
export const timeInputValue = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export interface MeasurementDraft {
  name: string;
  value: string;
  unit: string;
  date: string;
  time: string;
}

/** The PATCH/POST body for what the sheet holds, or null when it is not
 *  savable (no name, a value that is not above zero, no date or time). */
export function measurementPayload(draft: MeasurementDraft): { name: string; value: number; unit: string; logged_at: string } | null {
  const name = draft.name.trim();
  const value = Number(draft.value);
  const unit = draft.unit.trim() || "cm";
  if (!name || !(value > 0) || !draft.date || !draft.time) return null;
  const when = new Date(`${draft.date}T${draft.time}`);
  if (Number.isNaN(when.getTime())) return null;
  return { name, value, unit, logged_at: when.toISOString() };
}

/** Weight logs are add/delete only, so id and value say everything. */
export const weightsSignature = (entries: readonly WeightEntry[]) =>
  entries.reduce((sig, e) => `${sig},${e.id}:${e.weight_kg}:${e.logged_at}`, String(entries.length));

/** Measurements are editable: every field a row shows is in it. */
export const measurementsSignature = (entries: readonly MeasurementEntry[]) =>
  entries.reduce((sig, e) => `${sig},${e.id}:${e.name}:${e.value}:${e.unit}:${e.logged_at}`, String(entries.length));
