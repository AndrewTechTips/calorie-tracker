// The Train tab: what to do today, the week, what it covered, and the last few
// workouts. The month calendar and the routines are a button away.
//
// It owns no data. The sessions come from the query cache (useSessions), the
// plan from weeklyPlan.ts.
import { useState, useSyncExternalStore } from "react";
import { DumbbellIcon } from "../components/icons";
import { useLanguage, useT } from "../i18n";
import { countedExercises, countedSets } from "../i18n/counted";
import { getLocale } from "../i18n/runtime";
import { vibrate } from "../lib/haptics";
import { GROUPS, type Group } from "./exercises/catalogue";
import { keyOf } from "./exercises/find";
import { daysBetween, exercisesOf, loadOfSession, minutesOf } from "./history";
import { capital, countedMinutes, groupName, longDay, number, schemeOf, shownName, titleOf, useGT, weekday, wordFor } from "./i18n";
import { chooseExercises, openWorkoutDiary, startAgain, startRoutineToday, subscribeTrainOpens, trainOpens } from "./index";
import { openSession } from "./logger";
import { MuscleMap } from "./MuscleMap";
import { openCardio, openRoutines } from "./mount";
import { usePlan } from "./planActions";
import { type LoggerSession, newestFirst, parseIsoDate, todayIso, underWay } from "./sessionModel";
import type { StoredSession } from "./sessionsStore";
import { useSessions } from "./useSessions";
import { WeekStrip } from "./WeekStrip";
import { getTodayPlan, type PlanDay } from "./weeklyPlan";
import { isPlanned, usePlannedChange } from "./workout";

type Session = StoredSession & LoggerSession;

/** How many of a routine's exercises the card names before "+N more". */
const NAMED = 4;
export const RECENT_SHOWN = 6;
/** How many earlier workouts are offered again. */
const AGAIN_SHOWN = 2;

function Names({ exercises }: { exercises: PlanDay["exercises"] }) {
  const t = useT();
  const more = exercises.length - NAMED;
  return (
    <ul className="gym-names">
      {exercises.slice(0, NAMED).map((ex, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a routine may list the same exercise twice
        <li key={i}>
          <span>{shownName(ex.exercise_name)}</span>
          {schemeOf(ex) ? <span className="gym-scheme">{schemeOf(ex)}</span> : null}
        </li>
      ))}
      {more > 0 ? <li>{t("train.moreExercises", { count: more })}</li> : null}
    </ul>
  );
}

/** The muscle groups, one or more of them, and the way to their exercises. */
function Ask({ title, quiet }: { title: "gym.askTitle" | "gym.askElse" | "gym.askMore"; quiet?: boolean }) {
  const t = useGT();
  const [groups, setGroups] = useState<Group[]>([]);
  const Title = quiet ? "h4" : "h3";
  return (
    <div className={quiet ? "gym-ask gym-ask-quiet" : "gym-ask"}>
      <Title className="gym-plate-title">{t(title)}</Title>
      {quiet ? null : <p className="gym-quiet">{t("gym.askSub")}</p>}
      <div className="gym-chips">
        {GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            className="gym-chip"
            aria-pressed={groups.includes(g)}
            onClick={() => {
              vibrate(8);
              // In the order they are listed, however they were tapped.
              setGroups((now) => GROUPS.filter((x) => (x === g ? !now.includes(g) : now.includes(x))));
            }}
          >
            {groupName(g)}
          </button>
        ))}
      </div>
      <button type="button" className={quiet ? "btn btn-ghost-sm btn-block" : "btn btn-primary btn-block"} id="train-see-exercises" onClick={() => chooseExercises(groups)}>
        {t("gym.seeExercises")}
      </button>
    </div>
  );
}

function Totals({ session }: { session: Session }) {
  const t = useGT();
  const sets = session.sets?.length ?? 0;
  const load = Math.round(loadOfSession(session));
  const minutes = minutesOf(session);
  const totals: [number, string][] = [
    [sets, wordFor(sets, "gym.totalSet", "gym.totalSets")],
    [load, t("gym.totalKg")],
    ...(minutes ? [[minutes, wordFor(minutes, "gym.minute", "gym.minutes")] as [number, string]] : []),
  ];
  return (
    <dl className="gym-totals">
      {totals
        .filter(([n]) => n > 0)
        .map(([n, word]) => (
          <div key={word}>
            <dd>{number(n)}</dd>
            <dt>{word}</dt>
          </div>
        ))}
    </dl>
  );
}

/** Under way: today's or last night's, with something in it. Cardio alone is
 *  an open session too, but nobody is in the middle of it. */
function current(sessions: Session[], today: string): Session | null {
  return newestFirst(sessions).find((s) => daysBetween(s.session_date, today) <= 1 && underWay(s) && (Boolean(s.sets?.length) || isPlanned(s.id))) ?? null;
}

function TodayCard({ sessions, running }: { sessions: Session[]; running: Session | null }) {
  const t = useT();
  const gt = useGT();
  usePlan(); // drawn again when the plan changes; the day's plan is read below
  const today = todayIso();
  const plan: PlanDay | null = getTodayPlan();
  const done = newestFirst(sessions.filter((s) => s.session_date === today && s.sets?.length))[0];

  if (running) {
    const sets = running.sets?.length ?? 0;
    return (
      <section className="gym-plate" id="train-today" data-state="progress">
        <h3 className="gym-plate-title">{sets ? titleOf(running) : t("train.inProgressTitle")}</h3>
        <p className="gym-quiet">{sets ? gt("gym.doneSoFar", { sets: countedSets(sets) }) : t("train.inProgressSub")}</p>
        <button type="button" className="btn btn-primary btn-block" id="train-today-primary" onClick={() => openSession(running.id)}>
          {t("train.continueBtn")}
        </button>
      </section>
    );
  }
  if (done) {
    return (
      <section className="gym-plate" id="train-today" data-state="done">
        <h3 className="gym-plate-title">{gt("gym.bravo")}</h3>
        <p className="gym-quiet">{titleOf(done)}</p>
        <Totals session={done} />
        <button type="button" className="gym-quiet-btn gym-plate-link" id="train-today-primary" onClick={() => openSession(done.id)}>
          {gt("gym.seeIt")}
        </button>
        <Ask title="gym.askMore" quiet />
      </section>
    );
  }
  if (plan) {
    return (
      <section className="gym-plate" id="train-today" data-state="planned">
        <h3 className="gym-plate-title">{plan.routine_name}</h3>
        <p className="gym-quiet">{t("train.plannedSub", { count: countedExercises(plan.exercises.length) })}</p>
        <Names exercises={plan.exercises} />
        <button type="button" className="btn btn-primary btn-block" id="train-today-primary" onClick={() => startRoutineToday(plan, plan.routine_name)}>
          {t("train.startBtn")}
        </button>
        <Ask title="gym.askElse" quiet />
      </section>
    );
  }
  return (
    <section className="gym-plate" id="train-today" data-state="free">
      <Ask title="gym.askTitle" />
    </section>
  );
}

/** "joi, 5 exerciții, 52 de minute" */
function about(session: Session, today: string): string {
  const days = daysBetween(session.session_date, today);
  const day = days > 0 && days < 7 ? weekday(session.session_date) : parseIsoDate(session.session_date).toLocaleDateString(getLocale(), { day: "numeric", month: "long" });
  const minutes = minutesOf(session);
  return [day, countedExercises(exercisesOf(session).length), minutes === null ? null : countedMinutes(minutes)].filter(Boolean).join(", ");
}

/** The last different workouts, not two of the same. */
function worthRepeating(sessions: Session[]): Session[] {
  const seen = new Set<string>();
  const found: Session[] = [];
  for (const s of newestFirst(sessions)) {
    const what = [...new Set(s.sets?.map((x) => keyOf(x.exercise_name)))].sort().join("|");
    if (!what || seen.has(what)) continue;
    seen.add(what);
    found.push(s);
    if (found.length === AGAIN_SHOWN) break;
  }
  return found;
}

function Again({ sessions, running }: { sessions: Session[]; running: boolean }) {
  const t = useGT();
  const today = todayIso();
  const earlier = running ? [] : worthRepeating(sessions.filter((s) => s.session_date < today));
  if (!earlier.length) return null;
  return (
    <section className="gym-section">
      <h3 className="gym-label">{t("gym.orRepeat")}</h3>
      {earlier.map((s) => (
        <button key={s.id} type="button" className="gym-card" aria-label={t("gym.repeatAria", { name: `${titleOf(s)}, ${about(s, today)}` })} onClick={() => startAgain(s)}>
          <span className="gym-row-text">
            <span className="gym-row-name">{titleOf(s)}</span>
            <span className="gym-row-about">{about(s, today)}</span>
          </span>
          <span className="gym-pill">{t("gym.repeat")}</span>
        </button>
      ))}
    </section>
  );
}

function Cardio() {
  const t = useGT();
  return (
    <section className="gym-section">
      <button type="button" className="gym-card" id="train-today-cardio" onClick={() => openCardio()}>
        <span className="gym-row-text">
          <span className="gym-row-name">{t("gym.cardio")}</span>
          <span className="gym-row-about">{t("gym.cardioSub")}</span>
        </span>
        <span className="gym-pill">{t("gym.add")}</span>
      </button>
    </section>
  );
}

function Recent({ sessions }: { sessions: Session[] }) {
  const t = useT();
  const gt = useGT();
  const recent = newestFirst(sessions)
    .filter((s) => s.sets?.length || (s as { cardio?: unknown[] }).cardio?.length)
    .slice(0, RECENT_SHOWN);
  return (
    <section className="gym-section train-recent-section">
      <h3 className="gym-label">{t("train.recentLabel")}</h3>
      {recent.length ? null : (
        <p className="empty-state" id="train-recent-empty">
          <span className="empty-state-icon" aria-hidden="true">
            <DumbbellIcon />
          </span>
          <span>{gt("gym.recentEmpty")}</span>
        </p>
      )}
      <ul className="log-list" id="train-recent-list">
        {recent.map((s) => (
          // Every .log-item list in the app opens on a row tap the same way.
          // biome-ignore lint/a11y/useKeyWithClickEvents: parity with every other .log-item list
          <li key={s.id} className="log-item" data-id={s.id} onClick={() => openSession(s.id)}>
            <div className="log-item-body">
              <button type="button" className="log-item-name row-open">
                {titleOf(s)}
              </button>
              <div className="log-item-meta">{[capital(longDay(s.session_date)), s.sets?.length ? countedSets(s.sets.length) : null].filter(Boolean).join(", ")}</div>
            </div>
            <div className="log-item-cal">{s.calories_burned ? `${Math.round(s.calories_burned)} kcal` : ""}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TrainTab() {
  const t = useT();
  useLanguage();
  useSyncExternalStore(subscribeTrainOpens, trainOpens);
  usePlannedChange();
  const sessions = useSessions() as Session[];
  const running = current(sessions, todayIso());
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
          <button type="button" className="section-action-btn" id="train-history-btn" onClick={() => openWorkoutDiary()}>
            {t("train.calendarBtn")}
          </button>
        </div>
      </div>

      <TodayCard sessions={sessions} running={running} />
      <Again sessions={sessions} running={running !== null} />
      <Cardio />

      <section className="gym-section train-week-section">
        <h3 className="gym-label">{t("train.thisWeekLabel")}</h3>
        <div className="wd-week-strip train-week-strip" id="plan-week-strip">
          <WeekStrip />
        </div>
      </section>

      {/* The drawing is decorative; the legend under it is the control
          (MuscleMap.tsx). */}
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
