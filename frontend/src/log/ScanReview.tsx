// The scan sheet's review form (was static markup in
// index.html filled by id from js/scan.js): the product header, the name,
// the meal timing, the hero tile with its trust badge, the macro tiles, the
// rows, the trust note, the nutrition facts, the favorite toggle and the
// confirm button. Same ids, classes and ARIA as before.
import { type FormEvent, useCallback, useRef, useState, useSyncExternalStore } from "react";
import { getLocale } from "../i18n/runtime";
import { closeSheet } from "../components/sheets";
import { useLanguage, useT } from "../i18n";
import { addRowAndFocus, IngredientRows } from "./IngredientsView";
import { fromDateStr } from "./logDay";
import { CONFIDENCE_ICONS, CONFIDENCE_LABEL_KEYS, verifiedCount } from "./scanConfidence";
import {
  type FavoriteType,
  getReview,
  markCorrected,
  reviewHooks,
  reviewIngredients,
  setReviewFavoriteType,
  setReviewName,
  setReviewSaveFavorite,
  setReviewWorkoutTag,
  subscribeReview,
  type WorkoutTag,
} from "./scanReviewStore";
import { TrustInfoSheet } from "./TrustInfoSheet";

// A general guideline, not the user's own fiber target (this sheet has no
// access to it): framing, not a claim of personalisation.
export const GENERIC_DAILY_FIBER_TARGET_G = 30;

const TAGS: { type: WorkoutTag; key: "workoutTag.regular" | "workoutTag.pre" | "workoutTag.post" }[] = [
  { type: "regular", key: "workoutTag.regular" },
  { type: "pre_workout", key: "workoutTag.pre" },
  { type: "post_workout", key: "workoutTag.post" },
];

const InfoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
    <path d="M12 8v5M12 15.9v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export function ScanReview() {
  const t = useT();
  useLanguage();
  const review = useSyncExternalStore(subscribeReview, getReview, getReview);
  useSyncExternalStore(reviewIngredients.subscribe, reviewIngredients.getSnapshot, reviewIngredients.getSnapshot);
  const listRef = useRef<HTMLDivElement>(null);
  const [trustInfo, setTrustInfo] = useState(false);
  const getList = useCallback(() => listRef.current, []);

  const agg = reviewIngredients.liveAggregate();
  const rows = reviewIngredients.getIngredients();
  const verified = verifiedCount(rows);

  // The tier drives both the badge and the hero ring's halo, so they never
  // disagree. A manual edit shares the database-verified look: a typed exact
  // value is as trustworthy as a database match, only the label says why.
  const tier = review.corrected ? "db-verified" : review.tier;
  const label = review.corrected
    ? t("scan.confidenceUserVerified")
    : review.tier === "verified"
      ? t("scan.verifiedBadge")
      : t(CONFIDENCE_LABEL_KEYS[review.tier]);
  const note = review.corrected ? t("scan.manuallyCorrectedNote") : review.note;

  // Each bar is that macro's share of the meal's calories (4/4/9 kcal per
  // gram), against whichever contributes most. Fiber is not part of that
  // arithmetic, so its tile is framed against a daily guideline instead.
  const proteinKcal = agg.protein * 4;
  const carbsKcal = agg.carbs * 4;
  const fatsKcal = agg.fats * 9;
  const maxKcal = Math.max(proteinKcal, carbsKcal, fatsKcal, 1);
  const bar = (kcal: number) => ({ width: `${Math.round((kcal / maxKcal) * 100)}%` });

  // The button names the day whenever it is not today: the picker has
  // usually scrolled away by the time the user reaches it.
  const confirmLabel = review.appending
    ? t("scan.confirmAppend")
    : review.targetDate
      ? t("scan.confirmLogTo", { date: fromDateStr(review.targetDate).toLocaleDateString(getLocale(), { month: "short", day: "numeric" }) })
      : t("scan.confirmLog");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    reviewHooks()?.submit();
  };

  return (
    <>
    {/* biome-ignore lint/a11y/useKeyWithClickEvents: observes the rows' own buttons (add, remove, duplicate) as they bubble; the form itself is not clickable */}
    <form
      id="scan-result-form"
      className="add-form"
      onSubmit={onSubmit}
      // Any real edit to the name or the rows (typing, adding, removing,
      // duplicating) makes these the user's own numbers.
      onInput={(e) => {
        if ((e.target as Element).closest("#scan-result-name, #scan-ingredients-list")) markCorrected();
      }}
      onClick={(e) => {
        if ((e.target as Element).closest("#scan-ingredients-list, #scan-ingredients-add-btn")) markCorrected();
      }}
    >
      {/* A barcode or catalog product's own photo and brand, when it has them. */}
      <div className="scan-product-header" id="scan-product-header" hidden={!(review.imageUrl || review.brand)}>
        <img className="scan-product-image" id="scan-product-image" alt={review.imageUrl ? review.name : ""} hidden={!review.imageUrl} src={review.imageUrl || undefined} />
        <span className="scan-product-brand" id="scan-product-brand" hidden={!review.brand}>
          {review.brand ?? ""}
        </span>
      </div>
      <label className="field">
        <span>{t("field.foodName")}</span>
        <input type="text" id="scan-result-name" list="food-name-options" maxLength={200} required value={review.name} onChange={(e) => setReviewName(e.target.value)} />
      </label>
      {/* Meal timing, fed to the AI Coach for timing-aware nudges. The merged
          entry keeps its own when appending. */}
      <div className="workout-tag-row" id="scan-workout-tag-row" hidden={review.appending}>
        <span className="workout-tag-label">{t("workoutTag.label")}</span>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row everywhere */}
        <div className="pill-tabs workout-tag-pills" id="scan-workout-tag" role="group" aria-label={t("workoutTag.label")}>
          {TAGS.map((tag) => (
            <button
              key={tag.type}
              type="button"
              className={`pill-tab${review.workoutTag === tag.type ? " active" : ""}`}
              data-type={tag.type}
              aria-pressed={review.workoutTag === tag.type}
              onClick={() => setReviewWorkoutTag(tag.type)}
            >
              {t(tag.key)}
            </button>
          ))}
        </div>
      </div>

      {/* The calorie ring at review scale; its fill is decorative (see
          .scan-hero-ring-fill), the dashed halo is the trust tier. */}
      <div className="scan-hero-tile" id="scan-hero-tile">
        <div className="scan-hero-ring-wrap">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle className="scan-hero-ring-track" cx="50" cy="50" r="39" fill="none" strokeWidth="7" />
            <circle className={`scan-hero-halo confidence-${tier}`} id="scan-hero-halo" cx="50" cy="50" r="46.5" fill="none" strokeWidth="1.4" />
            <circle className="scan-hero-ring-fill" cx="50" cy="50" r="39" fill="none" strokeWidth="7" strokeLinecap="round" />
          </svg>
          <div className="scan-hero-ring-num">
            <strong id="scan-hero-calories">{agg.calories}</strong>
            <span>kcal</span>
          </div>
        </div>
        <div className="scan-hero-meta">
          <div className="scan-trust-row">
            <span className={`confidence-badge confidence-${tier}${review.corrected ? " badge-updated" : ""}`} id="scan-confidence-badge">
              <svg
                className="confidence-badge-icon"
                id="scan-confidence-icon"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icon paths from scanConfidence.ts, never user content
                dangerouslySetInnerHTML={{ __html: CONFIDENCE_ICONS[tier] }}
              />
              <span id="scan-confidence-label">{label}</span>
            </span>
            {/* What each tier means: the badge only has room for one word. */}
            <button
              type="button"
              className="card-info-btn scan-trust-info-btn"
              id="scan-trust-info-btn"
              aria-label={t("scan.trustInfoAria")}
              onClick={() => setTrustInfo(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                <path d="M12 11v5.5M12 7.5v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <span className="scan-hero-weight" id="scan-hero-weight">
            {t("scan.heroWeightTotal", { weight: agg.weight_g })}
          </span>
          {/* From the on-device answer cache rather than a fresh AI call. */}
          <span className="scan-cache-badge" id="scan-cache-badge" hidden={!review.cached}>
            {t("scan.cachedBadge")}
          </span>
        </div>
      </div>

      <div className="scan-bento-grid" id="scan-bento-grid">
        <div className="scan-bento-tile scan-bento-tile-protein">
          <span className="scan-bento-label">{t("dashboard.protein")}</span>
          <span className="scan-bento-val" id="scan-bento-protein">{`${agg.protein}g`}</span>
          <div className="scan-bento-bar-track">
            <div className="scan-bento-bar-fill" id="scan-bento-protein-bar" style={bar(proteinKcal)} />
          </div>
        </div>
        <div className="scan-bento-tile scan-bento-tile-carbs">
          <span className="scan-bento-label">{t("dashboard.carbs")}</span>
          <span className="scan-bento-val" id="scan-bento-carbs">{`${agg.carbs}g`}</span>
          <div className="scan-bento-bar-track">
            <div className="scan-bento-bar-fill" id="scan-bento-carbs-bar" style={bar(carbsKcal)} />
          </div>
        </div>
        <div className="scan-bento-tile scan-bento-tile-fats">
          <span className="scan-bento-label">{t("dashboard.fats")}</span>
          <span className="scan-bento-val" id="scan-bento-fats">{`${agg.fats}g`}</span>
          <div className="scan-bento-bar-track">
            <div className="scan-bento-bar-fill" id="scan-bento-fats-bar" style={bar(fatsKcal)} />
          </div>
        </div>
        <div className="scan-bento-tile scan-bento-tile-fiber">
          <span className="scan-bento-label">{t("dashboard.fiber")}</span>
          <span className="scan-bento-val" id="scan-bento-fiber">{`${agg.fiber}g`}</span>
          <span className="scan-bento-sub" id="scan-bento-fiber-sub">
            {t("scan.fiberGuideline", { pct: Math.round((agg.fiber / GENERIC_DAILY_FIBER_TARGET_G) * 100), target: GENERIC_DAILY_FIBER_TARGET_G })}
          </span>
        </div>
      </div>

      <div className="scan-micro-row">
        <div className="scan-micro-chip">
          <span>{t("nutrients.sugar")}</span>
          <b id="scan-micro-sugar">{`${agg.sugar}g`}</b>
        </div>
        <div className="scan-micro-chip">
          <span>{t("nutrients.sodium")}</span>
          <b id="scan-micro-sodium">{`${agg.sodium}mg`}</b>
        </div>
      </div>

      <div className="ingredients-editor">
        <div className="ingredients-list" id="scan-ingredients-list" ref={listRef}>
          <IngredientRows model={reviewIngredients} container={getList} showTrust />
        </div>
        <button
          type="button"
          className="btn btn-ghost-sm ingredient-add-btn"
          id="scan-ingredients-add-btn"
          onClick={() => addRowAndFocus(reviewIngredients, listRef.current)}
        >
          {t("ingredients.addBtn")}
        </button>
      </div>

      {/* Next to the rows it is about. */}
      <div className={`ai-note${review.isProduct ? " ai-note-verified" : ""}`} id="scan-confidence-note-wrap">
        <span className="ai-note-icon" aria-hidden="true">
          <InfoIcon />
        </span>
        <div className="ai-note-body">
          <p id="scan-confidence-note" hidden={!note}>
            {note ?? ""}
          </p>
        </div>
      </div>

      <details className="nutrient-detail" id="scan-nutrient-detail">
        <summary>
          <span className="scan-nutri-summary-label">
            <span className="ai-note-icon" aria-hidden="true">
              <InfoIcon />
            </span>
            <span>{t("nutrients.facts")}</span>
          </span>
          <svg className="nutrient-detail-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="scan-nutri-panel">
          <p className="scan-nutri-serving" id="scan-nutri-serving">
            {t("nutrients.servingSize", { weight: agg.weight_g })}
          </p>
          <div className="scan-nutri-rule-thick" />
          <div className="scan-nutri-cal-row">
            <span className="scan-nutri-cal-label">{t("field.calories")}</span>
            <span className="scan-nutri-cal-val" id="scan-nutri-calories">
              {agg.calories}
            </span>
          </div>
          {(
            [
              ["protein", "dashboard.protein", `${agg.protein}g`, ""],
              ["carbs", "dashboard.carbs", `${agg.carbs}g`, ""],
              ["sugar", "nutrients.ofWhichSugars", `${agg.sugar}g`, " sub"],
              ["fats", "dashboard.fats", `${agg.fats}g`, ""],
              ["fiber", "dashboard.fiber", `${agg.fiber}g`, ""],
              ["sodium", "nutrients.sodium", `${agg.sodium}mg`, ""],
            ] as const
          ).map(([key, labelKey, value, sub]) => (
            <div key={key} className={`scan-nutri-row${sub} scan-nutri-row-${key}`}>
              <span className="scan-nutri-row-label">{t(labelKey)}</span>
              <span className="scan-nutri-row-val" id={`scan-nutri-${key}`}>
                {value}
              </span>
            </div>
          ))}
          <p className="scan-nutri-provenance" id="scan-nutri-provenance-row" hidden={verified === 0}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3l7 3v6c0 4.6-3 8.5-7 9.7-4-1.2-7-5.1-7-9.7V6l7-3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M9 12l2 2 4-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span id="scan-nutri-provenance">
              {verified > 0 ? t(rows.length === 1 ? "scan.provenanceSingle" : "scan.provenancePlural", { count: verified, total: rows.length }) : ""}
            </span>
          </p>
        </div>
      </details>

      {/* Not when appending: nothing new is created to favorite. */}
      <label className="favorite-toggle-row" id="scan-save-favorite-row" hidden={review.appending}>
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
        <input type="checkbox" id="scan-save-favorite" checked={review.saveFavorite} onChange={(e) => setReviewSaveFavorite(e.target.checked)} />
      </label>
      <div className="pill-tabs" id="scan-favorite-type" hidden={!review.saveFavorite}>
        {(["meal", "product"] as FavoriteType[]).map((type) => (
          <button key={type} type="button" className={`pill-tab${review.favoriteType === type ? " active" : ""}`} data-type={type} onClick={() => setReviewFavoriteType(type)}>
            {t(type === "meal" ? "saved.typeMeal" : "saved.typeProduct")}
          </button>
        ))}
      </div>
      <button type="submit" className="btn btn-primary btn-block" id="scan-confirm-btn">
        {confirmLabel}
      </button>
      <button type="button" className="btn btn-ghost-sm sheet-close" data-close="scan-sheet" onClick={() => closeSheet("scan-sheet")}>
        {t("common.cancel")}
      </button>
    </form>
    <TrustInfoSheet open={trustInfo} onClose={() => setTrustInfo(false)} />
    </>
  );
}
