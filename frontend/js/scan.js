import { api } from "./api.js";
import { closeSheet, escapeHtml, getActivePillType, openSheet, resetPillTabs, showToast, wirePillTabs } from "./ui.js";
import { getLanguage, getLocale, onLanguageChange, t } from "./i18n.js";
import { createLogDayPicker, isWithinLogWindow } from "../src/log/dayPicker";
import { asImplicitIngredient, createIngredientsEditor } from "../src/log/ingredientsEditor";
import { scaleMacrosByWeight } from "./nutritionMath.js";
import { getCachedAiResponse, putCachedAiResponse } from "./db.js";
import { barcodeStreamEnded, startBarcodeScanner, stopBarcodeScanner } from "../src/log/barcodeScanner";
import { describeCacheKey, photoCacheKey } from "../src/log/scanCacheKeys";
import { CONFIDENCE_ICONS, CONFIDENCE_LABEL_KEYS, classifyConfidence, verifiedCount } from "../src/log/scanConfidence";
import { attachErrorMessage, barcodeErrorMessage, scanErrorMessage } from "../src/log/scanErrors";
import { compressImage } from "../src/log/scanImage";
import { saveScanThumbnail } from "../src/log/scanThumbs";
import { isVoiceInputSupported, stopVoiceInput, toggleVoiceInput } from "../src/log/voiceInput";

// The thumbnail cache and the voice engine moved out (src/log/scanThumbs.ts,
// src/log/voiceInput.ts); re-exported so their callers are unchanged.
export { getScanThumbnailUrl, refreshThumbnailCache, replaceScanThumbnail } from "../src/log/scanThumbs";
export { isVoiceInputSupported, stopVoiceInput, toggleVoiceInput } from "../src/log/voiceInput";

const el = (id) => document.getElementById(id);

// On mobile, "tap to take a photo" is the natural affordance; on a laptop
// there's no camera capture flow worth advertising, and dragging a saved
// image in is the natural one instead — so the two hint different actions.
// This depends on pointer type, not just language, so it's resynced here
// (rather than being a plain data-i18n element) both at boot and on every
// language change.
const IS_POINTER_FINE = window.matchMedia("(pointer: fine)").matches;
const dropzoneHint = () => (IS_POINTER_FINE ? t("scan.dropzonePointer") : t("scan.dropzoneTouch"));

let selectedFile = null;
// Perf audit Sprint 1 (MEM-1) — the object URL currently backing the photo
// preview, tracked so it can be revoked.
//
// An object URL is a registration in the document's blob store, not a plain
// string: until it is revoked the Blob behind it stays alive for the life of
// the tab, whatever the <img> pointing at it does afterwards. Clearing
// .src only releases the *decoded* bitmap, which is why this leaked silently
// — the retained bytes sit outside the JS heap, so a heap snapshot shows
// nothing and a page reload (which does not destroy the tab) never reclaims
// them. Every photo picked for a scan is a post-compressImage() JPEG (~284KB
// on a real phone photo, see compressImage's own comment), so a long session
// of scanning accumulated megabytes of unreachable image data.
//
// Tracked in one variable rather than an array because exactly one preview
// exists at a time — selectFile() below replaces the previous one, and
// resetScanSheet() drops the last. That is deliberately NOT the same
// lifecycle as scanObjectUrls further down (the recent-scans thumbnail
// cache), which legitimately holds many URLs alive at once for as long as
// Today's Journal is rendering them.
let previewObjectUrl = null;
let scanMode = "photo"; // "photo" | "describe" | "barcode"
// Set by openScanSheetFresh() when this sheet was opened from a food-entry
// modal's own Smart Tools row while backdating a past day (see app.js's
// openManualSheet and src/log/manualStore.ts's getManualTargetDate) —
// applied to the confirm payload's log_date below, exactly like the
// manual-entry form's own backdate handling, so a scan reached that way logs to the day the user actually meant instead
// of silently landing on today. null (the default, and what every other
// entry point into this sheet leaves it at) means "today," same as omitting
// log_date entirely.
let scanTargetDate = null;
// Set by openScanSheetFresh() when this sheet was opened from an EXISTING
// entry's own Smart Tools row (a Today's Journal card, or a Saved Meal) —
// see app.js's openSmartTool. Shape: { kind: "log" | "savedMeal", id,
// existingFoodName, existingIngredients }. When set, confirming this scan
// does NOT create a brand-new entry — it merges this scan's ingredients
// into the existing ones and hands the combined list back to the
// centralized edit modal for review (see onReturnToEdit below), so
// "forgot to log Bread with that meal" appends to what's already there
// instead of duplicating the whole meal as a second Journal card. null (the
// default, and what every other entry point into this sheet leaves it at)
// means "this is logging something brand new," the original behavior.
let scanEditContext = null;

// Barcode-scanned product(s) attached alongside a photo/description — see
// the "Attach barcode product" flow below. Each entry is already a final
// {food_name, weight_g, calories, protein, carbs, fats, fiber} object scaled
// to the weight the user confirmed (see confirmAttachedItem), ready to send
// straight to the backend as-is (backend/models.py's IngredientItem shape).
let scanAttachedItems = [];
const MAX_ATTACHED_ITEMS = 3; // matches backend/routers/scan.py's MAX_ATTACHED_ITEMS
let pendingAttachResult = null; // raw scanBarcode() result awaiting weight confirmation
let attachRetryTimeout = null;

// ---------------------------------------------------------------------------
// End Day lock — fed by app.js on every render() (same stashed-primitives
// pattern as mealSuggester.js's/src/coach/coachInsight.ts's own setContext), since this
// module has no access to app.js's `state`. Deliberately just the two raw
// values rather than a single pre-computed "locked" boolean: whether a
// given scan attempt is actually blocked also depends on scanEditContext/
// scanTargetDate above, which only this module knows about — see
// blockedByDayLock().
let dayEnded = false;
let dayEndedDate = null;
export function setDayLockContext(dayState) {
  dayEnded = Boolean(dayState?.ended);
  dayEndedDate = dayState?.date || null;
}

// The single choke point every camera-start/AI-call trigger in this file
// checks first — see its call sites (openScanSheetFresh, startPhotoCamera,
// startBarcodeCamera, the analyze button, the confirm submit) for why each
// needed its own call rather than relying on just one of them: a scan sheet
// already open before the day was ended (rapid End Day/Reopen toggling, or
// another tab/device) must still be caught at every one of those points, not
// just at the moment the sheet was first opened. Editing/appending to an
// existing entry (scanEditContext set) and backdating to a different day
// (scanTargetDate resolving to something other than today) are both never
// locked, exactly like the backend's own rule (routers/day.py).
function blockedByDayLock() {
  if (!dayEnded || scanEditContext) return false;
  const targetDate = scanTargetDate || dayEndedDate;
  if (targetDate !== dayEndedDate) return false;
  showToast(t("day.addBlockedToast"), "error");
  return true;
}

// ---------------------------------------------------------------------------
// In-progress draft + open-state persistence — installed PWAs get
// aggressively memory-discarded by the OS when backgrounded (see
// startPhotoCamera's own comment below for another angle on the same
// underlying issue), which fully reloads the page rather than merely
// suspending it: a user typing a description, switching apps to reply to a
// message, and coming back to find the sheet reset to blank — or gone
// entirely, dumped back on the dashboard mid-scan — is this exact failure
// mode, not a bug in any one event handler. sessionStorage (not
// localStorage) is the right scope — it survives that reload but doesn't
// need to survive a deliberate close of the tab/app the way a real saved
// preference would.
//
// `open: true` is the field that actually fixes the reported bug: it's
// written the instant the sheet opens (markSheetOpenForRecovery, called from
// openScanSheetFresh) and cleared the instant it's genuinely dismissed (see
// the MutationObserver on #scan-sheet's `hidden` attribute in initScan,
// below — one observer covers every dismissal path uniformly: Cancel,
// backdrop tap, swipe-to-dismiss, and submit, rather than needing each one
// to remember to clear it individually). app.js's boot sequence checks
// wasScanSheetOpenBeforeReload() right after sign-in resolves and, if true,
// reopens the sheet automatically instead of leaving the user to notice
// something vanished and hunt for it — the sheet stays "fully intact and
// visible" across a backgrounding-triggered reload, not just across a
// deliberate close/reopen. The two free-text fields ride along in the same
// object since they're cheap and already had their own recovery path; a
// selected photo/attached barcode items are not recoverable from a plain
// string, so those stay lost the way they always were.
// ---------------------------------------------------------------------------
const DRAFT_KEY = "ironlog_scan_draft";

function saveDraft() {
  const draft = {
    open: true,
    mode: scanMode,
    targetDate: scanTargetDate,
    describeText: el("scan-describe-text").value,
    contextText: el("scan-context").value,
  };
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* sessionStorage can throw in some locked-down/private-browsing contexts
       — losing the draft-recovery convenience is fine, the sheet still works */
  }
}

// Written the moment the sheet opens, independent of saveDraft() above (which
// only fires on text input) — a user who opens the sheet and switches apps
// before typing anything must still be recognized as "had it open" when the
// app comes back.
function markSheetOpenForRecovery() {
  try {
    const existing = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "{}");
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...existing, open: true, mode: scanMode, targetDate: scanTargetDate }));
  } catch {
    /* see saveDraft's comment */
  }
}

// Exported so app.js's onSignedOut can forget any in-progress scan draft —
// otherwise a next sign-in in the same tab (a shared/test device, or the
// same user signing back in) could inherit a stale "reopen the scan sheet"
// flag left by a session that ended by signing out rather than by actually
// closing the sheet.
export function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* see saveDraft's comment */
  }
}

// Read once at app boot (see app.js's onSignedIn) — true only when the sheet
// was left open by a session that never got a chance to close it cleanly
// (i.e. the page reloaded out from under it), never for a normal dismissal,
// since every real close path clears this same key (see the MutationObserver
// in initScan below).
export function wasScanSheetOpenBeforeReload() {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "{}").open === true;
  } catch {
    return false;
  }
}

// Called once, right after resetScanSheet() has already blanked everything —
// deliberately a separate step rather than folded into resetScanSheet itself,
// since resetScanSheet is also what runs right after a real submit (where the
// draft must stay cleared, not come back).
function restoreDraftIfAny() {
  let raw;
  try {
    raw = sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  let draft;
  try {
    draft = JSON.parse(raw);
  } catch {
    clearDraft();
    return;
  }
  if (draft.describeText) el("scan-describe-text").value = draft.describeText;
  if (draft.contextText) el("scan-context").value = draft.contextText;
  updateDescribeCharCount();
  updateAnalyzeButtonState();
  // barcode mode has nothing typed to restore — it's a camera-driven lookup,
  // not a text draft, so there's no reason to reopen straight into it.
  if (draft.mode && draft.mode !== "barcode" && draft.mode !== scanMode) setScanMode(draft.mode);
}

function updateAnalyzeButtonState() {
  if (scanMode === "describe") {
    const hasText = el("scan-describe-text").value.trim().length > 0;
    const hasAttached = scanAttachedItems.length > 0;
    el("scan-analyze-btn").disabled = !(hasText || hasAttached);
    return;
  }
  el("scan-analyze-btn").disabled = !selectedFile;
}

// The button's label depends on *both* the active scan mode and the current
// language, so — same pattern as auth.js's submit button — it's resynced
// here on every mode change and again on every language change, rather than
// being a static data-i18n element. Describing a meal in text and being told
// to "analyze photo" was a real, reported inaccuracy: the button must name
// whichever action it's actually about to take.
function updateAnalyzeButtonLabel() {
  el("scan-analyze-btn").textContent = scanMode === "describe" ? t("scan.analyzeBtnDescribe") : t("scan.analyzeBtn");
}

// The barcode camera is src/log/barcodeScanner.ts. This module keeps which
// video it is bound to (the Barcode tab's #barcode-video or the attach
// overlay's #attach-barcode-video: only one ever runs) and the hint under it.
let barcodeVideoElId = "barcode-video";
let barcodeRetryTimeout = null;

function stopBarcodeCamera() {
  stopBarcodeScanner();
  clearTimeout(barcodeRetryTimeout);
  clearTimeout(attachRetryTimeout);
  resetBarcodeHint(barcodeVideoElId);
}

function showElError(elId, message) {
  el(elId).hidden = false;
  el(elId).textContent = message;
}

function showScanError(message) {
  showElError("scan-error", message);
}

// What a failure says is src/log/scanErrors.ts.

// Voice input is src/log/voiceInput.ts. Two of its mount points are here:
// the description and the photo's context field.
const VOICE_TARGETS = {
  describe: {
    fieldId: "scan-describe-text",
    micBtnId: "scan-mic-btn",
    hintId: "scan-mic-hint",
    maxLength: 800,
    onUpdate: () => {
      updateDescribeCharCount();
      updateAnalyzeButtonState();
      saveDraft();
    },
    onError: showScanError,
  },
  photo: {
    fieldId: "scan-context",
    micBtnId: "scan-photo-mic-btn",
    hintId: "scan-photo-mic-hint",
    maxLength: 300,
    onUpdate: () => saveDraft(),
    onError: showScanError,
  },
};

function updateDescribeCharCount() {
  el("scan-describe-count").textContent = `${el("scan-describe-text").value.length} / 800`;
}

function barcodeHintEl(videoElId) {
  return el(videoElId)?.closest(".barcode-viewport")?.parentElement?.querySelector(".barcode-hint") || null;
}

function resetBarcodeHint(videoElId) {
  const hintEl = barcodeHintEl(videoElId);
  if (hintEl?.dataset.i18n) hintEl.textContent = t(hintEl.dataset.i18n);
}

async function startBarcodeCamera(onDetected, videoElId = "barcode-video", errorElId = "scan-error") {
  if (blockedByDayLock()) return;
  barcodeVideoElId = videoElId;
  resetBarcodeHint(videoElId);
  await startBarcodeScanner(el(videoElId), {
    onDetected,
    onError: (kind) => showElError(errorElId, t(kind === "unsupported" ? "scan.barcodeUnsupported" : "scan.barcodeCameraError")),
    // The static hint turns actionable; the camera keeps running.
    onSlow: () => {
      const hintEl = barcodeHintEl(videoElId);
      if (hintEl) hintEl.textContent = t("scan.barcodeReadTimeoutHint");
    },
  });
}

// ---------------------------------------------------------------------------
// Photo camera — an in-page live capture, deliberately not a plain
// <input capture> handoff to a separate native camera app: on several
// mobile browsers, returning from that handoff can suspend or fully reload
// the page, silently losing the whole scan sheet's state. Same getUserMedia
// approach as barcode mode above, just without a detection loop — the user
// taps the shutter instead of it firing automatically.
// ---------------------------------------------------------------------------
let photoStream = null;

function stopPhotoCamera() {
  if (photoStream) {
    photoStream.getTracks().forEach((track) => track.stop());
    photoStream = null;
  }
  const video = el("photo-camera-video");
  if (video) video.srcObject = null;
  el("photo-camera-viewport").hidden = true;
  el("photo-source-row").hidden = false;
}

async function startPhotoCamera() {
  if (blockedByDayLock()) return;
  try {
    photoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch {
    showScanError(t("scan.barcodeCameraError"));
    return;
  }
  const video = el("photo-camera-video");
  video.srcObject = photoStream;
  await video.play().catch(() => {});
  el("photo-source-row").hidden = true;
  el("photo-camera-viewport").hidden = false;
}

async function capturePhoto() {
  const video = el("photo-camera-video");
  if (!video.videoWidth) return; // not ready yet — ignore a too-early tap
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  stopPhotoCamera();
  if (!blob) {
    showScanError(t("scan.errorGeneric"));
    return;
  }
  // Wrapped in a File (not a bare Blob) so it carries a .name — compressImage()
  // relies on that when it re-encodes an oversized image.
  selectFile(new File([blob], "capture.jpg", { type: "image/jpeg" }));
}

function setScanMode(mode) {
  scanMode = mode;
  document.querySelectorAll(".scan-mode-tab").forEach((btn) => {
    const selected = btn.dataset.mode === mode;
    btn.classList.toggle("active", selected);
    btn.setAttribute("aria-selected", String(selected));
  });
  el("scan-photo-mode").hidden = mode !== "photo";
  el("scan-describe-mode").hidden = mode !== "describe";
  el("scan-barcode-mode").hidden = mode !== "barcode";
  // Shown for photo and describe (both spend the shared AI quota), hidden
  // for barcode (a separate, unlimited lookup); the auto-triggering barcode
  // mode also has no manual "analyze" step.
  el("scan-analyze-btn").hidden = mode === "barcode";
  // The attach-a-barcode add-on only makes sense alongside a photo/description
  // — the Barcode tab itself already IS a standalone barcode lookup.
  el("scan-attach-section").hidden = mode === "barcode";
  el("scan-error").hidden = true;
  stopPhotoCamera();
  stopVoiceInput();
  updateAnalyzeButtonLabel();
  updateAnalyzeButtonState();

  if (mode === "barcode") {
    startBarcodeCamera(handleBarcodeDetected);
  } else {
    stopBarcodeCamera();
  }
}

// The on-device answer cache's keys are src/log/scanCacheKeys.ts.

// Toggles the small, muted "Cached" pill in the hero tile — see
// populateResultForm, which resets this to hidden on every fresh populate
// (so it's never left showing stale from a previous result) before the two
// cache-hit branches below turn it back on.
function setCachedIndicator(fromCache) {
  el("scan-cache-badge").hidden = !fromCache;
}

// ---------------------------------------------------------------------------
// Loading stage — three callers (barcode lookup, describe-text analysis,
// photo analysis) share this element, but want different combinations of
// "keep the just-taken photo visible instead of a bare spinner" and "is this
// actually a multi-second AI call worth masking with staged messages + a
// result-shape skeleton, or a fast deterministic lookup that shouldn't
// borrow 'AI is thinking' language it doesn't back up". Only the two real
// Gemini calls (photo scan, describe) ever pass staged: true; the barcode
// lookup (a plain external API call, no AI, no quota) always gets its own
// static fallbackTextKey instead.
// ---------------------------------------------------------------------------
// Each stage names both its caption key and the skeleton region that
// should be "in focus" while it's showing (style.css's
// #scan-loading-stage[data-analyzing-stage="..."] selectors) — an explicit
// named state stamped onto the loading stage's own container, rather than a
// second free-floating index, so the skeleton choreography can never drift
// out of sync with which caption is actually showing.
const ANALYZING_STAGES = [
  { stage: "identify", textKey: "scan.loadingStageIdentify" },
  { stage: "portion", textKey: "scan.loadingStagePortion" },
  { stage: "macros", textKey: "scan.loadingStageMacros" },
];
const LOADING_STAGE_INTERVAL_MS = 1400;
let loadingStageTimer = null;

function applyAnalyzingStage(i) {
  const { stage, textKey } = ANALYZING_STAGES[i];
  el("scan-loading-stage").dataset.analyzingStage = stage;
  el("scan-loading-text").textContent = t(textKey);
}

function startLoadingStageCycle() {
  let i = 0;
  applyAnalyzingStage(i);
  loadingStageTimer = setInterval(() => {
    i = (i + 1) % ANALYZING_STAGES.length;
    applyAnalyzingStage(i);
  }, LOADING_STAGE_INTERVAL_MS);
}

function stopLoadingStageCycle() {
  clearInterval(loadingStageTimer);
  loadingStageTimer = null;
  delete el("scan-loading-stage").dataset.analyzingStage;
}

function showScanLoadingStage({ photoUrl, staged, fallbackTextKey } = {}) {
  el("scan-upload-stage").hidden = true;
  el("scan-loading-stage").hidden = false;
  el("scan-error").hidden = true;

  const photoWrap = el("scan-loading-photo-wrap");
  if (photoUrl) {
    el("scan-loading-photo").src = photoUrl;
    photoWrap.hidden = false;
    el("scan-loading-spinner").hidden = true;
  } else {
    photoWrap.hidden = true;
    el("scan-loading-spinner").hidden = false;
  }

  el("scan-loading-stage").querySelector(".scan-loading-skeleton").hidden = !staged;
  if (staged) {
    startLoadingStageCycle();
  } else {
    stopLoadingStageCycle();
    el("scan-loading-text").textContent = t(fallbackTextKey);
  }
}

function hideScanLoadingStage() {
  stopLoadingStageCycle();
  el("scan-loading-stage").hidden = true;
}

async function handleBarcodeDetected(code) {
  stopBarcodeCamera();
  showScanLoadingStage({ fallbackTextKey: "scan.barcodeLooking" });

  try {
    const result = await api.scanBarcode(code);
    populateResultForm(result, { isBarcode: true });
    hideScanLoadingStage();
    el("scan-result-stage").hidden = false;
  } catch (err) {
    hideScanLoadingStage();
    el("scan-upload-stage").hidden = false;
    showScanError(barcodeErrorMessage(err));
    // A beat before scanning resumes — restarting instantly gave no time to
    // actually read the error or reposition before the camera was already
    // hunting for the next code.
    if (scanMode === "barcode") {
      barcodeRetryTimeout = setTimeout(() => {
        if (scanMode === "barcode") startBarcodeCamera(handleBarcodeDetected);
      }, 1200);
    }
  }
}

// ---------------------------------------------------------------------------
// Attach-a-barcode-product add-on — lets a scanned product's exact,
// pre-verified nutrition data ride alongside a photo/description of the rest
// of the meal (e.g. a homemade sandwich + this specific loaf of bread),
// instead of forcing a choice between "AI-estimate everything" and "log this
// one packaged product". Reuses the same api.scanBarcode() lookup and camera
// loop as the standalone Barcode tab, just with its own video element and a
// weight-confirmation step in between (the backend sums the confirmed,
// weight-scaled macros in deterministically — see routers/scan.py's
// _merge_attached_items/_sum_attached_items — rather than re-estimating a
// component that's already known exactly).
// ---------------------------------------------------------------------------
function renderAttachedItems() {
  const container = el("scan-attached-items");
  container.innerHTML = scanAttachedItems
    .map(
      (item, idx) => `
      <span class="attached-item-chip">
        ${escapeHtml(item.food_name)}
        <span class="attached-item-chip-macros">${item.weight_g}g · ${item.calories} kcal</span>
        <button type="button" class="attached-item-remove" data-idx="${idx}" aria-label="${t("ingredients.removeAriaLabel")}">&times;</button>
      </span>`
    )
    .join("");
  el("scan-attach-btn").disabled = scanAttachedItems.length >= MAX_ATTACHED_ITEMS;
  updateAnalyzeButtonState();
}

function openAttachCamera() {
  if (scanAttachedItems.length >= MAX_ATTACHED_ITEMS) {
    showToast(t("scan.attachMaxReached"), "error");
    return;
  }
  el("scan-upload-stage").hidden = true;
  el("scan-attach-camera-error").hidden = true;
  el("scan-attach-camera-stage").hidden = false;
  startBarcodeCamera(handleAttachBarcodeDetected, "attach-barcode-video", "scan-attach-camera-error");
}

function closeAttachCamera() {
  stopBarcodeCamera();
  el("scan-attach-camera-stage").hidden = true;
  el("scan-upload-stage").hidden = false;
}

function updateAttachConfirmPreview() {
  const weight = Number(el("scan-attach-confirm-weight").value) || 0;
  const scaled = scaleMacrosByWeight(pendingAttachResult, weight);
  el("scan-attach-confirm-macros").textContent =
    `${Math.round(scaled.calories)} ${t("field.calories")} · ${scaled.protein}g ${t("dashboard.macroAbbrProtein")} · ` +
    `${scaled.carbs}g ${t("dashboard.macroAbbrCarbs")} · ${scaled.fats}g ${t("dashboard.macroAbbrFats")}`;
}

async function handleAttachBarcodeDetected(code) {
  stopBarcodeCamera();
  try {
    const result = await api.scanBarcode(code);
    pendingAttachResult = result;
    el("scan-attach-camera-stage").hidden = true;
    el("scan-attach-confirm-stage").hidden = false;
    el("scan-attach-confirm-name").textContent = result.food_name;
    populateProductHeader("scan-attach-confirm", result);
    el("scan-attach-confirm-weight").value = 100;
    updateAttachConfirmPreview();
  } catch (err) {
    showElError("scan-attach-camera-error", attachErrorMessage(err));
    // Same beat-before-resuming pattern as the standalone Barcode tab
    // (handleBarcodeDetected above) — only restart if the overlay is still
    // actually showing (the user might have hit Cancel in the meantime).
    attachRetryTimeout = setTimeout(() => {
      if (!el("scan-attach-camera-stage").hidden) {
        startBarcodeCamera(handleAttachBarcodeDetected, "attach-barcode-video", "scan-attach-camera-error");
      }
    }, 1200);
  }
}

function cancelAttachConfirm() {
  pendingAttachResult = null;
  el("scan-attach-confirm-stage").hidden = true;
  el("scan-upload-stage").hidden = false;
}

function confirmAttachedItem() {
  const weight = Number(el("scan-attach-confirm-weight").value) || 0;
  if (weight <= 0) {
    showToast(t("toast.needsWeight"), "error");
    return;
  }
  const scaled = scaleMacrosByWeight(pendingAttachResult, weight);
  scanAttachedItems.push({
    food_name: pendingAttachResult.food_name,
    weight_g: weight,
    calories: scaled.calories,
    protein: scaled.protein,
    carbs: scaled.carbs,
    fats: scaled.fats,
    fiber: scaled.fiber,
  });
  pendingAttachResult = null;
  el("scan-attach-confirm-stage").hidden = true;
  el("scan-upload-stage").hidden = false;
  renderAttachedItems();
}

// The ingredients editor is the single source of truth for weight/macros in
// the result-review form — see src/log/IngredientsView.tsx. Mounted once; reseeded
// via setIngredients() every time a new scan/describe/barcode result comes
// back (populateResultForm below).
// A common, general guideline — not the user's own daily_fiber target, which
// this module has no access to (scan.js never imports app.js's state; see
// style.css's own comment on .scan-hero-ring-fill for the same reasoning
// applied to the calorie ring). Framing, not a claim of personalization.
const GENERIC_DAILY_FIBER_TARGET_G = 30;

// Drives every number/bar in the Bento hero tile, macro tiles, micro chips,
// and nutrition-facts panel — the one place all of that reads from the
// ingredients editor's own live totals. Passed as onTotalsChange below, so
// it fires on first populate AND on every later add/remove/edit, exactly
// like the old chip-strip rendering it replaces.
function renderBentoTotals(agg) {
  el("scan-hero-calories").textContent = agg.calories;
  el("scan-hero-weight").textContent = t("scan.heroWeightTotal", { weight: agg.weight_g });

  // Each bar reads that macro's own share of this meal's *calories*
  // (4 kcal/g protein and carbs, 9 kcal/g fat), relative to whichever of the
  // three contributes the most — a real, computable relationship the old
  // flat chip strip never surfaced. Fiber isn't part of that calorie math,
  // so its tile is framed against a general daily guideline instead.
  const proteinKcal = agg.protein * 4;
  const carbsKcal = agg.carbs * 4;
  const fatsKcal = agg.fats * 9;
  const maxKcal = Math.max(proteinKcal, carbsKcal, fatsKcal, 1);
  el("scan-bento-protein").textContent = `${agg.protein}g`;
  el("scan-bento-protein-bar").style.width = `${Math.round((proteinKcal / maxKcal) * 100)}%`;
  el("scan-bento-carbs").textContent = `${agg.carbs}g`;
  el("scan-bento-carbs-bar").style.width = `${Math.round((carbsKcal / maxKcal) * 100)}%`;
  el("scan-bento-fats").textContent = `${agg.fats}g`;
  el("scan-bento-fats-bar").style.width = `${Math.round((fatsKcal / maxKcal) * 100)}%`;
  el("scan-bento-fiber").textContent = `${agg.fiber}g`;
  el("scan-bento-fiber-sub").textContent = t("scan.fiberGuideline", {
    pct: Math.round((agg.fiber / GENERIC_DAILY_FIBER_TARGET_G) * 100),
    target: GENERIC_DAILY_FIBER_TARGET_G,
  });

  el("scan-micro-sugar").textContent = `${agg.sugar}g`;
  el("scan-micro-sodium").textContent = `${agg.sodium}mg`;

  // Nutrition-facts panel — same aggregate, fuller layout, plus a
  // provenance line read straight off macro_source (backend/models.py's
  // IngredientItem field, already used above for the confidence badge).
  el("scan-nutri-calories").textContent = agg.calories;
  el("scan-nutri-serving").textContent = t("nutrients.servingSize", { weight: agg.weight_g });
  el("scan-nutri-protein").textContent = `${agg.protein}g`;
  el("scan-nutri-carbs").textContent = `${agg.carbs}g`;
  el("scan-nutri-sugar").textContent = `${agg.sugar}g`;
  el("scan-nutri-fats").textContent = `${agg.fats}g`;
  el("scan-nutri-fiber").textContent = `${agg.fiber}g`;
  el("scan-nutri-sodium").textContent = `${agg.sodium}mg`;

  const liveIngredients = scanIngredientsEditor.getIngredients();
  const verified = verifiedCount(liveIngredients);
  el("scan-nutri-provenance-row").hidden = verified === 0;
  if (verified > 0) {
    const provenanceKey = liveIngredients.length === 1 ? "scan.provenanceSingle" : "scan.provenancePlural";
    el("scan-nutri-provenance").textContent = t(provenanceKey, { count: verified, total: liveIngredients.length });
  }
}

const scanIngredientsEditor = createIngredientsEditor({
  listEl: el("scan-ingredients-list"),
  addBtnEl: el("scan-ingredients-add-btn"),
  showTrust: true,
  onTotalsChange: renderBentoTotals,
});

// Static content, no per-open rendering needed (see #trust-info-sheet-overlay's
// own comment in index.html for why this is a separate sheet from the
// Progress tab's data-driven #card-info-sheet-overlay) — just open it.
el("scan-trust-info-btn").addEventListener("click", () => openSheet("trust-info-sheet-overlay"));

// Which tier a result gets is src/log/scanConfidence.ts.

// Single choke point for writing a confidence tier to both the badge (icon +
// label + color) and the hero ring's dashed halo, so the two can never drift
// out of sync with each other. `labelText` is passed in already-translated
// (rather than resolved from CONFIDENCE_LABEL_KEYS here) so this can also
// serve markResultManuallyCorrected's one-off "Manually Verified" label on
// the shared db-verified tier/color.
function setConfidenceBadge(tier, labelText, { updated = false } = {}) {
  const badge = el("scan-confidence-badge");
  el("scan-confidence-icon").innerHTML = CONFIDENCE_ICONS[tier];
  el("scan-confidence-label").textContent = labelText;
  badge.className = `confidence-badge confidence-${tier}${updated ? " badge-updated" : ""}`;
  el("scan-hero-halo").setAttribute("class", `scan-hero-halo confidence-${tier}`);
}

// Fills the product-photo/brand header shared by the main result form and
// the attach-a-product confirm card (see #scan-product-header/
// #scan-attach-confirm-header in index.html) — both are the exact same
// three-element shape (wrapper, image, brand text), just under different
// ids, so one function drives either given its id prefix.
function populateProductHeader(idPrefix, result) {
  const wrap = el(`${idPrefix}-header`);
  const img = el(`${idPrefix}-image`);
  const brand = el(`${idPrefix}-brand`);
  if (result.image_url) {
    img.src = result.image_url;
    img.alt = result.food_name || "";
    img.hidden = false;
  } else {
    img.hidden = true;
    img.src = "";
  }
  brand.textContent = result.brand || "";
  brand.hidden = !result.brand;
  wrap.hidden = !(result.image_url || result.brand);
}

// Whether the user has touched anything in the result-review form since the
// AI/barcode result was first populated — see markResultManuallyCorrected
// below. Reset every time populateResultForm seeds a fresh result.
let resultManuallyCorrected = false;

// Once a user has actually edited the name, weight, or any macro, the value
// on screen is no longer "the AI's guess" — it's an exact, user-provided
// number, exactly as trustworthy as a manual entry. Upgrading the badge to
// High (or leaving a barcode result's own "Verified" badge alone — editing a
// barcode result doesn't make it MORE verified than it already was) reflects
// that instead of leaving a stale AI confidence label on a value the AI no
// longer actually produced. Idempotent past the first edit so repeated
// keystrokes don't keep rewriting the same DOM text.
function markResultManuallyCorrected() {
  if (resultManuallyCorrected) return;
  const noteWrap = el("scan-confidence-note-wrap");
  if (noteWrap.classList.contains("ai-note-verified")) return; // barcode result — already as trustworthy as this gets
  resultManuallyCorrected = true;
  // Shares the db-verified tier's color/icon — a user-typed exact value is
  // exactly as trustworthy as a database-grounded one, just from a
  // different source, so only the label text calls that out.
  setConfidenceBadge("db-verified", t("scan.confidenceUserVerified"), { updated: true });
  el("scan-confidence-note").textContent = t("scan.manuallyCorrectedNote");
  el("scan-confidence-note").hidden = false;
  noteWrap.hidden = false;
}

// isBarcode distinguishes a real Open Food Facts label match from an AI
// estimate — the two need different treatment for the confidence badge
// below, since a barcode match isn't a probabilistic guess the way Gemini's
// confidence_note is (see src/log/scanConfidence.ts).
function populateResultForm(result, { isBarcode = false } = {}) {
  resultManuallyCorrected = false;
  // Reset here, unconditionally — every populate defaults to "not cached";
  // only the two cache-hit branches in the analyze handler turn it back on,
  // right after calling this.
  setCachedIndicator(false);
  el("scan-result-name").value = result.food_name;
  scanIngredientsEditor.setIngredients(
    result.ingredients?.length ? result.ingredients : [asImplicitIngredient(result)]
  );
  populateProductHeader("scan-product", result);

  const note = result.confidence_note || "";
  // The tier drives both the badge (now living in the hero tile) and the
  // hero ring's dashed halo via setConfidenceBadge — one computed value,
  // two places it shows up, instead of the halo silently drifting out of
  // sync with the badge it's supposed to echo.
  if (isBarcode) {
    setConfidenceBadge("verified", t("scan.verifiedBadge"));
    el("scan-confidence-note").textContent = note;
    el("scan-confidence-note").hidden = !note;
  } else {
    const tier = classifyConfidence(note, result.ingredients);
    setConfidenceBadge(tier, t(CONFIDENCE_LABEL_KEYS[tier]));
    // A note the model itself wrote always wins (it's more specific than
    // the generic AI-estimate caveat below) — only fall back to explaining
    // *why* the badge isn't Database Verified when macro_source is what
    // pulled it down and the model left no note of its own to explain it.
    const displayNote = note || (tier !== "db-verified" ? t("scan.aiEstimateNote") : "");
    el("scan-confidence-note").textContent = displayNote;
    el("scan-confidence-note").hidden = !displayNote;
  }
  el("scan-confidence-note-wrap").classList.toggle("ai-note-verified", isBarcode);
  el("scan-confidence-note-wrap").hidden = false;
}

function resetScanSheet(mode = "photo") {
  selectedFile = null;
  scanTargetDate = null; // see its own comment — every entry point into this sheet starts here, only openScanSheetFresh's explicit `targetDate` sets it forward again
  scanEditContext = null; // same reasoning — only openScanSheetFresh's explicit `editContext` sets it forward again
  setCachedIndicator(false);
  el("scan-file-input").value = "";
  el("scan-preview").hidden = true;
  // Clears both preview <img>s AND revokes the Blob behind them (perf audit
  // Sprint 1, MEM-1) — this used to be a bare `src = ""`, which released the
  // decoded bitmap but left the Blob itself registered for the life of the
  // tab. Every entry point into this sheet runs through here, so this is the
  // one place a completed or abandoned scan actually gives its photo back.
  releasePreviewObjectUrl();
  el("dropzone").hidden = false;
  el("dropzone-label").textContent = dropzoneHint();
  // No live in-page camera capture worth advertising on a laptop — same
  // reasoning as the dropzone hint above differing by pointer type.
  el("open-photo-camera-btn").hidden = IS_POINTER_FINE;
  el("scan-context").value = "";
  el("scan-error").hidden = true;
  el("scan-save-favorite").checked = false;
  // Hidden entirely while editing (see setScanEditUi below) — this row and
  // this reset both run before setScanEditUi has a chance to run, so it's
  // unconditionally shown here first, then hidden again right after if this
  // sheet is opening into an edit context.
  el("scan-save-favorite-row").hidden = false;
  el("scan-favorite-type").hidden = true;
  resetPillTabs("scan-favorite-type");
  el("scan-workout-tag-row").hidden = false;
  resetPillTabs("scan-workout-tag", "regular");
  el("scan-describe-text").value = "";
  updateDescribeCharCount();
  stopVoiceInput();
  scanAttachedItems = [];
  pendingAttachResult = null;
  renderAttachedItems();
  el("scan-analyze-btn").disabled = true;
  stopLoadingStageCycle();
  el("scan-loading-text").textContent = t("scan.loadingText");
  el("scan-loading-photo-wrap").hidden = true;
  // Already cleared by releasePreviewObjectUrl() above; kept as the explicit
  // reset of this stage's own widgets alongside the wrap/spinner either side
  // of it. removeAttribute rather than `src = ""` for the reason given on
  // that helper — an empty string resolves to the page URL, not to nothing.
  el("scan-loading-photo").removeAttribute("src");
  el("scan-loading-spinner").hidden = false;
  el("scan-loading-stage").querySelector(".scan-loading-skeleton").hidden = true;
  el("scan-upload-stage").hidden = false;
  el("scan-attach-camera-stage").hidden = true;
  el("scan-attach-confirm-stage").hidden = true;
  el("scan-loading-stage").hidden = true;
  el("scan-result-stage").hidden = true;
  stopBarcodeCamera();
  setScanMode(mode);
}

onLanguageChange(() => {
  // Only refresh the hint while the upload stage is actually showing its own
  // placeholder text — resetScanSheet() already recomputes it fresh every
  // time the sheet is (re)opened.
  if (!el("dropzone").hidden) el("dropzone-label").textContent = dropzoneHint();
  updateAnalyzeButtonLabel();
  updateConfirmButtonLabel();
  // The static Bento labels (Protein/Carbs/.../Nutrition Facts/of which
  // Sugars) are plain data-i18n markup, already covered by
  // applyStaticTranslations()'s own onLanguageChange walk — only the
  // JS-built strings with numbers baked in (hero weight, serving size, the
  // provenance line) need an explicit re-render here.
  renderBentoTotals(scanIngredientsEditor.getAggregate());
});

// Shrinking the photo before upload is src/log/scanImage.ts.

// Drops the preview photo and frees the Blob behind it (perf audit Sprint 1,
// MEM-1). Both <img> elements that can be pointing at the URL are cleared
// first, since revoking one that is still assigned as a src leaves a broken
// image rather than the empty box the reset path intends:
//   - #scan-preview        — set by selectFile() below
//   - #scan-loading-photo  — set by showScanLoadingStage(), which is handed
//                            this same URL while the analyze call is in
//                            flight and never cleared it on the way out
//                            (hideScanLoadingStage only toggles `hidden`).
//
// removeAttribute("src"), not `src = ""`: assigning an empty string resolves
// against the document's base URL, so the element ends up pointing at the
// page itself — a spurious request, and a truthy `.src` read afterwards,
// which is exactly what the analyze handler tests before deciding whether it
// has a photo to show.
//
// Idempotent: safe to call with nothing selected, and safe to call twice.
function releasePreviewObjectUrl() {
  el("scan-preview").removeAttribute("src");
  el("scan-loading-photo").removeAttribute("src");
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
}

async function selectFile(file) {
  if (!file?.type.startsWith("image/")) return;
  const processedFile = await compressImage(file);
  selectedFile = processedFile;
  // Release whatever the previous pick left behind before minting a new one —
  // re-picking a photo without closing the sheet (a "wrong photo, try again"
  // retry, the most common way to select twice) would otherwise leak one Blob
  // per attempt.
  releasePreviewObjectUrl();
  const url = URL.createObjectURL(processedFile);
  previewObjectUrl = url;
  el("scan-preview").src = url;
  el("scan-preview").hidden = false;
  el("photo-source-row").hidden = true;
  updateAnalyzeButtonState();
  el("scan-error").hidden = true;
}

// The Journal's scan photos are src/log/scanThumbs.ts.

// Jumps straight to the result-review stage with an already-known result —
// used by discover.js when a Discover product card is tapped, so a product
// found via search reuses the exact same review/confirm form a barcode scan
// does (both are already-verified nutrition data, `isBarcode: true` styling
// applies equally well to either) instead of building a second, separate
// "confirm this product" UI.
export function openProductResult(result) {
  resetScanSheet();
  // resetScanSheet() just put the day back to today; the picker and confirm
  // label must say so too, or they keep showing the last open's day.
  syncDayPicker();
  openSheet("scan-sheet");
  populateResultForm(result, { isBarcode: true });
  el("scan-upload-stage").hidden = true;
  el("scan-result-stage").hidden = false;
}

export function initScan({ logNewFood, announceLogged, onThumbnailsUpdated, onReturnToEdit }) {
  const dropzone = el("dropzone");

  scanDayPicker = createLogDayPicker(el("scan-day-picker"), {
    onChange: (date) => {
      scanTargetDate = date;
      updateConfirmButtonLabel();
      markSheetOpenForRecovery(); // persists the new day for draft recovery
    },
  });
  updateConfirmButtonLabel(); // the button has no data-i18n — see index.html

  el("scan-save-favorite").addEventListener("change", () => {
    el("scan-favorite-type").hidden = !el("scan-save-favorite").checked;
  });
  wirePillTabs("scan-favorite-type");
  wirePillTabs("scan-workout-tag");

  el("scan-mode-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".scan-mode-tab");
    if (!btn || btn.dataset.mode === scanMode) return;
    setScanMode(btn.dataset.mode);
  });

  // The standalone Barcode tab's own quick-exit — same idea as the photo
  // camera's close button, just for this camera view. Switching tabs already
  // stops this camera too (setScanMode), but that means hunting for the
  // right tab; this is a direct way out without leaving the barcode flow
  // conceptually (lands back on Photo, this sheet's default mode).
  el("scan-barcode-close-btn").addEventListener("click", () => setScanMode("photo"));

  el("scan-describe-text").addEventListener("input", () => {
    updateDescribeCharCount();
    updateAnalyzeButtonState();
    saveDraft();
  });
  el("scan-context").addEventListener("input", saveDraft);
  // Feature-detected, not assumed universal (Firefox desktop lacks it) — same
  // hide-on-unsupported pattern this file already uses for BarcodeDetector.
  // Shared across both mount points (describe field + photo context field).
  if (isVoiceInputSupported()) {
    el("scan-mic-btn").hidden = false;
    el("scan-photo-mic-btn").hidden = false;
  }
  el("scan-mic-btn").addEventListener("click", () => toggleVoiceInput(VOICE_TARGETS.describe));
  el("scan-photo-mic-btn").addEventListener("click", () => toggleVoiceInput(VOICE_TARGETS.photo));

  // Attach-a-barcode-product add-on (photo + describe modes) — see the
  // attach* functions above.
  el("scan-attach-btn").addEventListener("click", openAttachCamera);
  el("scan-attach-camera-cancel-btn").addEventListener("click", closeAttachCamera);
  el("scan-attach-confirm-cancel-btn").addEventListener("click", cancelAttachConfirm);
  el("scan-attach-confirm-add-btn").addEventListener("click", confirmAttachedItem);
  el("scan-attach-confirm-weight").addEventListener("input", updateAttachConfirmPreview);
  el("scan-attached-items").addEventListener("click", (e) => {
    const btn = e.target.closest(".attached-item-remove");
    if (!btn) return;
    scanAttachedItems.splice(Number(btn.dataset.idx), 1);
    renderAttachedItems();
  });

  // Neither camera nor voice recognition must ever keep running in the
  // background — stop all three the instant the sheet is dismissed, from
  // any of the ways that can happen. A deliberate dismissal like this is
  // also exactly when the saved draft should go away — the whole point of
  // draft recovery is surviving an accidental app-switch/reload, not
  // outliving an explicit Cancel.
  const stopAllCameras = () => {
    stopBarcodeCamera();
    stopPhotoCamera();
    stopVoiceInput();
    clearDraft();
  };
  el("scan-sheet").querySelectorAll("[data-close='scan-sheet']").forEach((btn) => {
    btn.addEventListener("click", stopAllCameras);
  });
  el("scan-sheet").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) stopAllCameras(); // backdrop click
  });

  // Universal safety net for the sheet actually closing, regardless of HOW —
  // on top of the explicit Cancel/backdrop calls above, this also covers
  // ui.js's generic swipe-to-dismiss (initSheetDragToDismiss has no
  // scan-specific hook of its own, it just flips `hidden` on whichever sheet
  // was dragged) and a real submit. Without this, dismissing the sheet by
  // swiping it away left its camera/mic running in the background and its
  // recovery draft still marked "open" — the next reload would then
  // incorrectly reopen a sheet the user had already deliberately closed.
  new MutationObserver(() => {
    if (!el("scan-sheet").hidden) return;
    stopAllCameras();
    // Perf audit Sprint 1 (MEM-1) — hand the preview photo's Blob back at the
    // moment the sheet closes, rather than waiting for the next open to reset
    // it. resetScanSheet() already releases it, but it runs on OPEN
    // (openScanSheetFresh), so without this a scan that was abandoned by
    // closing the sheet held its ~284KB photo for as long as the user never
    // opened the scanner again — bounded at one, but pointlessly.
    //
    // Safe against the draft-recovery path deliberately, not incidentally:
    // saveDraft() persists only `mode`/`describeText`/`contextText`, never the
    // photo, so nothing downstream ever expects this preview to survive a
    // close. A reopened sheet always starts at the dropzone.
    releasePreviewObjectUrl();
  }).observe(el("scan-sheet"), { attributes: true, attributeFilter: ["hidden"] });

  // ---------------------------------------------------------------------------
  // Camera recovery on regaining focus — the other half of the "WhatsApp"
  // fix (see the DRAFT_KEY comment above for the full-reload half). A brief
  // app-switch usually does NOT get the whole page discarded, but mobile
  // browsers commonly stop live camera tracks outright while backgrounded
  // regardless (a privacy/battery behavior at the OS/browser level, nothing
  // this app's code triggers or can prevent): the stream object survives,
  // every track's readyState flips to "ended", and the <video> is left
  // showing a frozen/black last frame with no error and no built-in recovery.
  // Silently restarting whichever camera view is actually on screen when the
  // page becomes visible again is what keeps the sheet "fully intact and
  // visible" instead of stuck showing a dead feed the user has no way to fix
  // short of closing and reopening the whole sheet.
  // ---------------------------------------------------------------------------
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || el("scan-sheet").hidden) return;

    if (!el("photo-camera-viewport").hidden && photoStream?.getTracks().some((tr) => tr.readyState === "ended")) {
      startPhotoCamera();
    }
    if (barcodeStreamEnded()) {
      const attaching = barcodeVideoElId === "attach-barcode-video";
      startBarcodeCamera(
        attaching ? handleAttachBarcodeDetected : handleBarcodeDetected,
        barcodeVideoElId,
        attaching ? "scan-attach-camera-error" : "scan-error"
      );
    }
  });

  el("open-photo-camera-btn").addEventListener("click", startPhotoCamera);
  el("photo-camera-close-btn").addEventListener("click", stopPhotoCamera);
  el("photo-capture-btn").addEventListener("click", capturePhoto);

  el("scan-file-input").addEventListener("change", (e) => {
    selectFile(e.target.files[0]);
  });

  // Desktop/laptop drag-and-drop — the scan feature works just as well from a
  // laptop (dragging in a saved photo) as it does from a phone camera.
  ["dragenter", "dragover"].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add("dropzone-active");
    });
  });
  ["dragleave", "dragend"].forEach((evt) => {
    dropzone.addEventListener(evt, () => dropzone.classList.remove("dropzone-active"));
  });
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dropzone-active");
    selectFile(e.dataTransfer?.files?.[0]);
  });

  el("scan-analyze-btn").addEventListener("click", async () => {
    // Before anything else — no AI call (Gemini/Groq vision or text
    // estimation) fires if the day is locked. See blockedByDayLock's own
    // comment for why this is checked again here, not just at sheet-open.
    if (blockedByDayLock()) return;
    if (scanMode === "describe") {
      const description = el("scan-describe-text").value.trim();
      // Blank text is fine as long as at least one barcode item is attached
      // (the backend then skips Gemini entirely — a deterministic sum, see
      // routers/scan.py::_sum_attached_items); with neither, there's nothing
      // to analyze.
      if (!description && scanAttachedItems.length === 0) return;
      stopVoiceInput();

      // Cache lookup — best-effort; any hashing failure just skips straight
      // to the normal AI call below, same as a genuine cache miss.
      let cacheKey = null;
      try {
        cacheKey = await describeCacheKey(description, scanAttachedItems, getLanguage());
      } catch {
        /* no cache lookup this time — falls through to a normal call */
      }
      const cachedResult = cacheKey ? await getCachedAiResponse(cacheKey) : null;
      if (cachedResult) {
        populateResultForm(cachedResult);
        setCachedIndicator(true);
        el("scan-upload-stage").hidden = true;
        el("scan-result-stage").hidden = false;
        return;
      }

      showScanLoadingStage({ staged: true });
      try {
        const result = await api.scanDescription(description, scanAttachedItems);
        populateResultForm(result);
        hideScanLoadingStage();
        el("scan-result-stage").hidden = false;
        if (cacheKey) putCachedAiResponse(cacheKey, result); // fire-and-forget — the review is already showing
      } catch (err) {
        hideScanLoadingStage();
        el("scan-upload-stage").hidden = false;
        showScanError(scanErrorMessage(err, { describeMode: true }));
      }
      return;
    }

    if (!selectedFile) return;

    let cacheKey = null;
    try {
      cacheKey = await photoCacheKey(selectedFile, el("scan-context").value.trim(), scanAttachedItems, getLanguage());
    } catch {
      /* no cache lookup this time — falls through to a normal call */
    }
    const cachedPhotoResult = cacheKey ? await getCachedAiResponse(cacheKey) : null;
    if (cachedPhotoResult) {
      populateResultForm(cachedPhotoResult);
      setCachedIndicator(true);
      el("scan-upload-stage").hidden = true;
      el("scan-result-stage").hidden = false;
      return;
    }

    showScanLoadingStage({ photoUrl: el("scan-preview").src, staged: true });

    try {
      const result = await api.scanFood(selectedFile, el("scan-context").value.trim(), scanAttachedItems);
      populateResultForm(result);
      hideScanLoadingStage();
      el("scan-result-stage").hidden = false;
      if (cacheKey) putCachedAiResponse(cacheKey, result); // fire-and-forget
    } catch (err) {
      hideScanLoadingStage();
      el("scan-upload-stage").hidden = false;
      showScanError(scanErrorMessage(err));
    }
  });

  // Any real edit to the food name or the ingredients editor (typing a new
  // weight/macro value, adding/removing/duplicating a row) means the values
  // on screen are no longer "the AI's guess" — see markResultManuallyCorrected.
  // One delegated pair of listeners covers the static name field and every
  // dynamically added/removed ingredient row alike.
  el("scan-result-form").addEventListener("input", (e) => {
    if (e.target.closest("#scan-result-name, #scan-ingredients-list")) markResultManuallyCorrected();
  });
  el("scan-result-form").addEventListener("click", (e) => {
    if (e.target.closest("#scan-ingredients-list, #scan-ingredients-add-btn")) markResultManuallyCorrected();
  });

  el("scan-result-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    // Belt-and-suspenders against the same rapid-toggle race as everywhere
    // else in this file — submitNewLog (app.js) guards too, but this form
    // also shows its own "Logged!" toast below before ever calling it.
    if (blockedByDayLock()) return;
    const ingredients = scanIngredientsEditor.getIngredients();
    const resultName = el("scan-result-name").value.trim();
    // A solo-ingredient result (most photos/descriptions are one food) never
    // shows its own per-ingredient name field, only this form's top-level
    // name field — see src/log/IngredientsView.tsx's isFlat — so that field is
    // authoritative for the sole ingredient's name too.
    if (ingredients.length === 1) ingredients[0] = { ...ingredients[0], food_name: resultName };
    const payload = {
      food_name: resultName,
      ...scanIngredientsEditor.getAggregate(),
      ingredients,
      source: "ai",
    };
    // See scanTargetDate's own comment — set only when this sheet was opened
    // from a food-entry modal's Smart Tools row while backdating a past day.
    // submitNewLog (app.js) already falls back to today whenever log_date is
    // omitted, same as the manual-entry form's own backdate handling.
    if (scanTargetDate) payload.log_date = scanTargetDate;
    // Same weight_g > 0 guard as manual entry (app.js) — a user can zero out
    // the only ingredient's weight before confirming a scan result. A toast,
    // not showScanError(): #scan-error lives inside #scan-upload-stage, which
    // is hidden while this result-review stage is showing, so it would never
    // actually be visible here.
    if (payload.weight_g <= 0) {
      showToast(t("toast.needsWeight"), "error");
      return;
    }

    const scannedFile = selectedFile; // resetScanSheet() below clears selectedFile itself

    // Appending to (or re-scanning part of) an entry the user was already
    // editing — see scanEditContext's own module comment. This never
    // creates a new log/saved meal itself: it merges this scan's
    // ingredients into whatever the entry already had and hands the
    // combined list back to the centralized edit modal (onReturnToEdit,
    // app.js) for one last review before the user actually saves — the
    // *same* PATCH/PUT save path an ordinary manual edit already uses,
    // completely unchanged, so this Smart Tools detour only ever changes
    // what's pre-filled in the form, never how saving itself works or what
    // the backend does with it.
    if (scanEditContext) {
      const editContext = scanEditContext;
      const mergedIngredients = [...(editContext.existingIngredients || []), ...ingredients];
      closeSheet("scan-sheet");
      clearDraft();
      resetScanSheet();
      onReturnToEdit(editContext, mergedIngredients, scannedFile);
      return;
    }

    // The values on screen are already fully known (the user can edit them
    // before confirming), exactly like manual entry — so this can be logged
    // optimistically too instead of waiting on a network round trip before
    // the sheet closes and the dashboard updates.
    payload.workout_tag = getActivePillType("scan-workout-tag", "regular");
    const favoriteName = el("scan-save-favorite").checked ? payload.food_name : undefined;
    const favoriteType = getActivePillType("scan-favorite-type");
    announceLogged(payload);
    closeSheet("scan-sheet");
    clearDraft();
    resetScanSheet();
    // The favourite (when the checkbox is ticked) is created inside
    // logNewFood; this deferred is how its id gets back out here, where the
    // photo bytes are, without logNewFood needing to know about photos.
    let resolveFavorite;
    const favoritePromise = new Promise((resolve) => {
      resolveFavorite = resolve;
    });
    const logPromise = logNewFood(payload, {
      favoriteName,
      favoriteType,
      onFavoriteSaved: resolveFavorite,
    });
    // Unticked checkbox: nothing will ever resolve that promise, so settle it
    // now rather than leaving the Promise.all below waiting forever.
    if (!favoriteName) resolveFavorite(null);
    saveScanThumbnail(scannedFile, payload, Promise.resolve(logPromise), onThumbnailsUpdated, favoritePromise);
  });
}

// The day picker under the sheet title (src/log/LogDayPicker.tsx) — created once
// in initScan, re-synced on every open from scanTargetDate/scanEditContext.
let scanDayPicker = null;

const formatShortDate = (dateStr) =>
  new Date(`${dateStr}T00:00:00`).toLocaleDateString(getLocale(), { month: "short", day: "numeric" });

// The confirm button names the day whenever it is not today: on a long review
// form the picker has usually scrolled out of view by the time the user
// reaches this button, and it is the last moment a wrong day can be caught.
function updateConfirmButtonLabel() {
  el("scan-confirm-btn").textContent = scanEditContext
    ? t("scan.confirmAppend")
    : scanTargetDate
      ? t("scan.confirmLogTo", { date: formatShortDate(scanTargetDate) })
      : t("scan.confirmLog");
}

// Hidden while appending to an existing entry: the merged result goes back to
// that entry's own edit form and keeps the entry's day (see onReturnToEdit).
// `dayEndedDate` is app.js's state.dayState.date — the backend's tz-aware
// "today", whether or not the day is actually ended.
function syncDayPicker() {
  scanDayPicker?.setVisible(!scanEditContext);
  scanDayPicker?.setDate(scanTargetDate, { todayDate: dayEndedDate, locked: dayEnded });
  updateConfirmButtonLabel();
}

function draftTargetDate() {
  try {
    const date = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "{}").targetDate;
    // A draft can outlive the window (a tab left open across days); a date
    // the backend would 422 is worth less than the default of today.
    return isWithinLogWindow(date, dayEndedDate) ? date : null;
  } catch {
    return null;
  }
}

// `mode`/`targetDate` are both optional — omitted (the FAB's own "Scan with
// AI" entry point) means "photo mode, draft recovery applies, logs to
// today," exactly as before. A food-entry modal's Smart Tools row (see
// app.js) passes both explicitly: a specific tool the user just tapped, and
// (while backdating a past day) the date that tool's result should log to.
// `editContext` (see its own module-level comment above) is the third way
// this sheet can be opened, alongside a fresh mode/targetDate — a food-entry
// modal's Smart Tools row calls this with all three when the user is
// appending to (or re-scanning part of) an entry they're already editing.
// Returns false (and shows the day-locked toast itself) instead of opening
// anything when blocked — every caller must check this before also calling
// openSheet("scan-sheet") itself, since this function no longer owns
// showing that sheet (see each call site in app.js).
export function openScanSheetFresh(mode = null, targetDate = null, editContext = null) {
  // ORDER IS LOAD-BEARING. resetScanSheet() clears scanTargetDate and
  // scanEditContext (that is its job: every entry point starts from a clean
  // sheet), so both must be assigned AFTER it runs. They used to be assigned
  // first, so that blockedByDayLock() could read them — and the reset then
  // wiped them on every open. For seven weeks every Photo/Describe/Barcode
  // result started from a past day's "+ Add" logged to TODAY instead, and an
  // append to an existing entry created a duplicate entry instead of merging.
  // The lock check therefore runs last, on the values that will actually be
  // used; it is only reachable with the day locked via the callers that
  // legitimately bypass app.js's own guard (editing/backdating) or the rare
  // cross-tab race described above blockedByDayLock.
  resetScanSheet(mode || "photo");
  // No explicit mode = the FAB's own entry point or the post-reload recovery
  // (see wasScanSheetOpenBeforeReload) — the only two cases draft recovery
  // applies to, so the day an interrupted scan was headed for comes back
  // with its text instead of silently resetting to today. A photo pick is
  // exactly when Android discards a backgrounded PWA, so this is the common
  // path for "photo of yesterday's dinner", not a corner case.
  scanTargetDate = targetDate || (mode || editContext ? null : draftTargetDate());
  scanEditContext = editContext;
  if (blockedByDayLock()) return false;
  syncDayPicker();
  if (editContext) {
    // "Also save as a favorite" doesn't apply here — this scan is being
    // merged into an entry that already exists, not creating anything new
    // to favorite — and the confirm button reads as a continuation of that
    // edit ("Add to entry"), not a fresh "log it" action, so the two stay
    // visually distinct even though this is the exact same sheet either way.
    el("scan-save-favorite-row").hidden = true;
    // Same reasoning — the merged entry keeps whatever meal-timing tag it
    // already had (see onReturnToEdit, app.js); this scan is only
    // contributing ingredients, not replacing the entry's own metadata.
    el("scan-workout-tag-row").hidden = true;
  }
  // An explicit mode means the caller wants that exact tool right now — skip
  // draft recovery, which exists for "the user reopened the FAB's own Scan
  // option" and could otherwise silently override this deliberate choice
  // with a stale in-progress draft left in a different mode.
  if (!mode) restoreDraftIfAny();
  // Must come after restoreDraftIfAny() (which may call setScanMode() and so
  // change `scanMode`) so the persisted mode reflects where the sheet
  // actually ended up, not a stale pre-restore value.
  markSheetOpenForRecovery();
  return true;
}
