// The week's trends as the Calories and Macros detail sections read them
// (UPGRADE_PLAN.md Phase 3.4b). index.ts publishes into it from
// renderFromCache(): after a fetch, a live food log (syncLiveTotals) and a
// language switch. Account data: resetTrends() at sign-out.
import { useSyncExternalStore } from "react";
import {
  type TrendDay,
  type TrendLog,
  type TrendTargets,
  trendDaysSignature,
  trendTargetsSignature,
} from "./trendsMath";

export interface TrendsState {
  /** Oldest first, the last one today. Null until the first load. */
  days: TrendDay[] | null;
  targets: TrendTargets | null;
  /** The retention window's food logs, src/data/appState.ts's state.logs. */
  logs: TrendLog[] | null;
  /** The missed day the streak was carried over, drawn as frozen in the history. */
  frozenDate: string | null;
  /** Bumped each time the Calories or Macros sheet opens: the chart and
   *  the two collapsible lists measure themselves again once the sheet is
   *  laid out (measured while it is hidden, everything is 0px). */
  layout: number;
}

const initial: TrendsState = { days: null, targets: null, logs: null, frozenDate: null, layout: 0 };
let snapshot: TrendsState = initial;
const listeners = new Set<() => void>();

function set(next: Partial<TrendsState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function getTrends(): TrendsState {
  return snapshot;
}

export function subscribeTrends(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useTrends(): TrendsState {
  return useSyncExternalStore(subscribeTrends, getTrends);
}

/** index.ts patches its own days in place on a live food log, so the
 *  store keeps copies. Whatever carries the same data as what is already
 *  here keeps the old reference, so nothing that depends on it renders
 *  again: the second paint of every tab visit (cache, then the refetch)
 *  usually changes nothing. */
export function setTrends(next: {
  days: readonly TrendDay[];
  targets: TrendTargets | null;
  logs: readonly TrendLog[] | null;
  frozenDate: string | null;
}): void {
  const patch: Partial<TrendsState> = {};
  if (!snapshot.days || trendDaysSignature(snapshot.days) !== trendDaysSignature(next.days)) {
    patch.days = next.days.map((d) => ({ ...d }));
  }
  if (trendTargetsSignature(snapshot.targets) !== trendTargetsSignature(next.targets)) {
    patch.targets = next.targets ? { ...next.targets } : null;
  }
  // state.logs is replaced on every change rather than editing it.
  if (snapshot.logs !== next.logs) patch.logs = next.logs ? (next.logs as TrendLog[]) : null;
  if (snapshot.frozenDate !== next.frozenDate) patch.frozenDate = next.frozenDate;
  if (Object.keys(patch).length) set(patch);
}

export function remeasureTrendCharts(): void {
  set({ layout: snapshot.layout + 1 });
}

/** Sign-out. The layout counter is not account data. */
export function resetTrends(): void {
  set({ ...initial, layout: snapshot.layout });
}

// Opening a day is src/log/dayDetail.ts's, handed in through
// index.ts's initProgress.
let hooks: { onDayClick?: (day: TrendDay) => void } = {};

export function setTrendsHooks(next: typeof hooks): void {
  hooks = next;
}

export function openTrendDay(day: TrendDay): void {
  hooks.onDayClick?.(day);
}
