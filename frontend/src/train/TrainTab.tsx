// The Train tab (was js/workouts/trainView.js and
// the tab's markup in index.html), mounted into #train-root. Same ids and
// classes as before, so style.css styles it unchanged.
//
// Four zones, in the order a lifter needs them:
//   1. TODAY      the hero. Four states, one primary button, one tap to train.
//   2. THIS WEEK  seven cells (WeekStrip.tsx).
//   3. COVERAGE   the muscle map (MuscleMap.tsx).
//   4. RECENT     the last few sessions; the month calendar is behind a button.
//
// It owns no state. The sessions come from the query cache (useSessions), the
// plan from weeklyPlan.ts, and every action is one that already existed.
import { countedExercises, countedSets } from "../i18n/counted";
import { useSyncExternalStore } from "react";
import { translateExerciseName } from "./exerciseI18n";
import { getLocale } from "../i18n/runtime";
import { useLanguage, useT } from "../i18n";
import { openWorkoutDiary, startFreeSession, startRoutineToday, subscribeTrainOpens, trainOpens } from "./index";
import { openSession } from "./logger";
import { openCardio, openRoutines } from "./mount";
import { MuscleMap } from "./MuscleMap";
import { usePlan } from "./planActions";
import { newestFirst, parseIsoDate, sessionVolume, todayIso, todayState } from "./sessionModel";
import type { StoredSession } from "./sessionsStore";
import { useSessions } from "./useSessions";
import { WeekStrip } from "./WeekStrip";
import { getTodayPlan, type PlanDay } from "./weeklyPlan";

/** How many of a routine's exercises the Today card names before "+N more".
 *  Four fits one line at phone width without wrapping into the button. */
export const TODAY_EXERCISE_PREVIEW = 4;
/** A glance surface, not an archive: the archive is the Calendar button. */
export const RECENT_SESSION_LIMIT = 6;

const kcal = (value: number | null | undefined) => (value ? `${Math.round(value)} kcal` : "");

function ExerciseChips({ plan }: { plan: PlanDay | null }) {
  const t = useT();
  const lang = useLanguage();
  const exercises = plan?.exercises || [];
  const shown = exercises.slice(0, TODAY_EXERCISE_PREVIEW);
  const rest = exercises.length - shown.length;
  return (
    <div className="train-today-exercises" id="train-today-exercises" hidden={!shown.length}>
      {shown.map((ex, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a routine may list the same exercise twice
        <span key={i} className="train-today-chip">
          {translateExerciseName(ex.exercise_name, lang)}
        </span>
      ))}
      {rest > 0 ? <span className="train-today-chip train-today-chip-more">{t("train.moreExercises", { count: rest })}</span> : null}
    </div>
  );
}

function Stats({ session }: { session: StoredSession | null }) {
  const t = useT();
  return (
    <div className="train-today-stats" id="train-today-stats" hidden={!session}>
      <div className="train-today-stat">
        <span className="train-today-stat-label">{t("workoutDiary.summaryVolume")}</span>
        <span className="train-today-stat-value mono" id="train-today-volume">
          {session ? `${Math.round(sessionVolume(session))} kg` : ""}
        </span>
      </div>
      <div className="train-today-stat">
        <span className="train-today-stat-label">{t("train.statSets")}</span>
        <span className="train-today-stat-value mono" id="train-today-sets">
          {session ? String((session.sets || []).length) : ""}
        </span>
      </div>
      <div className="train-today-stat">
        <span className="train-today-stat-label">{t("workoutDiary.summaryCalories")}</span>
        <span className="train-today-stat-value mono" id="train-today-calories">
          {session ? kcal(session.calories_burned) || "—" : ""}
        </span>
      </div>
    </div>
  );
}

function TodayCard({ sessions }: { sessions: StoredSession[] }) {
  const t = useT();
  useLanguage();
  usePlan(); // re-render when the plan changes; the day's plan is read below
  const plan = getTodayPlan();
  const today = todayIso();
  const state = todayState(
    sessions.filter((s) => s.session_date === today),
    Boolean(plan),
  );

  let badge: { text: string; tone: string } | null = null;
  let title: string;
  let sub: string;
  let primary: { label: string; run: () => void };
  let chipsFor: PlanDay | null = null;
  let stats: StoredSession | null = null;
  // Cardio stays offered in every state: a bike finisher after the last set
  // attaches to the same session, and a rest day can still have a ride.
  let freeSession = false;

  switch (state.kind) {
    case "progress":
      badge = { text: t("train.badgeInProgress"), tone: "progress" };
      title = state.session.name || plan?.routine_name || t("train.inProgressTitle");
      sub = t("train.inProgressSub");
      chipsFor = plan;
      stats = state.session;
      primary = { label: t("train.continueBtn"), run: () => openSession(state.session.id) };
      break;
    case "done":
      badge = { text: t("train.badgeDone"), tone: "done" };
      title = state.session.name || t("train.doneTitle");
      sub = t("train.doneSub");
      stats = state.session;
      // Two sessions in a day is normal (a morning lift, an evening ride).
      primary = { label: t("train.addAnotherBtn"), run: startFreeSession };
      break;
    case "planned": {
      const day = plan as PlanDay;
      title = day.routine_name;
      sub = t("train.plannedSub", { count: countedExercises(day.exercises.length) });
      chipsFor = day;
      primary = { label: t("train.startRoutineBtn", { name: day.routine_name }), run: () => startRoutineToday(day) };
      // The plan is a suggestion the user wrote, not a gate.
      freeSession = true;
      break;
    }
    default:
      // Not framed as a failure: the copy invites a session.
      title = t("train.noPlanTitle");
      sub = t("train.noPlanSub");
      primary = { label: t("train.startBtn"), run: startFreeSession };
  }

  return (
    <section className="train-today glass-strong wk-hero" id="train-today" data-accent="workout">
      <div className="train-today-head">
        <span className="train-today-eyebrow mono" id="train-today-eyebrow">
          {parseIsoDate(today).toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })}
        </span>
        <span className="train-today-badge" id="train-today-badge" hidden={!badge} data-tone={badge?.tone}>
          {badge?.text}
        </span>
      </div>
      <h3 className="train-today-title" id="train-today-title">
        {title}
      </h3>
      <p className="train-today-sub" id="train-today-sub">
        {sub}
      </p>
      <ExerciseChips plan={chipsFor} />
      <Stats session={stats} />
      <button type="button" className="btn btn-primary btn-block train-today-primary" id="train-today-primary" onClick={primary.run}>
        {primary.label}
      </button>
      <div className="train-today-actions">
        <button type="button" className="btn btn-ghost-sm train-today-secondary" id="train-today-secondary" hidden={!freeSession} onClick={startFreeSession}>
          {t("train.freeSessionBtn")}
        </button>
        <button type="button" className="btn btn-ghost-sm train-today-cardio" id="train-today-cardio" onClick={() => openCardio()}>
          {t("train.cardioBtn")}
        </button>
      </div>
    </section>
  );
}

function Recent({ sessions }: { sessions: StoredSession[] }) {
  const t = useT();
  useLanguage();
  const locale = getLocale();
  const recent = newestFirst(sessions).slice(0, RECENT_SESSION_LIMIT);
  return (
    <section className="train-recent-section">
      <p className="progress-group-label">
        <span>{t("train.recentLabel")}</span>
      </p>
      {recent.length ? null : (
        <p className="empty-state" id="train-recent-empty">
          <span className="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 12h16M4 9v6M7 8v8M17 8v8M20 9v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <span>{t("train.recentEmpty")}</span>
        </p>
      )}
      <ul className="log-list" id="train-recent-list">
        {recent.map((s) => {
          const sets = countedSets((s.sets || []).length);
          const date = parseIsoDate(s.session_date).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
          const meta = s.calories_burned ? `${sets} · ${Math.round(s.calories_burned)} kcal` : sets;
          return (
            // Every .log-item list in the app opens on a row tap the same way.
            // biome-ignore lint/a11y/useKeyWithClickEvents: parity with every other .log-item list
            <li key={s.id} className="log-item" data-id={s.id} onClick={() => openSession(s.id)}>
              <div className="log-item-body">
                <button type="button" className="log-item-name row-open">
                  {s.name || t("workoutDiary.sessionUntitled")}
                </button>
                <div className="log-item-meta">{`${date} · ${meta}`}</div>
              </div>
              <div className="log-item-cal">{kcal(s.calories_burned)}</div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TrainTab() {
  const t = useT();
  useLanguage();
  useSyncExternalStore(subscribeTrainOpens, trainOpens);
  const sessions = useSessions();
  return (
    <>
      <div className="section-heading">
        <div className="section-heading-title">
          <h2>{t("train.heading")}</h2>
        </div>
        <div className="section-heading-actions">
          <button type="button" className="section-action-btn" id="train-routines-btn" onClick={openRoutines}>
            {t("train.routinesBtn")}
          </button>
          {/* The month calendar survives, one tap away: it answers "what did
              I do in March", a real question, just not the one this tab
              opens on. */}
          <button type="button" className="section-action-btn" id="train-history-btn" onClick={() => openWorkoutDiary()}>
            {t("train.calendarBtn")}
          </button>
        </div>
      </div>

      <TodayCard sessions={sessions} />

      <section className="train-week-section">
        <p className="progress-group-label">
          <span>{t("train.thisWeekLabel")}</span>
        </p>
        <div className="wd-week-strip train-week-strip" id="plan-week-strip">
          <WeekStrip />
        </div>
      </section>

      {/* Coverage: the drawing is decorative, the legend under it is the
          control (see MuscleMap.tsx). */}
      <section className="train-muscle-section wk-card" id="train-muscle-map">
        <div className="wk-card-head">
          <p className="wk-card-label">
            <span>{t("muscleMap.label")}</span>
          </p>
          <span className="wk-card-note mono">{t("muscleMap.window")}</span>
        </div>
        <div id="muscle-map-root">
          <MuscleMap />
        </div>
      </section>

      <Recent sessions={sessions} />
    </>
  );
}
