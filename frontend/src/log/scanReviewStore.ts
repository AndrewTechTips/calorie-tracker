// The scan sheet's review form. No React: scan.ts seeds it when a result comes
// back and reads it at confirm time, synchronously. ScanReview.tsx renders it.
import type { FavoriteType } from "./manualStore";
import { asImplicitIngredient, createIngredientsModel } from "./ingredientsModel";
import { classifyConfidence, type ConfidenceTier } from "./scanConfidence";

export type WorkoutTag = "regular" | "pre_workout" | "post_workout";

export interface ScanResultLike {
  food_name: string;
  brand?: string | null;
  image_url?: string | null;
  confidence_note?: string | null;
  ingredients?: readonly { macro_source?: string | null }[] | null;
  [key: string]: unknown;
}

export interface ReviewState {
  name: string;
  /** "verified" for a barcode or catalog product, else the AI tier. */
  tier: ConfidenceTier;
  /** A barcode/catalog match: editing it does not make it more verified. */
  isProduct: boolean;
  /** The model's own note, or the generic one, or "" (barcode: its own note). */
  note: string | null;
  /** Shown as the user's own number once anything is edited. */
  corrected: boolean;
  cached: boolean;
  brand: string | null;
  imageUrl: string | null;
  workoutTag: WorkoutTag;
  saveFavorite: boolean;
  favoriteType: FavoriteType;
  /** Appending to an entry being edited: no favorite, no timing, "Add to entry". */
  appending: boolean;
  /** The day a new entry goes into (null = today), for the button label. */
  targetDate: string | null;
  /** Bumped on every populate and reset, for what the view keeps itself. */
  session: number;
}

/** The review's ingredient rows. */
export const reviewIngredients = createIngredientsModel();

const initial = (): Omit<ReviewState, "session"> => ({
  name: "",
  tier: "db-verified",
  isProduct: false,
  note: null,
  corrected: false,
  cached: false,
  brand: null,
  imageUrl: null,
  workoutTag: "regular",
  saveFavorite: false,
  favoriteType: "meal",
  appending: false,
  targetDate: null,
});

let state: ReviewState = { ...initial(), session: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<ReviewState>) {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}

export const subscribeReview = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getReview = (): ReviewState => state;

/** The rows as they were put in the form; null while they are being put there. */
let given: readonly unknown[] | null = null;
function putRows(ingredients: readonly unknown[]): void {
  given = null;
  reviewIngredients.setIngredients(ingredients);
  given = reviewIngredients.getSnapshot().rows.map((r) => r.ing);
}

/** A fresh sheet: everything back to its defaults, rows included. */
export function resetReview(): void {
  putRows([]);
  set({ ...initial(), session: state.session + 1 });
}

/**
 * Seeds the form with a result. `isProduct` is a barcode or catalog match: a
 * real label, not a probabilistic guess, so it is "verified" whatever its
 * note says. An AI result's tier comes from its note and its macro sources;
 * when it is not database verified and the model left no note, the generic
 * "this is the AI's own estimate" note explains why. The user's choices
 * (timing, favorite) and the sheet's context (appending, day) are kept.
 */
export function populateReview(result: ScanResultLike, { isProduct = false, genericNote = "" } = {}): void {
  putRows(result.ingredients?.length ? result.ingredients : [asImplicitIngredient(result)]);
  const note = result.confidence_note || "";
  const tier: ConfidenceTier = isProduct ? "verified" : classifyConfidence(note, result.ingredients);
  const shown = isProduct ? note : note || (tier !== "db-verified" ? genericNote : "");
  set({
    name: result.food_name,
    tier,
    isProduct,
    note: shown || null,
    corrected: false,
    cached: false,
    brand: result.brand || null,
    imageUrl: result.image_url || null,
    session: state.session + 1,
  });
}

export const setReviewCached = (cached: boolean) => set({ cached });
/** Typed by the person: an edit, like a changed row. */
export function setReviewName(name: string): void {
  set({ name });
  markCorrected();
}
export const setReviewWorkoutTag = (workoutTag: WorkoutTag) => set({ workoutTag });
export const setReviewSaveFavorite = (saveFavorite: boolean) => set({ saveFavorite });
export const setReviewFavoriteType = (favoriteType: FavoriteType) => set({ favoriteType });
export const setReviewContext = (ctx: { appending?: boolean; targetDate?: string | null }) => set(ctx);

/**
 * A real edit to the name or the rows: the numbers are no longer the AI's
 * guess but the user's own, as trustworthy as a database match. A barcode
 * match stays "Verified Match": editing it does not make it more verified.
 * Idempotent past the first edit.
 */
function markCorrected(): void {
  if (state.corrected || state.isProduct) return;
  set({ corrected: true });
}

// A row that only opened or closed still holds the ingredient it was given:
// looking at a number is not correcting it.
reviewIngredients.subscribe(() => {
  const { rows } = reviewIngredients.getSnapshot();
  if (given && (rows.length !== given.length || rows.some((r, idx) => r.ing !== given?.[idx]))) markCorrected();
});

// What the confirm button does, registered by scan.ts (kept here, not in
// the component, so scan.ts can register it without pulling React into the
// first load).
export interface ReviewHooks {
  submit(): void;
}
let hooks: ReviewHooks | null = null;
export const setReviewHooks = (next: ReviewHooks) => {
  hooks = next;
};
export const reviewHooks = (): ReviewHooks | null => hooks;
