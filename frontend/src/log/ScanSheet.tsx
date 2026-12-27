// The scan sheet's contents (was static markup in
// index.html driven by id from js/scan.js): the title, the day picker and
// the five stages. The overlay stays static, opened and closed through
// src/components/sheets.ts. Same ids, classes and ARIA as before.
//
// Every stage stays mounted and is hidden with the attribute, because the
// engines find their elements by id (voiceInput.ts, barcodeScanner.ts,
// scan.ts's cameras). Two things here are theirs, never React's: a mic
// button's "listening" class with its hint's `hidden`, and a barcode frame's
// success flash.
import { type DragEvent, type ReactNode, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { scaleMacrosByWeight } from "../lib/nutritionMath";
import { closeSheet } from "../components/sheets";
import { useT } from "../i18n";
import { LogDayPicker } from "./LogDayPicker";
import { ScanReview } from "./ScanReview";
import * as scan from "./scan";
import { canAnalyze, getScan, type LoadingState, type ScanMode, type ScannedProduct, type ScanState, scanDay, scanViewIsReady, subscribeScan } from "./scanStore";
import { isVoiceInputSupported } from "./voiceInput";

const TABS: { mode: ScanMode; key: "scan.tabPhoto" | "scan.tabDescribe" | "scan.tabBarcode" }[] = [
  { mode: "photo", key: "scan.tabPhoto" },
  { mode: "describe", key: "scan.tabDescribe" },
  { mode: "barcode", key: "scan.tabBarcode" },
];

const DESCRIBE_MAX = 800;

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

function MicButton({ id, field, hidden }: { id: string; field: "describe" | "photo"; hidden: boolean }) {
  const t = useT();
  return (
    <button type="button" id={id} className="mic-btn" aria-label={t("scan.micAriaLabel")} hidden={hidden} onClick={() => scan.toggleScanVoice(field)}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 15a3 3 0 003-3V6a3 3 0 10-6 0v6a3 3 0 003 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M6 11a6 6 0 0012 0M12 19v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

function BarcodeViewport({ videoId, children }: { videoId: string; children?: ReactNode }) {
  return (
    <div className="barcode-viewport">
      <video id={videoId} playsInline muted />
      <div className="barcode-frame" aria-hidden="true">
        <span className="barcode-frame-corner barcode-frame-corner-tl" />
        <span className="barcode-frame-corner barcode-frame-corner-tr" />
        <span className="barcode-frame-corner barcode-frame-corner-bl" />
        <span className="barcode-frame-corner barcode-frame-corner-br" />
        <span className="barcode-scanline" />
      </div>
      {children}
    </div>
  );
}

function Dropzone({ session, pointerFine }: { session: number; pointerFine: boolean }) {
  const t = useT();
  const [over, setOver] = useState(false);
  const onOver = (e: DragEvent) => {
    e.preventDefault(); // or the browser would not allow a drop here
    setOver(true);
  };
  return (
    <label
      className={`dropzone${over ? " dropzone-active" : ""}`}
      id="dropzone"
      onDragEnter={onOver}
      onDragOver={onOver}
      onDragLeave={() => setOver(false)}
      onDragEnd={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        scan.selectFile(e.dataTransfer.files[0]);
      }}
    >
      {/* Keyed, so a fresh sheet's input is empty and the same photo can be picked again. */}
      <input key={session} type="file" id="scan-file-input" accept="image/*" hidden onChange={(e) => scan.selectFile(e.target.files?.[0])} />
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 16V4m0 0L7 9m5-5l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span id="dropzone-label">{t(pointerFine ? "scan.dropzonePointer" : "scan.dropzoneTouch")}</span>
    </label>
  );
}

function PhotoMode({ s, speech }: { s: ScanState; speech: boolean }) {
  const t = useT();
  // "Take a photo" is a phone's way in; a laptop's is dropping a file.
  const [pointerFine] = useState(() => window.matchMedia("(pointer: fine)").matches);
  return (
    <div id="scan-photo-mode" hidden={s.mode !== "photo"}>
      <div className="photo-camera-viewport" id="photo-camera-viewport" hidden={!s.photoCamera}>
        <video id="photo-camera-video" playsInline muted />
        <button type="button" id="photo-camera-close-btn" className="photo-camera-close-btn" aria-label={t("scan.cameraCancelAriaLabel")} onClick={() => scan.stopPhotoCamera()}>
          <CloseIcon />
        </button>
        <button type="button" id="photo-capture-btn" className="photo-shutter-btn" aria-label={t("scan.capturePhotoAriaLabel")} onClick={() => scan.capturePhoto()}>
          <span className="photo-shutter-ring" />
        </button>
      </div>

      <div id="photo-source-row" className="photo-source-row" hidden={!s.showSources}>
        <Dropzone session={s.session} pointerFine={pointerFine} />
        <button type="button" id="open-photo-camera-btn" className="camera-option-btn" hidden={pointerFine} onClick={() => scan.startPhotoCamera()}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 8V6a2 2 0 012-2h2M20 8V6a2 2 0 00-2-2h-2M4 16v2a2 2 0 002 2h2M20 16v2a2 2 0 01-2 2h-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          <span>{t("scan.takePhotoBtn")}</span>
        </button>
      </div>

      <img id="scan-preview" className="scan-preview" hidden={!s.previewUrl} src={s.previewUrl ?? undefined} alt="Food preview" />
      <div className="field">
        <label htmlFor="scan-context">
          <span>{t("scan.contextLabel")}</span> <span className="dim">{t("scan.contextHint")}</span>
        </label>
        <div className="describe-input-row">
          <textarea id="scan-context" rows={2} maxLength={300} placeholder={t("scan.contextPlaceholder")} value={s.contextText} onChange={(e) => scan.setContextText(e.target.value)} />
          <MicButton id="scan-photo-mic-btn" field="photo" hidden={!speech} />
        </div>
      </div>
      <p className="describe-hint" id="scan-photo-mic-hint" hidden>
        {t("scan.micListening")}
      </p>
    </div>
  );
}

function DescribeMode({ s, speech }: { s: ScanState; speech: boolean }) {
  const t = useT();
  return (
    <div id="scan-describe-mode" hidden={s.mode !== "describe"}>
      <div className="field">
        <label htmlFor="scan-describe-text">
          <span>{t("scan.describeLabel")}</span>
        </label>
        <div className="describe-input-row">
          <textarea id="scan-describe-text" rows={3} maxLength={DESCRIBE_MAX} placeholder={t("scan.describePlaceholder")} value={s.describeText} onChange={(e) => scan.setDescribeText(e.target.value)} />
          <MicButton id="scan-mic-btn" field="describe" hidden={!speech} />
        </div>
        <span className="describe-char-count" id="scan-describe-count">{`${s.describeText.length} / ${DESCRIBE_MAX}`}</span>
      </div>
      <p className="describe-hint" id="scan-mic-hint" hidden>
        {t("scan.micListening")}
      </p>
    </div>
  );
}

function AttachSection({ s }: { s: ScanState }) {
  const t = useT();
  return (
    <div id="scan-attach-section" hidden={s.mode === "barcode"}>
      <div className="attached-items" id="scan-attached-items">
        {s.attached.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same product can be attached twice, and a chip holds no state
          <span className="attached-item-chip" key={i}>
            {item.food_name}
            <span className="attached-item-chip-macros">{`${item.weight_g}g · ${item.calories} kcal`}</span>
            <button type="button" className="attached-item-remove" data-idx={i} aria-label={t("ingredients.removeAriaLabel")} onClick={() => scan.removeAttached(i)}>
              ×
            </button>
          </span>
        ))}
      </div>
      <button type="button" className="btn btn-ghost-sm attach-barcode-btn" id="scan-attach-btn" disabled={s.attached.length >= scan.MAX_ATTACHED_ITEMS} onClick={() => scan.openAttachCamera()}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 5v14M7.5 5v14M10 5v14M11.5 5v14M15 5v14M17.5 5v14M20 5v14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span>{t("scan.attachBarcodeBtn")}</span>
      </button>
    </div>
  );
}

function UploadStage({ s }: { s: ScanState }) {
  const t = useT();
  const [speech] = useState(isVoiceInputSupported);
  return (
    <div id="scan-upload-stage" hidden={s.stage !== "upload"}>
      <div className="scan-mode-tabs" id="scan-mode-tabs" role="tablist">
        {TABS.map(({ mode, key }) => (
          <button
            key={mode}
            type="button"
            className={`scan-mode-tab${s.mode === mode ? " active" : ""}`}
            role="tab"
            aria-selected={s.mode === mode}
            data-mode={mode}
            onClick={() => {
              if (mode !== s.mode) scan.setScanMode(mode);
            }}
          >
            {t(key)}
          </button>
        ))}
      </div>

      <PhotoMode s={s} speech={speech} />
      <DescribeMode s={s} speech={speech} />
      <AttachSection s={s} />

      <div id="scan-barcode-mode" hidden={s.mode !== "barcode"}>
        <BarcodeViewport videoId="barcode-video">
          <button type="button" id="scan-barcode-close-btn" className="photo-camera-close-btn" aria-label={t("scan.barcodeCameraCancelAriaLabel")} onClick={() => scan.setScanMode("photo")}>
            <CloseIcon />
          </button>
        </BarcodeViewport>
        <p className="barcode-hint" id="barcode-hint">
          {t(s.slow ? "scan.barcodeReadTimeoutHint" : "scan.barcodeHint")}
        </p>
      </div>

      <p id="scan-error" className="form-error" hidden={!s.error}>
        {s.error}
      </p>
      <button type="button" id="scan-analyze-btn" className="btn btn-primary btn-block" hidden={s.mode === "barcode"} disabled={!canAnalyze(s)} onClick={() => scan.analyze()}>
        {t(s.mode === "describe" ? "scan.analyzeBtnDescribe" : "scan.analyzeBtn")}
      </button>
      <button type="button" className="btn btn-ghost-sm sheet-close" data-close="scan-sheet" onClick={() => closeSheet("scan-sheet")}>
        {t("common.cancel")}
      </button>
    </div>
  );
}

function AttachCameraStage({ s }: { s: ScanState }) {
  const t = useT();
  return (
    <div id="scan-attach-camera-stage" hidden={s.stage !== "attachCamera"}>
      <BarcodeViewport videoId="attach-barcode-video" />
      <p className="barcode-hint">{t(s.slow ? "scan.barcodeReadTimeoutHint" : "scan.attachBarcodeHint")}</p>
      <p id="scan-attach-camera-error" className="form-error" hidden={!s.attachError}>
        {s.attachError}
      </p>
      <button type="button" className="btn btn-ghost-sm" id="scan-attach-camera-cancel-btn" onClick={() => scan.closeAttachCamera()}>
        {t("common.cancel")}
      </button>
    </div>
  );
}

function AttachConfirmStage({ s }: { s: ScanState }) {
  const t = useT();
  const p = s.pending;
  const macros = (product: ScannedProduct) => {
    const m = scaleMacrosByWeight(product, Number(s.pendingWeight) || 0);
    return (
      `${Math.round(m.calories)} ${t("field.calories")} · ${m.protein}g ${t("dashboard.macroAbbrProtein")} · ` +
      `${m.carbs}g ${t("dashboard.macroAbbrCarbs")} · ${m.fats}g ${t("dashboard.macroAbbrFats")}`
    );
  };
  return (
    <div id="scan-attach-confirm-stage" hidden={s.stage !== "attachConfirm"}>
      <div className="attach-confirm-card">
        <div className="scan-product-header" id="scan-attach-confirm-header" hidden={!(p?.image_url || p?.brand)}>
          <img className="scan-product-image" id="scan-attach-confirm-image" alt={p?.image_url ? p.food_name : ""} hidden={!p?.image_url} src={p?.image_url || undefined} />
          <span className="scan-product-brand" id="scan-attach-confirm-brand" hidden={!p?.brand}>
            {p?.brand}
          </span>
        </div>
        <strong id="scan-attach-confirm-name">{p?.food_name}</strong>
        <label className="field">
          <span>{t("scan.attachWeightLabel")}</span>
          {/* The raw text: the number guard (lib/numberInputs.ts) clamps it on blur. */}
          <input type="number" id="scan-attach-confirm-weight" min="1" max="3000" step="1" inputMode="numeric" value={s.pendingWeight} onChange={(e) => scan.setPendingWeight(e.target.value)} />
        </label>
        <p className="attach-confirm-macros" id="scan-attach-confirm-macros">
          {p && macros(p)}
        </p>
      </div>
      <button type="button" className="btn btn-primary btn-block" id="scan-attach-confirm-add-btn" onClick={() => scan.confirmAttach()}>
        {t("scan.attachAddBtn")}
      </button>
      <button type="button" className="btn btn-ghost-sm" id="scan-attach-confirm-cancel-btn" onClick={() => scan.cancelAttach()}>
        {t("common.cancel")}
      </button>
    </div>
  );
}

// Each names its caption and the region of the skeleton that is "in focus"
// while it shows (style.css's [data-analyzing-stage]).
const ANALYZING = [
  { stage: "identify", key: "scan.loadingStageIdentify" },
  { stage: "portion", key: "scan.loadingStagePortion" },
  { stage: "macros", key: "scan.loadingStageMacros" },
] as const;
const ANALYZING_INTERVAL_MS = 1400;

function LoadingStage({ on, loading, previewUrl }: { on: boolean; loading: LoadingState; previewUrl: string | null }) {
  const t = useT();
  const [step, setStep] = useState(0);
  const cycling = on && loading.staged;
  useEffect(() => {
    if (!cycling) return;
    const timer = setInterval(() => setStep((n) => n + 1), ANALYZING_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      setStep(0);
    };
  }, [cycling]);
  const now = ANALYZING[step % ANALYZING.length] ?? ANALYZING[0];
  const photo = loading.photo ? previewUrl : null;
  return (
    <div id="scan-loading-stage" hidden={!on} data-analyzing-stage={cycling ? now.stage : undefined}>
      {/* The photo stays, under a sweeping beam: "your photo is being read",
          not a generic loading screen. */}
      <div className="scan-loading-photo-wrap" id="scan-loading-photo-wrap" hidden={!photo}>
        <img id="scan-loading-photo" className="scan-loading-photo" alt="" src={photo ?? undefined} />
        <div className="scan-scan-beam" aria-hidden="true" />
      </div>
      <div className="spinner" id="scan-loading-spinner" hidden={!!photo} />
      <p className="loading-text" id="scan-loading-text">
        {t(cycling ? now.key : loading.textKey)}
      </p>
      {/* The shape the result will take, so nothing reflows when it lands. */}
      <div className="scan-loading-skeleton" aria-hidden="true" hidden={!loading.staged}>
        <div className="skeleton-block scan-skel-ring" />
        <div className="scan-skel-grid">
          <div className="skeleton-block scan-skel-tile" />
          <div className="skeleton-block scan-skel-tile" />
          <div className="skeleton-block scan-skel-tile" />
          <div className="skeleton-block scan-skel-tile" />
        </div>
        <div className="skeleton-block scan-skel-row" />
        <div className="skeleton-block scan-skel-row" />
      </div>
    </div>
  );
}

export function ScanSheet() {
  const t = useT();
  const s = useSyncExternalStore(subscribeScan, getScan, getScan);
  const day = useSyncExternalStore(scanDay.subscribe, scanDay.getState, scanDay.getState);
  // The elements the engines look up by id are on the page now.
  useLayoutEffect(scanViewIsReady, []);
  return (
    <>
      <h2 id="scan-sheet-title">{t("scan.title")}</h2>
      {/* Above every stage, so it stays on screen for the whole flow. */}
      <div id="scan-day-picker" className={`log-day-picker${day.open ? " open" : ""}`} hidden={!day.visible}>
        <LogDayPicker model={scanDay} optionsId="scan-day-picker-options" onChange={scan.pickDay} />
      </div>
      <UploadStage s={s} />
      <AttachCameraStage s={s} />
      <AttachConfirmStage s={s} />
      <LoadingStage on={s.stage === "loading"} loading={s.loading} previewUrl={s.previewUrl} />
      <div id="scan-result-stage" hidden={s.stage !== "result"}>
        <ScanReview />
      </div>
    </>
  );
}
