// The Predictive Analytics data (UPGRADE_PLAN.md Phase 3.4f; was
// js/analytics.js): GET /analytics/insights and the two writes it offers,
// locking a macro and applying the suggested targets. The math is the
// backend's (services/analytics_service.py); this only fetches and keeps it
// for Analytics.tsx, which renders the adaptive-goals block (Calories) and
// the weight forecast (Weight).
//
// js/app.js imports this module where it used to import analytics.js and
// calls the same two functions: setContext (through its context bridge) and
// renderAnalyticsInsights (boot warm-up, every Progress open, every
// Calories or Weight sheet open).
//
// Two things the old module did not do:
//   * the newest request wins. Those three callers overlap, and an older
//     answer landing last used to repaint over a newer one;
//   * sign-out forgets it (resetAnalytics). The old blocks kept the last
//     account's forecast and suggestion on screen until the next account's
//     fetch landed, and a save in flight could hand the old account's
//     targets to the next one.
import { useSyncExternalStore } from "react";
import { api } from "../api/api";
import { t as legacyT } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import type { components } from "../api/schema";

export type Insights = components["schemas"]["AnalyticsInsightsResponse"];
/** A lock choice as the pill row carries it: "" is none. */
export type LockChoice = "" | "protein" | "carbs" | "fats";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

interface AnalyticsState {
  insights: Insights | null;
  /** The pill just tapped, shown until its save settles. */
  lockChoice: LockChoice | undefined;
  lockPending: boolean;
  applying: boolean;
}

const initial: AnalyticsState = { insights: null, lockChoice: undefined, lockPending: false, applying: false };
let snapshot = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<AnalyticsState>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function useAnalytics(): AnalyticsState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}

export function getAnalytics(): AnalyticsState {
  return snapshot;
}

// Fed by app.js (its analyticsContextBridge). This module never imports
// app.js: that would be a cycle.
let context: {
  /** The whole PUT /targets payload, so a lock round-trips the rest of the
   *  user's targets unchanged. Null while there are no targets. */
  getTargetsPayload: () => components["schemas"]["TargetsUpdate"] | null;
  /** The fresh profile after either write, for app.js's own state. */
  onTargetsUpdated: (targets: unknown) => void;
} = { getTargetsPayload: () => null, onTargetsUpdated: () => {} };

export function setContext(next: Partial<typeof context>): void {
  context = { ...context, ...next };
}

/** Bumped at sign-out: anything started before it lands nowhere. */
let epoch = 0;
let fetchSeq = 0;
let lockSeq = 0;

/** Fetches the insights. Never throws, never toasts: a passive card falls
 *  back to its "log your weight" lines. */
export async function renderAnalyticsInsights(): Promise<void> {
  const mine = ++fetchSeq;
  const at = epoch;
  try {
    const insights = (await api.getAnalyticsInsights()) as Insights;
    if (mine === fetchSeq && at === epoch) set({ insights });
  } catch {
    if (mine === fetchSeq && at === epoch) set({ insights: null });
  }
}

/** A pill tap. The pill shows at once; only the most recent tap may settle
 *  it (two saves in flight can answer in either order), and a failure goes
 *  back to the lock the server has. */
export async function saveLockedMacro(choice: LockChoice): Promise<void> {
  const payload = context.getTargetsPayload();
  if (!payload) return;
  const mine = ++lockSeq;
  const at = epoch;
  const current = () => mine === lockSeq && at === epoch;
  set({ lockChoice: choice, lockPending: true });
  try {
    const updated = await api.updateTargets({ ...payload, locked_macro: choice || null });
    if (!current()) return;
    context.onTargetsUpdated(updated);
    await renderAnalyticsInsights();
  } catch (err) {
    if (!current()) return;
    showToast((err as Error).message || translate("toast.couldNotUpdateTargets"), "error");
  } finally {
    // The pills now follow what the server says (refetched above, or the
    // last good answer after a failure).
    if (current()) set({ lockChoice: undefined, lockPending: false });
  }
}

export async function applyAdaptiveGoal(): Promise<void> {
  if (snapshot.applying) return;
  const at = epoch;
  set({ applying: true });
  try {
    const updated = await api.applyAdaptiveGoal();
    if (at !== epoch) return;
    context.onTargetsUpdated(updated);
    showToast(translate("analytics.applySuccess"), "success");
    await renderAnalyticsInsights();
  } catch (err) {
    if (at !== epoch) return;
    showToast((err as Error).message || translate("analytics.applyError"), "error");
  } finally {
    if (at === epoch) set({ applying: false });
  }
}

/** Sign-out: the next account sees none of this one's numbers. */
export function resetAnalytics(): void {
  epoch++;
  fetchSeq++;
  lockSeq++;
  set(initial);
}
