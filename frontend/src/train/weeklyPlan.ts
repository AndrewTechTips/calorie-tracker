// The weekly plan and the routines it is built from.
// A routine is a reusable exercise template; each weekday can have at
// most one assigned (sql/schema.sql's workout_routines / weekly_plan_days,
// backend/routers/routines.py). Starting a planned day still goes through the
// ordinary session flow (src/train/index.ts::startRoutineToday); nothing
// here logs anything.
//
// No React import: src/app/load.ts loads the plan on every boot for the dashboard's
// "Today is X" banner, which is rendered here too, so this module is in the
// first-load bundle. The week strip and the routine sheets read it through
// usePlan.ts, inside the lazily loaded Train chunk.
import { countedExercises } from "../i18n/counted";
import { api } from "../api/api";
import { onLanguageChange, t } from "../i18n/runtime";
import type { components } from "../api/schema";
import { weekdayOf } from "./planModel";

export type RoutineExercise = components["schemas"]["RoutineExercise"];
export type Routine = components["schemas"]["RoutineResponse"];
export type PlanDay = components["schemas"]["WeeklyPlanDayResponse"];

interface PlanState {
  /** Sparse: one entry per weekday that has a routine (0 = Monday). */
  plan: PlanDay[];
  routines: Routine[];
}

let snapshot: PlanState = { plan: [], routines: [] };
const listeners = new Set<() => void>();

export function getPlanState(): PlanState {
  return snapshot;
}

export function subscribePlan(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(next: Partial<PlanState>) {
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}

export function setPlan(plan: PlanDay[]): void {
  set({ plan });
}

export function setRoutines(routines: Routine[]): void {
  set({ routines });
}

export function todayWeekday(): number {
  return weekdayOf(new Date());
}

export function planForWeekday(weekday: number): PlanDay | null {
  return snapshot.plan.find((d) => d.weekday === weekday) ?? null;
}

/** Today's assigned routine, or null (the Train tab's Today card). */
export function getTodayPlan(): PlanDay | null {
  return planForWeekday(todayWeekday());
}

/** `source` is the plan already on its way in GET /bootstrap; without one,
 *  the plan is fetched on its own. A failure is "no plan": an unmigrated
 *  project or an offline boot just leaves the banner hidden. */
export async function loadWeeklyPlan(source?: Promise<PlanDay[] | null | undefined>): Promise<void> {
  try {
    setPlan(((await (source ?? api.getWeeklyPlan())) as PlanDay[] | null) ?? []);
  } catch {
    setPlan([]);
  }
}

/** Refreshes the routine list; keeps what is cached on failure. */
export async function loadRoutines(): Promise<void> {
  try {
    setRoutines(((await api.listRoutines()) as Routine[] | null) ?? []);
  } catch {
    // Offline or unmigrated: the cached list (often empty) stays.
  }
}

// ---------------------------------------------------------------------------
// The dashboard banner, "Today is Push · 5 exercises planned"
// ---------------------------------------------------------------------------
function renderBanner() {
  const banner = document.getElementById("routine-today-banner");
  const text = document.getElementById("routine-today-banner-text");
  if (!banner || !text) return;
  const plan = getTodayPlan();
  if (!plan) {
    banner.hidden = true;
    return;
  }
  text.textContent = [t("routines.dashboardPrompt", { name: plan.routine_name }), t("routines.dashboardSubtitle", { count: countedExercises(plan.exercises.length) })].join(" · ");
  banner.hidden = false;
}

// "Today" moves at midnight with the app left open: checked on a slow clock
// and whenever the phone comes back to it. It used to be read only when the
// plan changed, so yesterday's routine stayed on the dashboard all day.
const DAY_CHECK_MS = 60_000;
let shownWeekday = todayWeekday();
function followTheDay() {
  const weekday = todayWeekday();
  if (weekday === shownWeekday) return;
  shownWeekday = weekday;
  renderBanner();
}

/** Wires the banner once at boot. `onStart` begins today's planned session. */
export function initRoutineBanner(onStart: (plan: PlanDay) => void): void {
  document.getElementById("routine-today-banner-btn")?.addEventListener("click", () => {
    const plan = getTodayPlan();
    if (plan) onStart(plan);
  });
  subscribePlan(renderBanner);
  onLanguageChange(renderBanner);
  setInterval(followTheDay, DAY_CHECK_MS);
  document.addEventListener("visibilitychange", followTheDay);
  renderBanner();
}

/** Sign-out: the plan and the routines were the last account's. */
export function resetWeeklyPlan(): void {
  set({ plan: [], routines: [] });
}
