// The manual-entry sheet's contents (was static markup
// in index.html driven by id from js/app.js): the title, the day a new entry
// goes into, the Smart Tools row, and the form. The sheet's overlay stays
// static, opened and closed by manualSheet.ts through sheets.ts; this renders inside it.
// Same ids, classes and ARIA as before.
import { useCallback, useRef, useSyncExternalStore } from "react";
import { getLocale } from "../i18n/runtime";
import { closeSheet } from "../components/sheets";
import { useLanguage, useT } from "../i18n";
import { addRowAndFocus, IngredientRows, IngredientTotals } from "./IngredientsView";
import { fromDateStr } from "./logDay";
import { LogDayPicker } from "./LogDayPicker";
import {
  type FavoriteType,
  getManual,
  hasWorkoutTag,
  manualDay,
  manualHooks,
  manualIngredients,
  saveManualDraft,
  setFavoriteType,
  setManualName,
  setSaveFavorite,
  setWorkoutTag,
  subscribeManual,
  clearManualDraft,
  type WorkoutTag,
} from "./manualStore";

const TAGS: { type: WorkoutTag; key: "workoutTag.regular" | "workoutTag.pre" | "workoutTag.post" }[] = [
  { type: "regular", key: "workoutTag.regular" },
  { type: "pre_workout", key: "workoutTag.pre" },
  { type: "post_workout", key: "workoutTag.post" },
];

const SMART_TOOLS = [
  {
    mode: "photo",
    label: "manual.smartPhoto",
    aria: "manual.smartPhotoAriaLabel",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 8V6a2 2 0 012-2h2M20 8V6a2 2 0 00-2-2h-2M4 16v2a2 2 0 002 2h2M20 16v2a2 2 0 01-2 2h-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    mode: "describe",
    label: "manual.smartDescribe",
    aria: "manual.smartDescribeAriaLabel",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 15a3 3 0 003-3V6a3 3 0 10-6 0v6a3 3 0 003 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M6 11a6 6 0 0012 0M12 19v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    mode: "barcode",
    label: "manual.smartBarcode",
    aria: "manual.smartBarcodeAriaLabel",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 5v14M7 5v14M9.5 5v14M13 5v14M15.5 5v14M18 5v14M20.5 5v14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
] as const;

function useDayState() {
  return useSyncExternalStore(manualDay.subscribe, manualDay.getState, manualDay.getState);
}

export function ManualForm() {
  const t = useT();
  useLanguage();
  const form = useSyncExternalStore(subscribeManual, getManual, getManual);
  const day = useDayState();
  // The more-nutrients line below reads the live totals.
  useSyncExternalStore(manualIngredients.subscribe, manualIngredients.getSnapshot, manualIngredients.getSnapshot);
  const listRef = useRef<HTMLDivElement>(null);
  const getList = useCallback(() => listRef.current, []);

  const { mode, busy } = form;
  const editing = mode === "editLog" || mode === "editMeal";
  const target = mode === "new" ? day.value : null;
  const targetLabel = target ? fromDateStr(target).toLocaleDateString(getLocale(), { month: "short", day: "numeric" }) : null;

  const title =
    mode === "editMeal"
      ? t("saved.editTitle")
      : mode === "editLog"
        ? t("manual.titleEdit")
        : mode === "newMeal"
          ? t("saved.newSavedTitle")
          : targetLabel
            ? t("manual.titleBackdate", { date: targetLabel })
            : t("manual.titleNew");
  // The button names the day whenever it is not today: the last thing read
  // before committing, and below the fold on a phone.
  const submitLabel =
    busy === "updating"
      ? t("manual.submitUpdating")
      : busy === "saving"
        ? t("settings.saving")
        : editing
          ? t("manual.submitEdit")
          : mode === "newMeal"
            ? t("saved.saveAction")
            : targetLabel
              ? t("manual.submitNewTo", { date: targetLabel })
              : t("manual.submitNew");
  const agg = manualIngredients.liveAggregate();

  return (
    <>
      <h2 id="manual-sheet-title">{title}</h2>
      {/* Before the Smart Tools on purpose: Photo/Describe/Barcode carry this
          day over to the scan sheet, so the choice must be visible first. */}
      <div id="manual-day-picker" className={`log-day-picker${day.open ? " open" : ""}`} hidden={!day.visible}>
        <LogDayPicker model={manualDay} optionsId="manual-day-picker-options" />
      </div>

      {/* The scan sheet's three ways in, handed off there rather than
          duplicated (manualSheet.ts's openSmartTool). Not while composing a saved
          meal: a scan always merges into, or creates, a real entry. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a fieldset of form controls */}
      <div className="smart-tools-row" id="manual-smart-tools" role="group" aria-label={t("manual.smartToolsAriaLabel")} hidden={mode === "newMeal"}>
        {SMART_TOOLS.map((tool) => (
          <button key={tool.mode} type="button" className="smart-tool-btn" data-scan-mode={tool.mode} aria-label={t(tool.aria)} onClick={() => manualHooks()?.openSmartTool(tool.mode)}>
            <span className="smart-tool-icon">{tool.icon}</span>
            <span>{t(tool.label)}</span>
          </button>
        ))}
      </div>

      <form
        id="manual-form"
        className="add-form"
        // The user's own typing (never a seed) is what saves the draft.
        // Deferred: React runs onInput before the fields' own onChange for
        // the same event, so the store has not taken the keystroke yet.
        onInput={() => queueMicrotask(saveManualDraft)}
        onSubmit={(e) => {
          e.preventDefault();
          manualHooks()?.submit();
        }}
      >
        <label className="field">
          <span>{t("field.foodName")}</span>
          <input type="text" id="manual-name" list="food-name-options" maxLength={200} required value={form.name} onChange={(e) => setManualName(e.target.value)} />
        </label>
        <div className="workout-tag-row" id="manual-workout-tag-row" hidden={!hasWorkoutTag(mode)}>
          <span className="workout-tag-label">{t("workoutTag.label")}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row everywhere */}
          <div className="pill-tabs workout-tag-pills" id="manual-workout-tag" role="group" aria-label={t("workoutTag.label")}>
            {TAGS.map((tag) => (
              <button
                key={tag.type}
                type="button"
                className={`pill-tab${form.workoutTag === tag.type ? " active" : ""}`}
                data-type={tag.type}
                aria-pressed={form.workoutTag === tag.type}
                onClick={() => setWorkoutTag(tag.type)}
              >
                {t(tag.key)}
              </button>
            ))}
          </div>
        </div>
        <div className="ingredients-totals" id="manual-ingredients-totals">
          <IngredientTotals model={manualIngredients} />
        </div>
        <div className="ingredients-editor">
          <div className="ingredients-list" id="manual-ingredients-list" ref={listRef}>
            <IngredientRows model={manualIngredients} container={getList} enableScaleTool showTrust />
          </div>
          <button
            type="button"
            className="btn btn-ghost-sm ingredient-add-btn"
            id="manual-ingredients-add-btn"
            onClick={() => addRowAndFocus(manualIngredients, listRef.current)}
          >
            {t("ingredients.addBtn")}
          </button>
        </div>
        <details className="nutrient-detail" id="manual-nutrient-detail">
          <summary>
            <span>{t("nutrients.moreLabel")}</span>
            <svg className="nutrient-detail-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <div className="nutrient-detail-grid">
            <div className="nutrient-detail-item">
              <span className="nutrient-detail-label">{t("nutrients.sugar")}</span>
              <span className="nutrient-detail-value" id="manual-detail-sugar">{`${agg.sugar}g`}</span>
            </div>
            <div className="nutrient-detail-item">
              <span className="nutrient-detail-label">{t("nutrients.sodium")}</span>
              <span className="nutrient-detail-value" id="manual-detail-sodium">{`${agg.sodium}mg`}</span>
            </div>
          </div>
        </details>
        {/* Only a fresh entry: saving as a favorite IS a template's whole
            point, and an edit already has a home. */}
        <label className="favorite-toggle-row" id="manual-save-favorite-row" hidden={mode !== "new"}>
          <span className="favorite-toggle-content">
            <span className="favorite-toggle-icon" aria-hidden="true">
              <svg className="ft-icon-outline" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
              <svg className="ft-icon-fill" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 4h12v16l-6-4-6 4V4z" fill="currentColor" />
              </svg>
            </span>
            <span>{t("scan.saveFavorite")}</span>
          </span>
          <input type="checkbox" id="manual-save-favorite" checked={form.saveFavorite} onChange={(e) => setSaveFavorite(e.target.checked)} />
        </label>
        <div className="pill-tabs" id="manual-favorite-type" hidden={!form.saveFavorite}>
          {(["meal", "product"] as FavoriteType[]).map((type) => (
            <button key={type} type="button" className={`pill-tab${form.favoriteType === type ? " active" : ""}`} data-type={type} onClick={() => setFavoriteType(type)}>
              {t(type === "meal" ? "saved.typeMeal" : "saved.typeProduct")}
            </button>
          ))}
        </div>
        <button type="submit" className="btn btn-primary btn-block" id="manual-submit-btn" disabled={busy !== null}>
          {submitLabel}
        </button>
        <button
          type="button"
          className="btn btn-ghost-sm sheet-close"
          data-close="manual-sheet"
          onClick={() => {
            // A deliberate dismissal forgets the draft; an accidental
            // app-switch or reload keeps it.
            clearManualDraft();
            closeSheet("manual-sheet");
          }}
        >
          {t("common.cancel")}
        </button>
      </form>
    </>
  );
}
