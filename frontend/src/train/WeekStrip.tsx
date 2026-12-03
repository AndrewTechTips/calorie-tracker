// The Train tab's "This week" row (UPGRADE_PLAN.md Phase 3.2d), rendered into
// #plan-week-strip. Same markup and classes as js/workouts/routines.js built.
//
// Each cell carries both halves of the week: the plan as its label, and
// whether the day was actually trained as its state. `trained` is read from
// the cached sessions, never from the plan, and follows every
// notifyTrainChanged(), so it is current the moment a set is logged.
import { getLocale } from "../../js/i18n.js";
import { state } from "../../js/workouts/workoutState.js";
import { useLanguage, useT } from "../i18n";
import { usePlan } from "./planActions";
import { trainedWeekdays, weekdayName } from "./planModel";
import { openDay, useRoutineSheets } from "./routineSheetsStore";
import { useTrainVersion } from "./useTrainVersion";
import { todayWeekday } from "./weeklyPlan";

const CHECK = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function WeekStrip() {
  const t = useT();
  useLanguage();
  useTrainVersion();
  const { plan } = usePlan();
  const { selected } = useRoutineSheets();
  const locale = getLocale();
  const today = todayWeekday();
  const trained = trainedWeekdays(state.sessions as { session_date: string }[], new Date());

  return (
    <>
      {Array.from({ length: 7 }, (_, weekday) => {
        const day = plan.find((d) => d.weekday === weekday);
        const done = trained.has(weekday);
        const classes = ["wd-week-day"];
        if (weekday === today) classes.push("wd-week-day-today");
        if (weekday === selected) classes.push("wd-week-day-selected");
        if (done) classes.push("wd-week-day-trained");
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays are the identity
          <button key={weekday} type="button" className={classes.join(" ")} data-weekday={weekday} onClick={() => openDay(weekday)}>
            <span className="wd-week-day-abbr">{weekdayName(weekday, locale, "short")}</span>
            <span className="wd-week-day-label">
              {day ? (
                day.routine_name
              ) : (
                <span className="wd-week-day-rest" role="img" aria-label={t("routines.restDay")}>
                  –
                </span>
              )}
            </span>
            {done ? (
              <span className="wd-week-day-check" role="img" aria-label={t("train.weekTrainedAria")}>
                {CHECK}
              </span>
            ) : day ? (
              <span className="wd-week-day-dot" />
            ) : null}
          </button>
        );
      })}
    </>
  );
}
