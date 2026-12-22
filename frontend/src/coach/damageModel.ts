// Damage Control (UPGRADE_PLAN.md Phase 3.6a; was js/damageControl.js): the
// card that appears after a heavy log to reframe it. Deterministic, no AI:
// this decides WHEN to show it and holds what it shows; the numbers are the
// server's (GET /coach/damage-control, services/damage_control_service.py).
//
// No React here: src/log/logging.ts calls maybeTriggerDamageControl right after every
// new food log, at boot cost. The card itself (DamageControlCard.tsx) is
// mounted the first time it is needed.
import { api } from "../api/api";
import { t as legacyT } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import type { components } from "../api/schema";

export type Plan = components["schemas"]["DamageControlResponse"];

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** Either fires it: this ONE meal is 60% of the day's target (can fire again
 *  later the same day), or today's running total, this meal included, is
 *  140% of it (at most once a day). An ordinary, slightly-over day never. */
export const SINGLE_MEAL_TARGET_FRACTION = 0.6;
export const DAILY_OVERAGE_FRACTION = 1.4;
/** "Move it" when there is no plan: a brisk walk at ~70 kg, MET 4.3 (the
 *  server's walk_minutes_for is the real figure). */
export const BRISK_WALK_KCAL_PER_MIN = 5.3;
export const MOVE_IT_MIN_MINUTES = 5;
export const MOVE_IT_MAX_MINUTES = 60;
/** opener1..N in the dictionaries. */
export const OPENER_COUNT = 6;

export type Trigger = "single_meal" | "daily_overage" | null;

export function triggerReason(mealCalories: number, todayTotalCalories: number, targetCalories: number, overageShownToday: boolean): Trigger {
  if (!targetCalories) return null;
  if (mealCalories >= targetCalories * SINGLE_MEAL_TARGET_FRACTION) return "single_meal";
  if (todayTotalCalories >= targetCalories * DAILY_OVERAGE_FRACTION && !overageShownToday) return "daily_overage";
  return null;
}

/** The walk "Move it" logs: the plan's, else a local estimate, clamped. */
export function moveItMinutes(plan: Plan | null, estimatedOverage: number): number {
  if (plan?.walk_minutes) return plan.walk_minutes;
  const raw = Math.round(Math.max(0, estimatedOverage) / BRISK_WALK_KCAL_PER_MIN);
  return Math.max(MOVE_IT_MIN_MINUTES, Math.min(raw, MOVE_IT_MAX_MINUTES));
}

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export interface DamageState {
  /** Whether the card is wanted on screen. */
  visible: boolean;
  /** Bumped on every trigger: a fresh card (and a fresh opener). */
  shown: number;
  opener: number;
  estimatedOverage: number;
  /** "loading" until the plan lands (the actions wait for it), then the
   *  plan or the reassuring fallback without one. */
  status: "loading" | "plan" | "fallback";
  plan: Plan | null;
  trimming: boolean;
}

const initial: DamageState = { visible: false, shown: 0, opener: 1, estimatedOverage: 0, status: "loading", plan: null, trimming: false };
let snapshot = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<DamageState>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeDamage(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function getDamage(): DamageState {
  return snapshot;
}

let hooks: {
  /** src/main.ts's session opener: logs the walk, with its own Undo toast. */
  openWorkout: (walk: { activity: string; durationMinutes: number }) => void | Promise<void>;
  /** Folds the trim into the app's targets. */
  onTrim: (res: components["schemas"]["TrimTomorrowResponse"]) => void;
} = { openWorkout: () => {}, onTrim: () => {} };

export function setDamageControlHooks(next: Partial<typeof hooks>): void {
  hooks = { ...hooks, ...next };
}

let overageShownDate: string | null = null;
let mounting: Promise<void> | null = null;
function ensureCard(): void {
  if (!mounting) {
    mounting = import("./mountTools").then((m) => {
      m.mountTools();
    });
    mounting.catch(() => {
      mounting = null;
    });
  }
}

/** Right after a new food log. `whenPersisted` is the create-log promise:
 *  the card shows at once, but the plan waits for it so the server's totals
 *  include the meal that triggered it. */
export function maybeTriggerDamageControl({
  mealCalories,
  todayTotalCalories,
  targetCalories,
  whenPersisted,
}: {
  mealCalories: number;
  todayTotalCalories: number;
  targetCalories: number;
  whenPersisted?: Promise<unknown>;
}): void {
  const reason = triggerReason(mealCalories, todayTotalCalories, targetCalories, overageShownDate === localDate());
  if (!reason) return;
  if (reason === "daily_overage") overageShownDate = localDate();
  const shown = snapshot.shown + 1;
  set({
    visible: true,
    shown,
    // Chosen once per showing, so a language switch cannot swap it mid-read.
    opener: 1 + Math.floor(Math.random() * OPENER_COUNT),
    estimatedOverage: todayTotalCalories - targetCalories || mealCalories,
    status: "loading",
    plan: null,
    trimming: false,
  });
  ensureCard();
  Promise.resolve(whenPersisted)
    // An offline-queued or failed save still gets a best-effort plan.
    .catch(() => {})
    .then(() => api.getDamageControlPlan())
    .then(
      (plan) => {
        if (snapshot.shown === shown) set({ status: "plan", plan: plan as Plan });
      },
      () => {
        // Never a dead end for a feature whose whole job is reassurance.
        if (snapshot.shown === shown) set({ status: "fallback", plan: null });
      },
    );
}

export function hideDamageControl(): void {
  if (snapshot.visible) set({ visible: false });
}

export function coast(): void {
  hideDamageControl();
  showToast(translate("damageControl.coastToast"), "default");
}

export async function trimTomorrow(): Promise<void> {
  if (snapshot.trimming) return;
  set({ trimming: true });
  try {
    const res = (await api.trimTomorrow()) as components["schemas"]["TrimTomorrowResponse"];
    hooks.onTrim(res);
    showToast(translate("damageControl.trimApplied", { target: Math.round(res.temp_calorie_override).toLocaleString() }), "success");
    set({ trimming: false });
    hideDamageControl();
  } catch {
    set({ trimming: false });
    showToast(translate("damageControl.trimError"), "error");
  }
}

export function moveIt(): void {
  const minutes = moveItMinutes(snapshot.plan, snapshot.estimatedOverage);
  hideDamageControl();
  void hooks.openWorkout({ activity: translate("damageControl.moveItActivity"), durationMinutes: minutes });
}

/** Sign-out: the card and today's "already shown" belong to the account. */
export function resetDamageControl(): void {
  overageShownDate = null;
  set({ ...initial, shown: snapshot.shown + 1 });
}
