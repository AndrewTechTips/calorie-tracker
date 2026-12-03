// The workout-plan and exercise detail sheets (UPGRADE_PLAN.md Phase 3.3a;
// were openWorkoutPlanDetail() and openExerciseDetail() in js/discover.js and
// their markup in index.html). Both hand off to the Train tab's logger: an
// exercise from either opens today's session on that exercise.
import { translateMuscle } from "../../js/exerciseI18n.js";
import { closeSheet } from "../../js/ui.js";
import { Sheet, SheetClose } from "../components/Sheet";
import { useLanguage, useT } from "../i18n";
import { openWorkoutDiary } from "../train/index";
import { DEFAULT_PLAN_ICON, DETAIL_IMAGE_WIDTH, iconKeyFor, wikimediaThumb } from "./art";
import { DetailHero } from "./DiscoverCard";
import { closeExercise, closePlan, useDiscover } from "./discoverStore";
import { useDT } from "./i18n";
import { firstNumberFrom, tagLabel } from "./labels";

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
