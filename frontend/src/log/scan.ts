// The scan sheet's engine: a photo, a description or a barcode in, a reviewed
// entry out. No React, so src/main.ts can open the sheet at once; ScanSheet.tsx
// renders scanStore.ts and calls the actions below. The pieces it drives are
// their own modules: scanImage (compression), barcodeScanner, voiceInput,
// scanCacheKeys, scanErrors, scanThumbs, scanReviewStore.
import { api } from "../api/api";
import { getCachedAiResponse, putCachedAiResponse } from "../data/db";
import { getLanguage, t } from "../i18n/runtime";
import { scaleMacrosByWeight } from "../lib/nutritionMath";
import { closeSheet, openSheet } from "../components/sheets";
import { showToast } from "../components/toast";
import { barcodeStreamEnded, startBarcodeScanner, stopBarcodeScanner } from "./barcodeScanner";
import type { Aggregate, Ingredient } from "./ingredientsModel";
import { isWithinLogWindow } from "./logDay";
import { describeCacheKey, photoCacheKey } from "./scanCacheKeys";
import { type ApiError, attachErrorMessage, barcodeErrorMessage, scanErrorMessage } from "./scanErrors";
import { compressImage } from "./scanImage";
import type { FavoriteType } from "./manualStore";
import { mountScanSheet } from "./scanMount";
import {
  getReview,
  populateReview,
  resetReview,
  reviewIngredients,
  type ScanResultLike,
  setReviewCached,
  setReviewContext,
  setReviewHooks,
} from "./scanReviewStore";
import { getScan, resetScanState, type ScanMode, type ScannedProduct, scanDay, setScan, whenScanViewReady } from "./scanStore";
import { saveScanThumbnail } from "./scanThumbs";
import { stopVoiceInput, toggleVoiceInput, type VoiceTarget } from "./voiceInput";

/** An entry being edited (a Journal card or a saved meal) that this scan adds
 *  to, rather than logging something new: confirming hands the merged rows
 *  back to that entry's own form. Built by manualSheet.ts. */
export interface ScanEditContext {
  kind: "log" | "savedMeal";
  id: string;
  existingIngredients?: Ingredient[] | null;
  [key: string]: unknown;
}

export interface ScanPayload extends Aggregate {
  food_name: string;
  ingredients: Ingredient[];
  source: "ai";
  corrected?: number[];
  log_date?: string;
  workout_tag?: string;
}

export interface ScanHooks {
  /** logging.ts's submitNewLog. `onFavoriteSaved` is always called once when
   *  `favoriteName` is given. */
  logNewFood(
    payload: ScanPayload,
    options: { favoriteName?: string; favoriteType: FavoriteType; onFavoriteSaved: (meal: { id?: string } | null) => void },
  ): unknown;
  announceLogged(payload: ScanPayload): void;
  onThumbnailsUpdated(): void;
  onReturnToEdit(context: ScanEditContext, ingredients: Ingredient[], photo: File | null, corrected: number[]): void;
}
let hooks: ScanHooks | null = null;

/** Matches backend/routers/scan.py's MAX_ATTACHED_ITEMS. */
export const MAX_ATTACHED_ITEMS = 3;
/** A beat between an unknown barcode and looking again: time to read the
 *  error and reposition. */
const BARCODE_RETRY_MS = 1200;

let selectedFile: File | null = null;
/** The day a new entry goes into: null = today (see logDay.ts). */
let targetDate: string | null = null;
let editContext: ScanEditContext | null = null;

// Which opening of the sheet this is. Closing and resetting both move it on,
// and everything asynchronous started in one (an answer, a lookup, a photo
// being resized, a camera prompt, a retry) checks it before touching the
// next: without it an answer to an abandoned scan took over the new one, and
// a camera allowed late ran behind a closed sheet.
let run = 0;

// ---------------------------------------------------------------------------
// End Day lock: fed by src/app/render.ts.
// ---------------------------------------------------------------------------
let dayEnded = false;
let dayEndedDate: string | null = null;
export function setDayLockContext(dayState: { ended?: boolean; date?: string } | null | undefined): void {
  dayEnded = Boolean(dayState?.ended);
  dayEndedDate = dayState?.date || null;
}

// Checked by everything that starts a camera, calls the AI or logs, not just
// when the sheet opens: the day can be ended (in another tab, on another
// device) while it is already open. Adding to an existing entry and logging
// to a past day are never locked, like the backend's own rule
// (routers/day.py).
function blockedByDayLock(): boolean {
  if (!dayEnded || editContext) return false;
  if ((targetDate || dayEndedDate) !== dayEndedDate) return false;
  showToast(t("day.addBlockedToast"), "error");
  return true;
}

// ---------------------------------------------------------------------------
// The draft: an installed PWA is discarded by the OS when backgrounded, which
// reloads the page (a photo pick is exactly when Android does it).
// sessionStorage survives that reload and not a closed tab. `open` is written
// the instant the sheet opens and cleared the instant it closes, however it
// closes, so after a reload it means "the page went away under it" and
// src/app/session.ts reopens it. A photo and attached products cannot be kept.
// ---------------------------------------------------------------------------
const DRAFT_KEY = "ironlog_scan_draft";

interface Draft {
  open?: boolean;
  mode?: ScanMode;
  targetDate?: string | null;
  describeText?: string;
  contextText?: string;
}

function readDraft(): Draft {
  try {
    return (JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "{}") as Draft | null) ?? {};
  } catch {
    return {};
  }
}

// Storage can be blocked (private browsing): losing the draft is fine.
function writeDraft(draft: Draft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* see above */
  }
}

function saveDraft(): void {
  // A last word of dictation can arrive after the sheet closed, and must not
  // mark it open again.
  if (document.getElementById("scan-sheet")?.hidden) return;
  const { mode, describeText, contextText } = getScan();
  writeDraft({ open: true, mode, targetDate, describeText, contextText });
}

/** Also for someone who has typed nothing yet. */
function markSheetOpen(): void {
  writeDraft({ ...readDraft(), open: true, mode: getScan().mode, targetDate });
}

/** Also at sign-out: the next account must not inherit it. */
export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* see writeDraft */
  }
}

/** Read once at boot, before anything closes the sheet. */
export function wasScanSheetOpenBeforeReload(): boolean {
  return readDraft().open === true;
}

function restoreDraft(): void {
  const draft = readDraft();
  if (draft.describeText) setScan({ describeText: draft.describeText });
  if (draft.contextText) setScan({ contextText: draft.contextText });
  // Nothing typed to come back to in barcode mode, so not straight into it.
  if (draft.mode && draft.mode !== "barcode" && draft.mode !== getScan().mode) setScanMode(draft.mode);
}

function draftTargetDate(): string | null {
  const date = readDraft().targetDate ?? null;
  // A draft can outlive the window (a tab left open for days), and the
  // backend would refuse it: today, then.
  return isWithinLogWindow(date, dayEndedDate) ? date : null;
}

export function setDescribeText(describeText: string): void {
  setScan({ describeText });
  saveDraft();
}
export function setContextText(contextText: string): void {
  setScan({ contextText });
  saveDraft();
}

// ---------------------------------------------------------------------------
// Voice: two of the engine's mount points (voiceInput.ts), which writes the
// field itself and then says so.
// ---------------------------------------------------------------------------
const fieldText = (id: string) => (document.getElementById(id) as HTMLTextAreaElement | null)?.value ?? "";
const VOICE_TARGETS: Record<"describe" | "photo", VoiceTarget> = {
  describe: {
    fieldId: "scan-describe-text",
    micBtnId: "scan-mic-btn",
    hintId: "scan-mic-hint",
    maxLength: 800,
    onUpdate: () => setDescribeText(fieldText("scan-describe-text")),
    onError: (error) => setScan({ error }),
  },
  photo: {
    fieldId: "scan-context",
    micBtnId: "scan-photo-mic-btn",
    hintId: "scan-photo-mic-hint",
    maxLength: 300,
    onUpdate: () => setContextText(fieldText("scan-context")),
    onError: (error) => setScan({ error }),
  },
};
export const toggleScanVoice = (field: "describe" | "photo"): void => toggleVoiceInput(VOICE_TARGETS[field]);

// ---------------------------------------------------------------------------
// The barcode camera (barcodeScanner.ts): the Barcode tab's, or the attach
// detour's. One at a time.
// ---------------------------------------------------------------------------
type BarcodeUse = "tab" | "attach";
const BARCODE_VIDEO = { tab: "barcode-video", attach: "attach-barcode-video" } as const;
let barcodeUse: BarcodeUse = "tab";
let retryTimer: ReturnType<typeof setTimeout> | undefined;

function stopBarcodeCamera(): void {
  stopBarcodeScanner();
  clearTimeout(retryTimer);
  setScan({ slow: false });
}

function startBarcodeCamera(use: BarcodeUse): void {
  if (blockedByDayLock()) return;
  barcodeUse = use;
  setScan({ slow: false });
  const mine = run;
  whenScanViewReady(() => {
    // The view mounts lazily, and the sheet may have moved on meanwhile.
    const { mode, stage } = getScan();
    if (mine !== run || !(use === "tab" ? mode === "barcode" : stage === "attachCamera")) return;
    startBarcodeScanner(document.getElementById(BARCODE_VIDEO[use]) as HTMLVideoElement, {
      onDetected: use === "tab" ? onBarcode : onAttachBarcode,
      onError: (kind) => {
        const message = t(kind === "unsupported" ? "scan.barcodeUnsupported" : "scan.barcodeCameraError");
        setScan(use === "tab" ? { error: message } : { attachError: message });
      },
      // The hint turns actionable; the camera keeps looking.
      onSlow: () => setScan({ slow: true }),
    });
  });
}

async function onBarcode(code: string): Promise<void> {
  const mine = run;
  stopBarcodeCamera();
  showLoading({ staged: false, photo: false, textKey: "scan.barcodeLooking" });
  try {
    const result = await api.scanBarcode(code);
    if (mine === run) showResult(result, { isProduct: true });
  } catch (err) {
    if (mine !== run) return;
    setScan({ stage: "upload", error: barcodeErrorMessage(err as ApiError) });
    retryTimer = setTimeout(() => {
      if (getScan().mode === "barcode") startBarcodeCamera("tab");
    }, BARCODE_RETRY_MS);
  }
}

// ---------------------------------------------------------------------------
// The photo: the in-page camera, or a file. The camera is deliberately not an
// <input capture> handoff to the phone's own app: coming back from that can
// reload the page and lose the sheet.
// ---------------------------------------------------------------------------
let photoStream: MediaStream | null = null;
let photoRun = 0;
const photoVideo = () => document.getElementById("photo-camera-video") as HTMLVideoElement | null;

export function stopPhotoCamera(): void {
  photoRun++;
  for (const track of photoStream?.getTracks() ?? []) track.stop();
  photoStream = null;
  const video = photoVideo();
  if (video) video.srcObject = null;
  setScan({ photoCamera: false, showSources: true });
}

export async function startPhotoCamera(): Promise<void> {
  if (blockedByDayLock()) return;
  const mine = ++photoRun;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch {
    if (mine === photoRun) setScan({ error: t("scan.barcodeCameraError") });
    return;
  }
  const video = photoVideo();
  // Stopped (the sheet closed, another tab) while the prompt was up.
  if (mine !== photoRun || !video) {
    for (const track of stream.getTracks()) track.stop();
    return;
  }
  photoStream = stream;
  video.srcObject = stream;
  await video.play().catch(() => {});
  if (mine === photoRun) setScan({ showSources: false, photoCamera: true });
}

export async function capturePhoto(): Promise<void> {
  const video = photoVideo();
  if (!video?.videoWidth) return; // a tap before the first frame
  const mine = run;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (mine !== run) return;
  stopPhotoCamera();
  if (!blob) {
    setScan({ error: t("scan.errorGeneric") });
    return;
  }
  // A File, not a bare Blob: compressImage() renames it when it re-encodes.
  await selectFile(new File([blob], "capture.jpg", { type: "image/jpeg" }));
}

// The preview's object URL keeps its Blob (~284 KB for a phone photo) alive
// for the life of the tab until revoked. There is one at a time: a new pick,
// a reset and closing the sheet each hand the last one back.
function releasePreview(): void {
  const url = getScan().previewUrl;
  if (!url) return;
  setScan({ previewUrl: null });
  URL.revokeObjectURL(url);
}

let latestPick = 0;
export async function selectFile(file: File | null | undefined): Promise<void> {
  if (!file?.type.startsWith("image/")) return;
  const mine = run;
  const pick = ++latestPick;
  const processed = await compressImage(file);
  if (mine !== run || pick !== latestPick) return;
  selectedFile = processed;
  releasePreview();
  setScan({ previewUrl: URL.createObjectURL(processed), hasPhoto: true, showSources: false, error: null });
}

// ---------------------------------------------------------------------------
// A product attached to the meal: its exact nutrition facts ride along with
// a photo or description of the rest (a homemade sandwich and this loaf of
// bread). The backend adds them up, it does not estimate them again
// (routers/scan.py's _merge_attached_items).
// ---------------------------------------------------------------------------
export function openAttachCamera(): void {
  setScan({ stage: "attachCamera", attachError: null });
  startBarcodeCamera("attach");
}

export function closeAttachCamera(): void {
  stopBarcodeCamera();
  setScan({ stage: "upload" });
}

async function onAttachBarcode(code: string): Promise<void> {
  const mine = run;
  stopBarcodeCamera();
  // Cancel goes back to the upload stage with the lookup still out.
  const stillThere = () => mine === run && getScan().stage === "attachCamera";
  try {
    const result = (await api.scanBarcode(code)) as ScannedProduct;
    if (stillThere()) setScan({ stage: "attachConfirm", pending: result, pendingWeight: "100" });
  } catch (err) {
    if (!stillThere()) return;
    setScan({ attachError: attachErrorMessage(err as ApiError) });
    retryTimer = setTimeout(() => {
      if (stillThere()) startBarcodeCamera("attach");
    }, BARCODE_RETRY_MS);
  }
}

export const setPendingWeight = (pendingWeight: string): void => setScan({ pendingWeight });

export function cancelAttach(): void {
  setScan({ stage: "upload", pending: null });
}

export function confirmAttach(): void {
  const { pending, pendingWeight, attached } = getScan();
  if (!pending) return;
  const weight = Number(pendingWeight) || 0;
  if (weight <= 0) {
    showToast(t("toast.needsWeight"), "error");
    return;
  }
  const { calories, protein, carbs, fats, fiber } = scaleMacrosByWeight(pending, weight);
  setScan({
    stage: "upload",
    pending: null,
    attached: [...attached, { food_name: pending.food_name, weight_g: weight, calories, protein, carbs, fats, fiber }],
  });
}

export function removeAttached(index: number): void {
  setScan({ attached: getScan().attached.filter((_, i) => i !== index) });
}

// ---------------------------------------------------------------------------
// The sheet itself
// ---------------------------------------------------------------------------
export function setScanMode(mode: ScanMode): void {
  stopPhotoCamera();
  stopVoiceInput();
  stopBarcodeCamera();
  setScan({ mode, error: null });
  if (mode === "barcode") startBarcodeCamera("tab");
}

function showLoading(loading: ReturnType<typeof getScan>["loading"]): void {
  setScan({ stage: "loading", error: null, loading });
}

/** `isProduct`: a barcode or catalog match, a label rather than a guess. */
function showResult(result: ScanResultLike, { isProduct = false, cached = false } = {}): void {
  populateReview(result, { isProduct, genericNote: t("scan.aiEstimateNote") });
  if (cached) setReviewCached(true);
  setScan({ stage: "result" });
}

function reset(): void {
  run++;
  stopPhotoCamera();
  stopBarcodeCamera();
  stopVoiceInput();
  releasePreview();
  selectedFile = null;
  targetDate = null;
  editContext = null;
  resetReview();
  resetScanState();
}

/** However the sheet was closed: no camera or microphone may outlive it, and
 *  a deliberate close forgets the draft. */
function onClosed(): void {
  run++;
  stopPhotoCamera();
  stopBarcodeCamera();
  stopVoiceInput();
  clearDraft();
  releasePreview();
}

export function pickDay(date: string | null): void {
  targetDate = date;
  setReviewContext({ targetDate: date });
  markSheetOpen();
}

// Hidden while adding to an existing entry, which keeps its own day.
// `dayEndedDate` is the backend's timezone-aware today, ended or not.
function syncDay(): void {
  scanDay.setVisible(!editContext);
  scanDay.setDate(targetDate, { todayDate: dayEndedDate, locked: dayEnded });
  setReviewContext({ appending: Boolean(editContext), targetDate });
}

/**
 * Prepares the sheet; the caller then opens it (openSheet("scan-sheet")).
 * False, with the toast already shown, when the day is locked.
 *
 * No `mode` is the + button or the reopening after a reload: photo, with the
 * draft restored. A `mode` (a Smart Tools or empty-journal button) is that
 * tool, right now, and a stale draft must not override it. `date` is the
 * past day the caller was adding to; `context` the entry being edited.
 */
export function openScanSheetFresh(mode: ScanMode | null = null, date: string | null = null, context: ScanEditContext | null = null): boolean {
  mountScanSheet();
  reset();
  // After reset(), which clears both, and before anything asks the day lock.
  // In the other order every scan started from a past day logged to today,
  // and an ended day refused the barcode camera to an entry being edited.
  targetDate = date || (mode || context ? null : draftTargetDate());
  editContext = context;
  if (blockedByDayLock()) return false;
  syncDay();
  if (mode) setScanMode(mode);
  else restoreDraft();
  markSheetOpen();
  return true;
}

/** The shortcut on the app's icon: as the + button does. */
export function openScan(): void {
  if (openScanSheetFresh()) openSheet("scan-sheet");
}

/** With a photo shared to the app. Looked at only once they say so: there may
 *  be something to add about it, and it is one of the day's scans. */
export async function openScanWithPhoto(photo: Promise<File | null>): Promise<void> {
  if (!openScanSheetFresh("photo")) return;
  openSheet("scan-sheet");
  const mine = run;
  const file = await photo;
  if (mine !== run) return;
  if (file?.type.startsWith("image/")) await selectFile(file);
  else setScan({ error: t("scan.sharedPhotoMissing") });
}

/** Straight to the review with a product found by search (Discover). */
export function openProductResult(result: ScanResultLike): void {
  mountScanSheet();
  reset();
  syncDay();
  openSheet("scan-sheet");
  showResult(result, { isProduct: true });
}

// ---------------------------------------------------------------------------
// Analyze, and confirm
// ---------------------------------------------------------------------------
export async function analyze(): Promise<void> {
  if (blockedByDayLock()) return;
  const mine = run;
  const { mode, describeText, contextText, attached } = getScan();
  const description = mode === "describe" ? describeText.trim() : null;
  const context = contextText.trim();
  const file = selectedFile;
  // Attached products alone are enough: the backend then just adds them up.
  if (description === null ? !file : !description && !attached.length) return;
  stopVoiceInput();

  // Best effort: a hash that fails is a cache miss.
  let cacheKey: string | null = null;
  try {
    cacheKey = description === null ? await photoCacheKey(file as File, context, attached, getLanguage()) : await describeCacheKey(description, attached, getLanguage());
  } catch {
    /* no cache this time */
  }
  const cached = cacheKey ? ((await getCachedAiResponse(cacheKey)) as ScanResultLike | null) : null;
  if (mine !== run) return;
  if (cached) {
    showResult(cached, { cached: true });
    return;
  }

  showLoading({ staged: true, photo: description === null, textKey: "scan.loadingText" });
  try {
    const result = description === null ? await api.scanFood(file as File, context, attached) : await api.scanDescription(description, attached);
    // Kept even if the sheet moved on: it was paid for.
    if (cacheKey) putCachedAiResponse(cacheKey, result);
    if (mine === run) showResult(result);
  } catch (err) {
    if (mine !== run) return;
    setScan({ stage: "upload", error: scanErrorMessage(err as ApiError, { describeMode: description !== null }) });
  }
}

function submitReview(): void {
  if (blockedByDayLock() || !hooks) return;
  const review = getReview();
  const ingredients = reviewIngredients.getIngredients();
  const name = review.name.trim();
  // One ingredient shows no name of its own (IngredientsView's flat form):
  // the sheet's name is its name.
  if (ingredients.length === 1 && ingredients[0]) ingredients[0] = { ...ingredients[0], food_name: name };
  const payload: ScanPayload = { food_name: name, ...reviewIngredients.getAggregate(), ingredients, source: "ai", corrected: reviewIngredients.getCorrected() };
  if (targetDate) payload.log_date = targetDate;
  // A toast, not the upload stage's error, which is off screen here.
  if (payload.weight_g <= 0) {
    showToast(t("toast.needsWeight"), "error");
    return;
  }
  const photo = selectedFile; // reset() clears it

  // Adding to an entry being edited logs nothing itself: its form comes back
  // with both sets of rows, and saving is that form's, unchanged.
  if (editContext) {
    const context = editContext;
    const already = context.existingIngredients || [];
    const merged = [...already, ...ingredients];
    const corrected = reviewIngredients.getCorrected().map((idx) => already.length + idx);
    closeSheet("scan-sheet");
    clearDraft();
    reset();
    hooks.onReturnToEdit(context, merged, photo, corrected);
    return;
  }

  payload.workout_tag = review.workoutTag;
  const favoriteName = review.saveFavorite ? payload.food_name : undefined;
  const { favoriteType } = review;
  hooks.announceLogged(payload);
  closeSheet("scan-sheet");
  clearDraft();
  reset();
  // logNewFood creates the favorite; this is how its id gets back to where
  // the photo is. With no favorite nothing would ever resolve it.
  let resolveFavorite: (meal: { id?: string } | null) => void = () => {};
  const favorite = new Promise<{ id?: string } | null>((resolve) => {
    resolveFavorite = resolve;
  });
  const logged = hooks.logNewFood(payload, { favoriteName, favoriteType, onFavoriteSaved: resolveFavorite });
  if (!favoriteName) resolveFavorite(null);
  saveScanThumbnail(photo, payload, Promise.resolve(logged) as Promise<{ id?: string; logged_at?: string } | undefined>, hooks.onThumbnailsUpdated, favorite);
}

/** Once, at boot. */
export function initScan(next: ScanHooks): void {
  hooks = next;
  setReviewHooks({ submit: submitReview });
  const sheet = document.getElementById("scan-sheet");
  if (!sheet) return;

  // Cancel, the backdrop, a swipe, Back, a submit, sign-out: they all end in
  // `hidden`.
  new MutationObserver(() => {
    if (sheet.hidden) onClosed();
  }).observe(sheet, { attributes: true, attributeFilter: ["hidden"] });

  // A phone stops a backgrounded page's cameras and leaves a frozen frame,
  // with no error: start whichever was on screen again on the way back.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || sheet.hidden) return;
    if (getScan().photoCamera && photoStream?.getTracks().some((track) => track.readyState === "ended")) startPhotoCamera();
    if (barcodeStreamEnded()) startBarcodeCamera(barcodeUse);
  });
}
