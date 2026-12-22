// Ready now and the recipe builder (UPGRADE_PLAN.md Phase 3.5b; were
// js/suggestions.js and app.js's recipe sheet over static markup). Same ids
// and classes.
import { useMemo, useRef, useState } from "react";
import { api } from "../api/api";
import { t as legacyT } from "../../js/i18n.js";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { canSaveRecipe, recipePayload, recipeTotals, servingsOf } from "./recipe";
import { EMPTY_TEXT, suggestFoods } from "./readyNow";
import type { SavedMeal } from "./pantryModel";
import { closeRecipe, pantryHooks, usePantry } from "./pantryStore";

/** How long a card takes to leave before the log lands (.ready-card's own
 *  transition, 0.22s, plus a margin; a backgrounded tab never fires
 *  transitionend, so this is a timer). */
const LEAVE_MS = 260;

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

const BookmarkIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

/** The user's own saved meals ranked against what is left today, as a
 *  horizontal strip under the heading. The whole card is the log button. */
export function ReadyNow() {
  const t = useT();
  const { ready } = usePantry();
  const { items, emptyReason } = useMemo(() => suggestFoods(ready.remaining, ready.savedMeals), [ready]);
  // The card fading out before its log re-ranks the strip; without this the
  // re-rank would pull it out from under the fade.
  const [leaving, setLeaving] = useState<string | null>(null);
  const busy = useRef(false);

  const log = async (id: string) => {
    if (busy.current) return;
    const meal = ready.savedMeals.find((m) => m.id === id);
    if (!meal) return;
    busy.current = true;
    vibrate(12);
    setLeaving(id);
    await new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
    // The real meal, not the per-serving view: logging scales a recipe itself.
    pantryHooks().logMeal(meal);
    setLeaving(null);
    busy.current = false;
  };

  const abbr = [t("dashboard.macroAbbrProtein"), t("dashboard.macroAbbrCarbs"), t("dashboard.macroAbbrFats")];
  const left = ready.remaining && ready.remaining.calories > 0 ? Math.round(ready.remaining.calories) : null;

  return (
    // Hidden only when all it could say is what the list below already says
    // ("nothing saved yet"); the other two empty reasons are news.
    <section className="ready-now" id="ready-now" hidden={!items.length && emptyReason === "noSavedMeals"}>
      <div className="ready-now-head">
        <h3 className="ready-now-title">{t("suggestions.readyNowTitle")}</h3>
        {/* Why these meals: the budget they are ranked against. Not once it
            is spent, where it would contradict the line below. */}
        <span className="ready-now-stat" id="suggestions-remaining-stat" hidden={left === null}>
          {left === null ? "" : t("suggestions.foodRemainingStat", { calories: left })}
        </span>
      </div>
      <ul id="suggestions-food-list" className="ready-now-strip">
        {items.map(({ meal, reason }) => (
          <li key={meal.id} className={`ready-card${leaving === meal.id ? " removing" : ""}`} data-id={meal.id}>
            <button
              type="button"
              className="ready-card-btn"
              data-action="log-suggested-food"
              aria-label={t("suggestions.logFoodBtn", { name: meal.name })}
              onClick={() => log(meal.id)}
            >
              <span className="ready-card-top">
                <span className="ready-card-cal">{Math.round(meal.calories)}</span>
                <span className="ready-card-unit">kcal</span>
                <span className="ready-card-bolt" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  </svg>
                </span>
              </span>
              <span className="ready-card-name">{meal.name}</span>
              <span className="ready-card-macros">{`${abbr[0]}${Math.round(meal.protein)} ${abbr[1]}${Math.round(meal.carbs)} ${abbr[2]}${Math.round(meal.fats)}`}</span>
              {/* Protein green when it closes a protein gap, calorie ember when
                  it simply fits: the colours those two numbers carry everywhere. */}
              <span className={`ready-card-reason${reason.key === "suggestions.reasonProtein" ? " is-protein" : ""}`}>
                {translate(reason.key, reason.vars)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="ready-now-empty" id="suggestions-food-empty" hidden={!!items.length}>
        <span className="empty-state-icon" aria-hidden="true">
          <BookmarkIcon />
        </span>
        <span id="suggestions-food-empty-text">{t(EMPTY_TEXT[emptyReason ?? "noSavedMeals"])}</span>
      </p>
    </section>
  );
}

/** The form, remounted on every open (keyed by the session), so each open
 *  starts empty. The old one kept the previous open's ticks on screen while
 *  counting none of them. */
function RecipeForm() {
  const t = useT();
  const { savedMeals } = usePantry();
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [name, setName] = useState("");
  const [servings, setServings] = useState("1");
  const [saving, setSaving] = useState(false);

  const selected = savedMeals.filter((m) => picked.has(m.id));
  const totals = recipeTotals(selected);
  const perServing = servingsOf(servings);
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = async () => {
    if (!canSaveRecipe(selected, name) || saving) return;
    setSaving(true);
    try {
      const created = (await api.saveMeal(recipePayload(selected, name, servings))) as SavedMeal;
      await pantryHooks().addSavedMeal(created);
      closeRecipe();
      showToast(t("recipe.savedToast"), "success");
    } catch (err) {
      showToast((err as Error).message || t("recipe.couldNotSave"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <p className="settings-hint">{t("recipe.hint")}</p>
      <ul id="recipe-ingredient-list" className="log-list recipe-ingredient-list">
        <li className="empty-state" id="recipe-ingredient-empty" hidden={savedMeals.length > 0}>
          <span className="empty-state-icon" aria-hidden="true">
            <BookmarkIcon />
          </span>
          <span>{t("recipe.noIngredients")}</span>
        </li>
        {savedMeals.map((meal) => (
          <li key={meal.id} className="recipe-ingredient-item log-item" data-id={meal.id}>
            <label className="recipe-ingredient-checkbox">
              <input type="checkbox" data-id={meal.id} aria-label={meal.name} checked={picked.has(meal.id)} onChange={(e) => toggle(meal.id, e.target.checked)} />
            </label>
            <div className="log-item-body">
              <div className="log-item-name">{meal.name}</div>
              <div className="log-item-meta">{`${Math.round(meal.weight_g)}g · ${Math.round(meal.calories)} kcal`}</div>
            </div>
          </li>
        ))}
      </ul>
      {/* The whole batch, the recipe's own figures; per serving is only a
          "what does one portion look like" aside. */}
      <div className="calculator-preview" id="recipe-preview" hidden={!selected.length}>
        <div className="calculator-preview-row">
          <span>{t("settings.calories")}</span>
          <span className="mono" id="recipe-preview-calories">
            {Math.round(totals.calories).toLocaleString()}
          </span>
        </div>
        <div className="calculator-preview-row">
          <span>{t("settings.protein")}</span>
          <span className="mono" id="recipe-preview-protein">{`${Math.round(totals.protein)} g`}</span>
        </div>
        <div className="calculator-preview-row">
          <span>{t("settings.carbs")}</span>
          <span className="mono" id="recipe-preview-carbs">{`${Math.round(totals.carbs)} g`}</span>
        </div>
        <div className="calculator-preview-row">
          <span>{t("settings.fats")}</span>
          <span className="mono" id="recipe-preview-fats">{`${Math.round(totals.fats)} g`}</span>
        </div>
        <div className="calculator-preview-row" id="recipe-preview-per-serving-row" hidden={perServing <= 1}>
          <span>{t("recipe.perServing")}</span>
          <span className="mono" id="recipe-preview-per-serving">
            {perServing > 1 ? `${Math.round(totals.calories / perServing)} kcal` : ""}
          </span>
        </div>
      </div>
      <form
        id="recipe-form"
        className="add-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field">
          <span>{t("recipe.nameLabel")}</span>
          <input type="text" id="recipe-name" maxLength={200} placeholder={t("recipe.namePlaceholder")} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t("recipe.servingsLabel")}</span>
          <input
            type="number"
            id="recipe-servings"
            min="1"
            max="100"
            step="1"
            inputMode="numeric"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary btn-block" id="recipe-save-btn" disabled={!canSaveRecipe(selected, name) || saving}>
          {t("recipe.saveBtn")}
        </button>
        <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
      </form>
    </>
  );
}

/** Two or more saved meals combined into one new saved meal. */
export function RecipeSheet() {
  const t = useT();
  const { recipeOpen, recipeSession } = usePantry();
  return (
    <Sheet id="recipe-sheet" open={recipeOpen} onClose={closeRecipe} title={t("recipe.title")}>
      <RecipeForm key={recipeSession} />
    </Sheet>
  );
}
