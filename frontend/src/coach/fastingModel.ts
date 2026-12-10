// Intermittent fasting's state (UPGRADE_PLAN.md Phase 3.6a; was the top of
// js/fastingTimer.js). Client-side only: the phase, when it started and the
// goal live in localStorage (per account), with no backend route, so it works offline and
// never waits on the dashboard's data.
//
// No React here on purpose: js/app.js imports this at boot to light the
// header button's "a fast is running" dot, and the sheet (FastingSheet.tsx)
// is only loaded when the button is tapped.
//
// Two phases on one ring: "fasting" (the front face, filling toward the
// goal) and "eating" (the back face, toward the window, 24h minus the goal).
// Ending a fast returns to an idle eating phase with nothing running. It
// used to start a fresh eating session instead, which is why Stop looked
// like it restarted the timer.
import { vibrate } from "../../js/ui.js";
import { onAccountChange, readAccountItem, writeAccountItem } from "../data/accountStorage";

export const STORAGE_KEY = "ironlog_fasting_state";
export const MS_PER_HOUR = 3_600_000;
export const VALID_GOAL_HOURS = [16, 18, 20] as const;
export const DEFAULT_GOAL_HOURS = 16;
/** Matches r="88" in the sheet's SVG, the main calorie ring's geometry. */
export const RING_CIRCUMFERENCE = 2 * Math.PI * 88;
/** How long the header button's tap flourish is seen before the sheet's
 *  slide-up covers it (the same as the settings button's). */
export const HEADER_PRESS_MS = 220;

export type GoalHours = (typeof VALID_GOAL_HOURS)[number];
export interface FastingState {
  phase: "fasting" | "eating";
  startedAt: number | null;
  goalHours: GoalHours;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

export function formatDuration(ms: number): string {
  const total = Math.max(Math.floor(ms / 1000), 0);
  return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
}

/** A corrupt or foreign value never reaches the maths: an unknown goal is
 *  16, an unknown phase is eating, and a start time is trusted only if it is
 *  a real, past timestamp (otherwise every elapsed figure is NaN). */
export function parseFastingState(raw: string | null, now = Date.now()): FastingState {
  let parsed: Partial<FastingState> | null = null;
  try {
    parsed = JSON.parse(raw || "null");
  } catch {
    parsed = null;
  }
  const goalHours = (VALID_GOAL_HOURS as readonly number[]).includes(parsed?.goalHours as number) ? (parsed?.goalHours as GoalHours) : DEFAULT_GOAL_HOURS;
  const phase = parsed?.phase === "fasting" ? "fasting" : "eating";
  const startedAt = Number.isFinite(parsed?.startedAt) && (parsed?.startedAt as number) <= now ? (parsed?.startedAt as number) : null;
  return { phase, startedAt, goalHours };
}

/** What both faces show at `now`. Only the live phase has an elapsed time;
 *  the other shows a clean zero rather than a frozen number from whenever it
 *  last ran (which would read as live while flipped away). */
export function fastingView(state: FastingState, now: number) {
  const elapsed = state.startedAt ? Math.max(now - state.startedAt, 0) : 0;
  const fastingMs = state.phase === "fasting" ? elapsed : 0;
  const eatingMs = state.phase === "eating" ? elapsed : 0;
  const goalMs = state.goalHours * MS_PER_HOUR;
  const windowHours = Math.max(24 - state.goalHours, 1);
  const windowMs = windowHours * MS_PER_HOUR;
  return {
    fastingMs,
    eatingMs,
    fastingPct: clamp01(fastingMs / goalMs),
    eatingPct: clamp01(eatingMs / windowMs),
    goalReached: state.phase === "fasting" && fastingMs >= goalMs,
    idle: state.phase === "eating" && !state.startedAt,
    windowClosed: state.phase === "eating" && !!state.startedAt && eatingMs >= windowMs,
    windowHours,
  };
}

/** The once-a-second tick runs only while a fast is live (an idle eating
 *  face never changes). */
export const isTicking = (state: FastingState) => state.phase === "fasting" && !!state.startedAt;

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

function read(): FastingState {
  return parseFastingState(readAccountItem(STORAGE_KEY));
}

let state: FastingState = read();
const listeners = new Set<() => void>();

function set(next: FastingState) {
  state = next;
  writeAccountItem(STORAGE_KEY, JSON.stringify(state));
  for (const fn of listeners) fn();
}

// Signing in brings that account's fast; signing out leaves none running.
onAccountChange(() => {
  state = read();
  for (const fn of listeners) fn();
});

export function subscribeFasting(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getFasting(): FastingState {
  return state;
}

export function startFast(now = Date.now()): void {
  set({ phase: "fasting", startedAt: now, goalHours: state.goalHours });
}

/** A clean, idle baseline, not a fresh eating session. */
export function stopFast(): void {
  set({ phase: "eating", startedAt: null, goalHours: state.goalHours });
}

export function setGoal(goalHours: GoalHours): void {
  set({ ...state, goalHours });
}

// ---------------------------------------------------------------------------
// The header button: the sheet's only way in on the dashboard. Its dot is
// lit only while a fast runs, not during an eating window, which is the idle
// state most of the day and would make the dot mean "almost always on".
// ---------------------------------------------------------------------------

let openSheet: (() => void) | null = null;
let sheetLoading: Promise<void> | null = null;

function openFastingSheet(): Promise<void> {
  if (!sheetLoading) {
    sheetLoading = import("./mountTools").then((m) => {
      openSheet = m.mountTools().openFasting;
    });
    // A failed chunk load (offline) may be retried by the next tap.
    sheetLoading.catch(() => {
      sheetLoading = null;
    });
  }
  return sheetLoading.then(() => openSheet?.());
}

/** Once, at boot (js/app.js). */
export function initFastingHeader(): void {
  const btn = document.getElementById("fasting-header-btn");
  if (!btn) return;
  const paint = () => btn.classList.toggle("fast-active", getFasting().phase === "fasting");
  paint();
  subscribeFasting(paint);
  let pending = false;
  btn.addEventListener("click", () => {
    if (pending) return;
    vibrate(10);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void openFastingSheet();
      return;
    }
    btn.classList.remove("pulse");
    void btn.offsetWidth;
    btn.classList.add("pulse");
    pending = true;
    window.setTimeout(() => {
      pending = false;
      void openFastingSheet();
    }, HEADER_PRESS_MS);
  });
}
