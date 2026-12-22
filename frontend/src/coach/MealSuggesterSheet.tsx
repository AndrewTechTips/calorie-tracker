// The Smart Meal Suggester sheet (UPGRADE_PLAN.md Phase 3.6b; was index.html's
// static #meal-suggester-sheet driven by js/mealSuggester.js). Same ids and
// classes. Ideas come from the free AI tier (POST /coach/suggest-meals); each
// card's portions can be dialled per ingredient before it is logged, and
// what is logged is what the card shows.
import { type CSSProperties, type ReactNode, useCallback, useEffect, useState } from "react";
import { t as legacyT } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import { Sheet, SheetClose } from "../components/Sheet";
import { type TranslateArgs, useLanguage, useT } from "../i18n";
import type { ChunkKeys } from "../i18n/keys.generated";
import { aggregate, loggedSuggestion, scaledIngredient } from "./suggesterMath";
import {
  blockedByDayLock,
  type Card,
  closeSuggester,
  FILTERS,
  type Filter,
  fetchSuggestions,
  logSuggestion,
  markLogged,
  setWeight,
  toggleFilter,
  useSuggester,
  weightsOf,
} from "./suggesterStore";

type MSKeys = ChunkKeys["mealSuggester"];
type MST = <K extends keyof MSKeys & string>(key: K, ...vars: TranslateArgs<MSKeys[K]>) => string;
const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** mt() for this sheet's strings. Their chunk is registered by src/app/lazy.ts's
 *  loadMealSuggesterModule before the sheet is mounted. */
function useMT(): MST {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<MST>((key, ...vars) => translate(key, vars[0]), [lang]);
}

const LOADING_STAGES = ["mealSuggester.loadingStage1", "mealSuggester.loadingStage2", "mealSuggester.loadingStage3"] as const;
const LOADING_STAGE_MS = 1600;

const FILTER_META: Record<Filter, { label: keyof MSKeys & string; icon: ReactNode }> = {
  high_protein: {
    label: "mealSuggester.filterHighProtein",
    icon: <path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />,
  },
  low_fat: {
    label: "mealSuggester.filterLowFat",
    icon: (
      <>
        <path d="M12 3s6 7.2 6 11a6 6 0 01-12 0c0-3.8 6-11 6-11z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M9.2 16h5.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </>
    ),
  },
  budget: {
    label: "mealSuggester.filterBudget",
    icon: (
      <>
        <path d="M11 3h6a2 2 0 012 2v6l-9 9-8-8 9-9z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="15" cy="7" r="1.3" fill="currentColor" />
      </>
    ),
  },
  fast_prep: {
    label: "mealSuggester.filterFastPrep",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 7v5l3.5 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
};

/** "Here is what is happening" text cycling under a skeleton shaped like the
 *  cards, so waiting on the AI reads as progress, not a frozen screen. */
function Loading() {
  const mt = useMT();
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setStage((n) => (n + 1) % LOADING_STAGES.length), LOADING_STAGE_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="meal-suggestions-loading" id="meal-suggester-loading" aria-hidden="true">
      <p key={stage} className="meal-suggester-loading-text text-cycle-in" id="meal-suggester-loading-text">
        {mt(LOADING_STAGES[stage] as (typeof LOADING_STAGES)[number])}
      </p>
      <div className="meal-suggestion-skeleton-list">
        {[0, 1, 2].map((i) => (
          <div key={i} className="meal-suggestion-skeleton">
            <div className="meal-suggestion-skeleton-header">
              <span className="skeleton-block meal-suggestion-skeleton-icon" />
              <div className="meal-suggestion-skeleton-title-wrap">
                <span className="skeleton-block meal-suggestion-skeleton-title" />
                <span className="skeleton-block meal-suggestion-skeleton-note" />
              </div>
            </div>
            <span className="skeleton-block meal-suggestion-skeleton-weight" />
            <div className="meal-suggestion-skeleton-macros">
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const Chevron = () => (
  <svg className="nutrient-detail-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function SuggestionCard({ card, index }: { card: Card; index: number }) {
  const t = useT();
  const mt = useMT();
  const weights = weightsOf(card);
  const scaled = card.ingredients.map((ing, i) => scaledIngredient(ing, weights[i] ?? 0));
  const totals = aggregate(scaled);
  const abbr = { cal: t("dashboard.macroAbbrCalories"), p: t("dashboard.macroAbbrProtein"), c: t("dashboard.macroAbbrCarbs"), f: t("dashboard.macroAbbrFats") };

  const log = () => {
    if (card.logged) return;
    // Checked here too, so the button never shows "Logged" for a blocked
    // attempt (End Day may have fired in another tab since the fetch).
    if (blockedByDayLock()) return;
    const suggestion = loggedSuggestion(card.suggestion, card.ingredients, weights);
    if (!suggestion) {
      showToast(mt("mealSuggester.needsWeight"), "error");
      return;
    }
    markLogged(index);
    // The sheet stays open: someone asking for ideas often logs more than one.
    logSuggestion(suggestion);
  };

  return (
    <div className="meal-suggestion-card" data-card-i={index} style={{ "--card-i": index } as CSSProperties}>
      <div className="meal-suggestion-header">
        <span className="meal-suggestion-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="2.6" fill="currentColor" />
          </svg>
        </span>
        <div className="meal-suggestion-title-wrap">
          <strong className="meal-suggestion-name">{card.suggestion.name}</strong>
          <p className="meal-suggestion-note">{card.suggestion.note || ""}</p>
        </div>
      </div>
      <div className="meal-suggestion-macros">
        {(
          [
            ["calories", String(Math.round(totals.calories)), abbr.cal],
            ["protein", `${totals.protein}g`, abbr.p],
            ["carbs", `${totals.carbs}g`, abbr.c],
            ["fats", `${totals.fats}g`, abbr.f],
          ] as const
        ).map(([field, value, label]) => (
          <div key={field} className={`meal-suggestion-macro-cell macro-${field}`}>
            <span className="meal-suggestion-macro-value" data-field={field}>
              {value}
            </span>
            <span className="meal-suggestion-macro-label">{label}</span>
          </div>
        ))}
      </div>
      <details className="nutrient-detail meal-suggestion-ingredients">
        <summary>
          <span>{mt("mealSuggester.ingredientsLabel", { count: card.ingredients.length })}</span>
          <Chevron />
        </summary>
        <div className="meal-suggestion-ingredient-list">
          {card.ingredients.map((ing, i) => {
            const row = scaled[i] ?? ing;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list per fetch; names may repeat
              <div key={i} className="meal-suggestion-ingredient-row" data-card-i={index} data-ing-i={i}>
                <div className="meal-suggestion-ingredient-top">
                  <span className="meal-suggestion-ingredient-name">{ing.food_name}</span>
                  <div className="meal-suggestion-ingredient-weight-wrap">
                    <input
                      type="number"
                      className="meal-suggestion-ingredient-weight-input"
                      data-card-i={index}
                      data-ing-i={i}
                      min="0"
                      max="5000"
                      step="1"
                      inputMode="numeric"
                      value={card.edits[i] ?? String(Math.round(ing.weight_g))}
                      aria-label={mt("mealSuggester.weightAriaLabel", { name: ing.food_name })}
                      onChange={(e) => setWeight(index, i, e.target.value)}
                    />
                    <span className="meal-suggestion-ingredient-weight-unit" aria-hidden="true">
                      g
                    </span>
                  </div>
                </div>
                <div className="meal-suggestion-ingredient-macro-line">
                  <span className="m-cal" data-field="calories">{`${Math.round(row.calories)} ${abbr.cal}`}</span>
                  <span className="m-protein" data-field="protein">{`${row.protein}${abbr.p}`}</span>
                  <span className="m-carbs" data-field="carbs">{`${row.carbs}${abbr.c}`}</span>
                  <span className="m-fats" data-field="fats">{`${row.fats}${abbr.f}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </details>
      <details className="nutrient-detail meal-suggestion-nutrient-detail">
        <summary>
          <span>{t("nutrients.moreLabel")}</span>
          <Chevron />
        </summary>
        <div className="nutrient-detail-grid">
          <div className="nutrient-detail-item">
            <span className="nutrient-detail-label">{t("dashboard.fiber")}</span>
            <span className="nutrient-detail-value meal-suggestion-fiber-value" data-field="fiber">{`${totals.fiber}g`}</span>
          </div>
          <div className="nutrient-detail-item">
            <span className="nutrient-detail-label">{t("nutrients.sugar")}</span>
            <span className="nutrient-detail-value meal-suggestion-sugar-value" data-field="sugar">{`${totals.sugar}g`}</span>
          </div>
          <div className="nutrient-detail-item">
            <span className="nutrient-detail-label">{t("nutrients.sodium")}</span>
            <span className="nutrient-detail-value meal-suggestion-sodium-value" data-field="sodium">{`${Math.round(totals.sodium)}mg`}</span>
          </div>
        </div>
      </details>
      <button
        type="button"
        className={`btn btn-primary btn-sm meal-suggestion-log-btn${card.logged ? " meal-suggestion-logged" : ""}`}
        data-idx={index}
        disabled={card.logged}
        onClick={log}
      >
        {card.logged ? (
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        )}
        {` ${mt(card.logged ? "mealSuggester.loggedBtn" : "mealSuggester.logBtn")}`}
      </button>
    </div>
  );
}

export function MealSuggesterSheet() {
  const t = useT();
  const mt = useMT();
  const s = useSuggester();
  const r = s.remaining;
  const loading = s.status === "loading";

  return (
    <Sheet id="meal-suggester-sheet" open={s.open} onClose={closeSuggester} title={mt("mealSuggester.title")}>
      <p className="meal-suggester-section-label">{mt("mealSuggester.remainingHeading")}</p>
      <div className="meal-suggester-remaining-grid" id="meal-suggester-remaining">
        {(
          [
            ["msr-calories", r.remainingCalories, "calories", t("dashboard.macroAbbrCalories")],
            ["msr-protein", r.remainingProtein, "protein", t("dashboard.macroAbbrProtein")],
            ["msr-carbs", r.remainingCarbs, "carbs", t("dashboard.macroAbbrCarbs")],
            ["msr-fats", r.remainingFats, "fats", t("dashboard.macroAbbrFats")],
          ] as const
        ).map(([id, value, macro, label]) => (
          <div key={id} className={`meal-suggester-remaining-cell macro-${macro}`}>
            <span className="meal-suggester-remaining-value" id={id}>
              {Math.round(Math.max(0, value))}
            </span>
            <span className="meal-suggester-remaining-label">{label}</span>
          </div>
        ))}
      </div>

      <div className="meal-suggester-filter-panel">
        <p className="meal-suggester-section-label">{mt("mealSuggester.filtersSectionLabel")}</p>
        {/* biome-ignore lint/a11y/useSemanticElements: a group of toggles; a <fieldset> would bring a border the pill row is not styled for */}
        <div className="filter-pills" id="meal-suggester-filters" role="group" aria-label={mt("mealSuggester.filtersAriaLabel")}>
          {FILTERS.map((filter) => {
            const on = s.filters.has(filter);
            return (
              <button
                key={filter}
                type="button"
                className={`filter-pill${on ? " active" : ""}`}
                data-filter={filter}
                aria-pressed={on}
                onClick={() => toggleFilter(filter)}
              >
                <svg className="filter-pill-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  {FILTER_META[filter].icon}
                </svg>
                <span className="filter-pill-label">{translate(FILTER_META[filter].label)}</span>
                <span className="filter-pill-check" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary btn-block meal-suggester-cta"
        id="meal-suggester-get-btn"
        disabled={loading || s.coolingDown}
        onClick={() => fetchSuggestions()}
      >
        <span className="btn-spinner" id="meal-suggester-get-btn-spinner" hidden={!loading} aria-hidden="true" />
        <span id="meal-suggester-get-btn-label">{mt(loading ? "mealSuggester.loadingBtn" : "mealSuggester.getIdeasBtn")}</span>
      </button>

      {loading ? <Loading /> : null}
      <p className="meal-suggester-error" id="meal-suggester-error" hidden={s.status !== "error"}>
        {s.status === "error" ? s.error : ""}
      </p>
      <p className="meal-suggester-empty" id="meal-suggester-empty" hidden={!(s.status === "idle" || (s.status === "ready" && !s.cards.length))}>
        {s.status === "ready" ? mt("mealSuggester.noResults") : mt("mealSuggester.emptyHint")}
      </p>
      <div className="meal-suggestions-list" id="meal-suggestions-list">
        {s.cards.map((card, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one fetch's fixed list
          <SuggestionCard key={i} card={card} index={i} />
        ))}
      </div>

      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}
