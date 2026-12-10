// What the scan sheet shows (UPGRADE_PLAN.md 3.7d3; was DOM state in
// js/scan.js). No React: scan.ts writes it, ScanSheet.tsx renders it. The
// review form's own state is scanReviewStore.ts.
import { createLogDayModel } from "./logDay";

export type ScanMode = "photo" | "describe" | "barcode";

/** One at a time: "attachCamera" and "attachConfirm" are the detour that adds
 *  a product's own nutrition facts to a photo or a description. */
export type ScanStage = "upload" | "attachCamera" | "attachConfirm" | "loading" | "result";

/** A product as GET /scan/barcode answers it. */
export interface ScannedProduct {
  food_name: string;
  brand?: string | null;
  image_url?: string | null;
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber?: number;
}

/** A product attached to the meal, already scaled to the weight the user
 *  confirmed (backend/models.py's IngredientItem shape). */
export interface AttachedItem {
  food_name: string;
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
}

export interface LoadingState {
  /** A multi-second AI call: captions that move on and a result-shaped
   *  skeleton. A barcode lookup is neither, and must not borrow them. */
  staged: boolean;
  /** Keep the photo on screen instead of a spinner. */
  photo: boolean;
  textKey: "scan.loadingText" | "scan.barcodeLooking";
}

export interface ScanState {
  stage: ScanStage;
  mode: ScanMode;
  describeText: string;
  contextText: string;
  /** Whether there is a photo to analyze. */
  hasPhoto: boolean;
  previewUrl: string | null;
  /** The dropzone and the camera button: gone once a photo is picked, back
   *  when another tab was looked at, which is how one is re-picked. */
  showSources: boolean;
  photoCamera: boolean;
  /** Under the upload stage, and under the attach camera. Already worded. */
  error: string | null;
  attachError: string | null;
  /** The barcode camera has looked for a while and found nothing. */
  slow: boolean;
  attached: AttachedItem[];
  /** The product waiting for its weight, and the weight as typed. */
  pending: ScannedProduct | null;
  pendingWeight: string;
  loading: LoadingState;
  /** Bumped on every reset, for what the view keeps itself. */
  session: number;
}

const initial = (): Omit<ScanState, "session"> => ({
  stage: "upload",
  mode: "photo",
  describeText: "",
  contextText: "",
  hasPhoto: false,
  previewUrl: null,
  showSources: true,
  photoCamera: false,
  error: null,
  attachError: null,
  slow: false,
  attached: [],
  pending: null,
  pendingWeight: "100",
  loading: { staged: false, photo: false, textKey: "scan.loadingText" },
});

let state: ScanState = { ...initial(), session: 0 };
const listeners = new Set<() => void>();

export const subscribeScan = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getScan = (): ScanState => state;
export function setScan(next: Partial<ScanState>): void {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}
export function resetScanState(): void {
  setScan({ ...initial(), session: state.session + 1 });
}

/** Whether there is something to send. */
export function canAnalyze(s: ScanState): boolean {
  return s.mode === "describe" ? s.describeText.trim().length > 0 || s.attached.length > 0 : s.hasPhoto;
}

/** The day picker under the sheet's title. */
export const scanDay = createLogDayModel();

// The engines find the sheet's <video>s by id, and the view is a lazy
// island: whatever needs one waits here until it is on the page.
let viewReady = false;
let waiting: (() => void)[] = [];
export function whenScanViewReady(fn: () => void): void {
  if (viewReady) fn();
  else waiting.push(fn);
}
export function scanViewIsReady(): void {
  viewReady = true;
  const due = waiting;
  waiting = [];
  for (const fn of due) fn();
}
