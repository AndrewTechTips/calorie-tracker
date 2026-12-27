// Discover's detail sheets. The plan and exercise sheets hand off to the Train
// tab: a day of a plan is started or kept as a routine, an exercise opens
// today's workout on it. The recipe sheet logs the recipe, or opens cook mode.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { closeSheet } from "../components/sheets";
import { Sheet, SheetClose } from "../components/Sheet";
import { toast } from "../components/toast";
import { useLanguage, useT } from "../i18n";
import { IngredientRows, IngredientTotals } from "../log/IngredientsView";
import { asImplicitIngredient, createIngredientsModel } from "../log/ingredientsModel";
import { openWorkoutDiary, startRoutineToday } from "../train/index";
import { saveRoutine, usePlan } from "../train/planActions";
import { loadRoutines } from "../train/weeklyPlan";
import { DEFAULT_PLAN_ICON, DETAIL_IMAGE_WIDTH, iconKeyFor, wikimediaThumb } from "./art";
import { DetailHero } from "./DiscoverCard";
import { closeExercise, closePlan, closeRecipe, openCook, useDiscover } from "./discoverStore";
import { useDT } from "./i18n";
import { dayName, firstNumberFrom, schemeLabel, tagLabel } from "./labels";
import { translateMuscle } from "./muscles";
import { persistRecipeLog, type Portion } from "./recipes";

/** Hands off to the logger. The sheet is closed in place first, not on
 *  React's next render: closeSheet() releases the page's scroll lock, and
 *  when today's session already exists the logger takes that lock at once,
 *  so a close landing after it would leave the page scrolling under the
 *  logger. */
function logExercise(name: string, category: string | null) {
  closeSheet("exercise-detail-sheet");
  openWorkoutDiary(name, null, category);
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

type Plan = NonNullable<ReturnType<typeof useDiscover>["plan"]>;
type Day = Plan["days"][number];

/** The names as the workout screens say them. The list behind them comes only
 *  once a plan is opened; until then they stand as they came. */
function useExerciseNames(wanted: boolean): (name: string) => string {
  const lang = useLanguage();
  const [find, setFind] = useState<typeof import("../train/exercises/find") | null>(null);
  useEffect(() => {
    if (wanted) import("../train/exercises/find").then(setFind, () => {});
  }, [wanted]);
  return (name) => find?.nameOf(name, lang) ?? name;
}

/** A day of the plan, ready to be done now or kept for later. */
function PlanDay({ plan, day, nameOf }: { plan: Plan; day: Day; nameOf: (name: string) => string }) {
  const dt = useDT();
  const { routines } = usePlan();
  const [busy, setBusy] = useState(false);
  const name = dayName(plan.name, day.label);
  const kept = routines.some((r) => r.name === name);
  const exercises = day.exercises.map((ex) => ({ exercise_name: ex.name, category: null, target_sets: ex.sets, target_reps: firstNumberFrom(ex.reps) }));
  return (
    <div className="discover-plan-day">
      <div className="discover-plan-day-label">{day.label}</div>
      {day.exercises.map((ex, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a day may list the same exercise twice
        <div key={i} className="discover-plan-exercise-row">
          <div className="discover-plan-exercise-row-main">
            <span className="discover-plan-exercise-name">{nameOf(ex.name)}</span>
            <span className="discover-plan-exercise-scheme">{schemeLabel(ex.sets, ex.reps)}</span>
          </div>
          {ex.description ? <p className="discover-plan-exercise-howto">{ex.description}</p> : null}
        </div>
      ))}
      <div className="discover-plan-day-actions">
        <button
          type="button"
          className="btn btn-sm discover-plan-day-start"
          aria-label={dt("discover.startDayAria", { name: day.label })}
          onClick={() => {
            closeSheet("workout-plan-detail-sheet");
            startRoutineToday({ exercises }, name);
          }}
        >
          {dt("discover.startDayBtn")}
        </button>
        <button
          type="button"
          className="btn btn-ghost-sm"
          aria-label={kept ? undefined : dt("discover.keepDayAria", { name: day.label })}
          disabled={kept || busy}
          onClick={async () => {
            setBusy(true);
            await saveRoutine(null, { name, exercises });
            setBusy(false);
          }}
        >
          {dt(kept ? "discover.dayKept" : "discover.keepDayBtn")}
        </button>
      </div>
    </div>
  );
}

export function PlanDetailSheet() {
  const t = useT();
  const { plan, planOpen } = useDiscover();
  const open = planOpen && Boolean(plan);
  const nameOf = useExerciseNames(open);
  useEffect(() => {
    if (open) void loadRoutines(); // which days are kept already
  }, [open]);
  return (
    <Sheet
      id="workout-plan-detail-sheet"
      open={open}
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
              <PlanDay key={d} plan={plan} day={day} nameOf={nameOf} />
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
          {/* The muscles come from wger as free text (muscles.ts). */}
          <Tags items={exercise.muscles} label={(muscle) => translateMuscle(muscle, lang)} />
          <Tags items={exercise.equipment} label={tagLabel} />
          {exercise.description ? <p className="discover-plan-exercise-howto">{exercise.description}</p> : null}
          <p className="discover-detail-attribution">{exercise.license_author ? dt("discover.exerciseAttribution", { author: exercise.license_author }) : ""}</p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            id="exercise-detail-log-btn"
            onClick={() => logExercise(exercise.name, exercise.category || null)}
          >
            {dt("discover.addToLogBtn")}
          </button>
        </>
      ) : null}
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

export function RecipeDetailSheet() {
  const t = useT();
  const dt = useDT();
  const { recipe, recipeOpen } = useDiscover();
  const [logging, setLogging] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const getList = useCallback(() => listRef.current, []);
  const [portion] = useState(createIngredientsModel);

  // The portion is the shared ingredient editor (src/log/, also the scan and
  // manual sheets'), seeded with one row: the whole recipe, one serving. Its
  // weight rescales the rest, so "I ate more than a serving" is one edit.
  // Re-seeded on every open, and before paint, so a reopened sheet never
  // shows the last portion.
  useLayoutEffect(() => {
    if (!recipeOpen || !recipe) return;
    portion.setIngredients([asImplicitIngredient({ ...recipe, food_name: recipe.name })]);
  }, [recipeOpen, recipe, portion]);

  const log = async () => {
    if (!recipe || logging) return;
    setLogging(true);
    try {
      await persistRecipeLog(recipe, portion.getAggregate() satisfies Portion);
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
      <div className="ingredients-totals" id="recipe-detail-totals">
        <IngredientTotals model={portion} />
      </div>
      <div className="ingredients-editor">
        <div className="ingredients-list" id="recipe-detail-portion-list" ref={listRef}>
          <IngredientRows model={portion} container={getList} />
        </div>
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
          <button type="button" className="btn btn-primary btn-block" id="recipe-detail-cook-btn" onClick={() => openCook(recipe)}>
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
