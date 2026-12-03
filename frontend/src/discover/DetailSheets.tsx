// Discover's detail sheets (UPGRADE_PLAN.md Phase 3.3a-b; were
// openWorkoutPlanDetail(), openExerciseDetail() and openRecipeDetail() in
// js/discover.js and their markup in index.html). The plan and exercise
// sheets hand off to the Train tab's logger: an exercise from either opens
// today's session on that exercise. The recipe sheet logs the recipe, or
// opens cook mode on it.
import { useLayoutEffect, useRef, useState } from "react";
import { translateMuscle } from "../../js/exerciseI18n.js";
import { asImplicitIngredient, createIngredientsEditor } from "../../js/ingredientsList.js";
import { closeSheet } from "../../js/ui.js";
import { Sheet, SheetClose } from "../components/Sheet";
import { toast } from "../components/toast";
import { useLanguage, useT } from "../i18n";
import { openWorkoutDiary } from "../train/index";
import { DEFAULT_PLAN_ICON, DETAIL_IMAGE_WIDTH, iconKeyFor, wikimediaThumb } from "./art";
import { DetailHero } from "./DiscoverCard";
import { closeExercise, closePlan, closeRecipe, useDiscover } from "./discoverStore";
import { useDT } from "./i18n";
import { firstNumberFrom, tagLabel } from "./labels";
import { openCookMode, persistRecipeLog, type Portion } from "./recipes";

/** Hands off to the logger. The sheet is closed in place first, not on
 *  React's next render: closeSheet() releases the page's scroll lock, and
 *  when today's session already exists the logger takes that lock at once,
 *  so a close landing after it would leave the page scrolling under the
 *  logger. */
function logExercise(sheetId: string, name: string, reps: number | null, category: string | null) {
  closeSheet(sheetId);
  openWorkoutDiary(name, reps, category);
}

function Tags({ items, label }: { items: readonly string[]; label: (item: string) => string }) {
  return (
    <div className="discover-detail-tags">
      {items.map((item) => (
        <span key={item} className="discover-card-tag">
          {label(item)}
        </span>
      ))}
    </div>
  );
}

export function PlanDetailSheet() {
  const t = useT();
  const dt = useDT();
  const { plan, planOpen } = useDiscover();
  return (
    <Sheet
      id="workout-plan-detail-sheet"
      open={planOpen && Boolean(plan)}
      onClose={closePlan}
      title={plan?.name ?? ""}
      header={plan ? <DetailHero imageUrl={wikimediaThumb(plan.image_url, DETAIL_IMAGE_WIDTH)} iconKey={iconKeyFor(plan.icon)} /> : null}
    >
      {plan ? (
        <>
          <Tags items={plan.tags} label={tagLabel} />
          <div id="workout-plan-detail-days">
            {plan.days.map((day, d) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a plan's days are fixed and in order
              <div key={d} className="discover-plan-day">
                <div className="discover-plan-day-label">{day.label}</div>
                {day.exercises.map((ex, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a day may list the same exercise twice
                  <div key={i} className="discover-plan-exercise-row">
                    <div className="discover-plan-exercise-row-main">
                      <span className="discover-plan-exercise-name">{ex.name}</span>
                      <span className="discover-plan-exercise-scheme">{`${ex.sets} × ${ex.reps}`}</span>
                      <button
                        type="button"
                        className="discover-plan-exercise-log-btn"
                        aria-label={dt("discover.logExerciseAriaLabel", { name: ex.name })}
                        // Only the reps carry over: the logger logs one set at
                        // a time, so the plan's set count is the number of
                        // times the user taps "Add set".
                        onClick={() => logExercise("workout-plan-detail-sheet", ex.name, firstNumberFrom(ex.reps), null)}
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>
                    {ex.description ? <p className="discover-plan-exercise-howto">{ex.description}</p> : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

export function ExerciseDetailSheet() {
  const t = useT();
  const dt = useDT();
  const lang = useLanguage();
  const { exercise, exerciseOpen } = useDiscover();
  return (
    <Sheet
      id="exercise-detail-sheet"
      open={exerciseOpen && Boolean(exercise)}
      onClose={closeExercise}
      title={exercise?.name ?? ""}
      header={exercise ? <DetailHero imageUrl={wikimediaThumb(exercise.image_url, DETAIL_IMAGE_WIDTH)} iconKey={DEFAULT_PLAN_ICON} /> : null}
    >
      {exercise ? (
        <>
          <p className="settings-hint" id="exercise-detail-category">
            {exercise.category}
          </p>
          {/* Muscle names come from wger's free text, so they go through
              exerciseI18n.js's own dictionary; exercise names stay as they
              are (universal gym vocabulary). */}
          <Tags items={exercise.muscles} label={(muscle) => translateMuscle(muscle, lang)} />
          <Tags items={exercise.equipment} label={tagLabel} />
          {exercise.description ? <p className="discover-plan-exercise-howto">{exercise.description}</p> : null}
          <p className="discover-detail-attribution">{exercise.license_author ? dt("discover.exerciseAttribution", { author: exercise.license_author }) : ""}</p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            id="exercise-detail-log-btn"
            onClick={() => logExercise("exercise-detail-sheet", exercise.name, null, exercise.category || null)}
          >
            {dt("discover.addToLogBtn")}
          </button>
        </>
      ) : null}
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

type PortionEditor = { setIngredients: (rows: unknown[]) => void; getAggregate: () => Portion };

export function RecipeDetailSheet() {
  const t = useT();
  const dt = useDT();
  const { recipe, recipeOpen } = useDiscover();
  const [logging, setLogging] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const totalsRef = useRef<HTMLDivElement>(null);
  const editor = useRef<PortionEditor | null>(null);

  // The portion is the shared ingredient editor (ingredientsList.js, also
  // the scan and manual sheets'), seeded with one row: the whole recipe, one
  // serving. Its weight rescales the rest, so "I ate more than a serving" is
  // one edit. It owns the two containers' contents, which React leaves
  // alone (it renders no children into them). Re-seeded on every open, and
  // before paint, so a reopened sheet never shows the last portion.
  useLayoutEffect(() => {
    if (!recipeOpen || !recipe) return;
    if (!editor.current && listRef.current && totalsRef.current) {
      editor.current = createIngredientsEditor({ listEl: listRef.current, totalsEl: totalsRef.current, addBtnEl: null, onTotalsChange: null }) as PortionEditor;
    }
    editor.current?.setIngredients([asImplicitIngredient({ ...recipe, food_name: recipe.name })]);
  }, [recipeOpen, recipe]);

  const log = async () => {
    if (!recipe || !editor.current || logging) return;
    setLogging(true);
    try {
      await persistRecipeLog(recipe, editor.current.getAggregate());
      toast(dt("discover.recipeLogged"), { variant: "success" });
      closeRecipe();
    } catch (err) {
      toast((err instanceof Error && err.message) || dt("discover.recipeLogFailed"), { variant: "error" });
    } finally {
      setLogging(false);
    }
  };

  return (
    <Sheet
      id="recipe-detail-sheet"
      open={recipeOpen && Boolean(recipe)}
      onClose={closeRecipe}
      title={recipe?.name ?? ""}
      header={
        recipe ? (
          <DetailHero imageUrl={wikimediaThumb(recipe.image_url, DETAIL_IMAGE_WIDTH)} iconKey={iconKeyFor(recipe.icon)}>
            {recipe.tagline ? <p className="discover-detail-tagline">{recipe.tagline}</p> : null}
          </DetailHero>
        ) : null
      }
    >
      {recipe ? <Tags items={recipe.tags} label={tagLabel} /> : null}
      <p className="settings-hint discover-section-spaced">{dt("discover.portionHint")}</p>
      <div className="ingredients-totals" id="recipe-detail-totals" ref={totalsRef} />
      <div className="ingredients-editor">
        <div className="ingredients-list" id="recipe-detail-portion-list" ref={listRef} />
      </div>
      {recipe ? (
        <>
          <p className="settings-group-label discover-section-spaced">
            <span>{dt("discover.ingredientsLabel")}</span>
          </p>
          <ul className="discover-detail-list" id="recipe-detail-ingredients">
            {recipe.ingredients.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed lines, in order, possibly repeated
              <li key={i}>{line}</li>
            ))}
          </ul>
          <p className="settings-group-label discover-section-spaced">
            <span>{dt("discover.instructionsLabel")}</span>
          </p>
          <ol className="discover-detail-list discover-detail-list-numbered" id="recipe-detail-instructions">
            {recipe.instructions.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed steps, in order
              <li key={i}>{line}</li>
            ))}
          </ol>
          {/* Cook mode closes this sheet itself as it opens. */}
          <button type="button" className="btn btn-primary btn-block" id="recipe-detail-cook-btn" onClick={() => openCookMode(recipe)}>
            {dt("discover.cookModeBtn")}
          </button>
          <button type="button" className="btn btn-block discover-detail-log-btn" id="recipe-detail-log-btn" disabled={logging} onClick={() => void log()}>
            {logging ? dt("discover.loggingRecipe") : dt("discover.logRecipeBtn")}
          </button>
        </>
      ) : null}
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}
