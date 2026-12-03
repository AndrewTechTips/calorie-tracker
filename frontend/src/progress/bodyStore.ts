// The Weight and Measurements data (UPGRADE_PLAN.md Phase 3.4a). progress.js
// loads it with the rest of the tab and pushes it in here; the React sections
// in the Weight detail sheet read it, and the milestones and the AI Coach's
// forecast read it back. Account data: resetBody() at sign-out.
import { useSyncExternalStore } from "react";
import {
  distinctMeasurementNames,
  type MeasurementEntry,
  measurementsSignature,
  type WeightEntry,
  weightsSignature,
} from "./bodyMath";

export interface BodyState {
  /** Newest first. Null until the first load. */
  weights: WeightEntry[] | null;
  measurements: MeasurementEntry[] | null;
  /** The measurement name the list is narrowed to, "" for all. */
  filter: string;
  /** Bumped each time the Weight sheet opens: the charts measure their
   *  width again once the sheet is laid out. */
  layout: number;
  /** The add/edit measurement sheet. `editing` is kept while it closes. */
  sheetOpen: boolean;
  editing: MeasurementEntry | null;
  sheetSession: number;
}

const initial: BodyState = {
  weights: null,
  measurements: null,
  filter: "",
  layout: 0,
  sheetOpen: false,
  editing: null,
  sheetSession: 0,
};
let snapshot: BodyState = initial;
const listeners = new Set<() => void>();

function set(next: Partial<BodyState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getBody(): BodyState {
  return snapshot;
}

export function subscribeBody(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useBody(): BodyState {
  return useSyncExternalStore(subscribeBody, getBody);
}

/** A refetch that carries the same rows keeps the old array, so nothing
 *  that depends on it renders again. The history is never trimmed to the
 *  retention window, so this is the case that matters for a long account. */
export function setWeights(weights: WeightEntry[]): void {
  const current = snapshot.weights;
  if (current && weightsSignature(current) === weightsSignature(weights)) return;
  set({ weights });
}

export function setMeasurements(measurements: MeasurementEntry[]): void {
  const current = snapshot.measurements;
  if (current && measurementsSignature(current) === measurementsSignature(measurements)) return;
  // A filter on a name that no longer exists falls back to every name.
  const filter = distinctMeasurementNames(measurements).includes(snapshot.filter) ? snapshot.filter : "";
  set({ measurements, filter });
}

export function setMeasurementFilter(filter: string): void {
  if (snapshot.filter !== filter) set({ filter });
}

export function remeasureBodyCharts(): void {
  set({ layout: snapshot.layout + 1 });
}

/** Opens the measurement sheet: empty for a new entry, or on `entry`. */
export function openMeasurementSheet(entry: MeasurementEntry | null = null): void {
  set({ sheetOpen: true, editing: entry, sheetSession: snapshot.sheetSession + 1 });
}

export function closeMeasurementSheet(): void {
  if (snapshot.sheetOpen) set({ sheetOpen: false });
}

export function resetBody(): void {
  set({ ...initial, layout: snapshot.layout, sheetSession: snapshot.sheetSession });
}

let refreshHook: () => Promise<unknown> = async () => {};

/** progress.js's full reload after a weigh-in or a measurement is saved. */
export function setBodyHooks(hooks: { refresh: () => Promise<unknown> }): void {
  refreshHook = hooks.refresh;
}

export function refreshBody(): Promise<unknown> {
  return refreshHook();
}
