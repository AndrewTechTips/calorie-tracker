// The manual-entry sheet's form state (UPGRADE_PLAN.md 3.7c; was DOM state
// read by id in js/app.js). No React: app.js opens the sheet and reads the
// form at submit time synchronously, and the view (ManualForm.tsx) mounts
// lazily. app.js still owns what a submit DOES (the optimistic log, the
// correction, the saved meal) until the dashboard moves in 3.8; it reaches
// the form only through this module.
//
// One sheet, four modes:
//   new       a fresh entry, today or a past day (the day picker shows)
//   editLog   correcting a logged entry (keeps its day; timing shows)
//   editMeal  editing a saved meal (no day, no timing, no favorite)
//   newMeal   composing a saved meal from the Pantry's "+ New" (never logs)
import { createIngredientsModel } from "./ingredientsModel";
import { createLogDayModel } from "./logDay";

export type ManualMode = "new" | "editLog" | "editMeal" | "newMeal";
export type WorkoutTag = "regular" | "pre_workout" | "post_workout";
export type FavoriteType = "meal" | "product";

export interface ManualState {
  mode: ManualMode;
  name: string;
  workoutTag: WorkoutTag;
  saveFavorite: boolean;
  favoriteType: FavoriteType;
  /** The submit button's working label while a save is in flight. */
  busy: null | "updating" | "saving";
  /** Bumped on every open, so the view can reset what it keeps itself. */
  session: number;
}

/** The sheet's ingredient rows and its day. */
export const manualIngredients = createIngredientsModel();
export const manualDay = createLogDayModel();

let state: ManualState = { mode: "new", name: "", workoutTag: "regular", saveFavorite: false, favoriteType: "meal", busy: null, session: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<ManualState>) {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}

export const subscribeManual = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getManual = (): ManualState => state;

/** The day a NEW entry goes into: null = today (see logDay.ts). */
export const getManualTargetDate = (): string | null => manualDay.getState().value;

/** Whether this mode has a meal-timing tag: a logged entry does; a saved
 *  meal is a template that could be eaten pre- or post-workout each time. */
export const hasWorkoutTag = (mode: ManualMode): boolean => mode === "new" || mode === "editLog";

export interface OpenManual {
  mode: ManualMode;
  name?: string;
  workoutTag?: string | null;
  /** The rows to seed; empty for one blank row. */
  ingredients?: readonly unknown[];
  /** A new entry's day (null = today), with GET /day's today and lock. */
  targetDate?: string | null;
  todayDate?: string | null;
  locked?: boolean;
}

/** Seeds the form for an open. A fresh entry then takes back any draft the
 *  OS discarded mid-typing (see the draft section below). */
export function openManual({ mode, name = "", workoutTag, ingredients = [], targetDate = null, todayDate, locked = false }: OpenManual): void {
  manualDay.setVisible(mode === "new");
  manualDay.setDate(mode === "new" ? targetDate : null, { todayDate, locked });
  manualIngredients.setIngredients(ingredients);
  const tag: WorkoutTag = workoutTag === "pre_workout" || workoutTag === "post_workout" ? workoutTag : "regular";
  set({ mode, name, workoutTag: tag, saveFavorite: false, favoriteType: "meal", busy: null, session: state.session + 1 });
  if (mode === "new") restoreManualDraft();
}

export const setManualName = (name: string) => set({ name });
export const setWorkoutTag = (workoutTag: WorkoutTag) => set({ workoutTag });
export const setSaveFavorite = (saveFavorite: boolean) => set({ saveFavorite });
export const setFavoriteType = (favoriteType: FavoriteType) => set({ favoriteType });
export const setManualBusy = (busy: ManualState["busy"]) => set({ busy });

/** Back to a fresh entry's state, at sign-out. */
export function resetManual(): void {
  manualDay.setDate(null);
  manualIngredients.setIngredients([]);
  set({ mode: "new", name: "", workoutTag: "regular", saveFavorite: false, favoriteType: "meal", busy: null, session: state.session + 1 });
}

// ---------------------------------------------------------------------------
// The draft. An installed PWA backgrounded for a while can be discarded and
// reloaded by the OS, not just suspended, silently losing whatever was being
// typed; this is the same sessionStorage fix as the scan sheet's draft.
// Scoped to ONLY a fresh entry, never an edit or a template: restoring a
// stale draft over real data being edited would silently clobber it, a
// worse bug than the one this fixes. Saved on the user's own typing (the
// view calls saveManualDraft from its input events), never on a seed, so
// opening the sheet cannot overwrite a draft before restoring it.
// ---------------------------------------------------------------------------
export const MANUAL_DRAFT_KEY = "ironlog_manual_draft";

export function saveManualDraft(): void {
  if (state.mode !== "new") return;
  const draft = { name: state.name, ingredients: manualIngredients.getIngredients() };
  // Judged on the rows as typed: getIngredients() names an unnamed row
  // "Ingredient", which would make a cleared form look like content.
  const hasContent = draft.name.trim() || manualIngredients.getSnapshot().rows.some((r) => r.ing.food_name.trim() || r.ing.weight_g > 0);
  try {
    if (hasContent) sessionStorage.setItem(MANUAL_DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(MANUAL_DRAFT_KEY);
  } catch {
    // Locked-down or private browsing: the draft is a convenience; the sheet still works.
  }
}

export function clearManualDraft(): void {
  try {
    sessionStorage.removeItem(MANUAL_DRAFT_KEY);
  } catch {
    // See saveManualDraft.
  }
}

function restoreManualDraft(): void {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(MANUAL_DRAFT_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  let draft: { name?: unknown; ingredients?: unknown };
  try {
    draft = JSON.parse(raw);
  } catch {
    clearManualDraft();
    return;
  }
  if (typeof draft.name === "string" && draft.name) set({ name: draft.name });
  if (Array.isArray(draft.ingredients) && draft.ingredients.length) manualIngredients.setIngredients(draft.ingredients);
}

// ---------------------------------------------------------------------------
// What the form's buttons do, registered by js/app.js.
// ---------------------------------------------------------------------------
export interface ManualHooks {
  submit(): void;
  openSmartTool(mode: "photo" | "describe" | "barcode"): void;
  close(): void;
}
let hooks: ManualHooks | null = null;
export const setManualHooks = (next: ManualHooks) => {
  hooks = next;
};
export const manualHooks = (): ManualHooks | null => hooks;
