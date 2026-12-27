// The session logger: the fullscreen surface a
// workout is logged on. Was index.html's #workout-session-view, driven by
// js/workouts/sessionView.js, setEntry.js, restTimer.js, stepper.js,
// rpeScale.js, ghostValues.js and oneRepMaxPanel.js. Same ids and classes,
// so style.css styles it unchanged, and backButton.js closes it through its
// .fullscreen-view-close like every other fullscreen view.
//
// Three regions: a header that never scrolls away (close, title, the elapsed
// clock, delete, the rest timer, the exercise rail), a body that does, and a
// pinned footer with the entry form and Finish. The two controls a lifter
// reaches for between sets are never something to scroll to.
//
// What it reads, it reads at render time from the cached sessions
// (src/train/sessionsStore.ts), re-rendering when they change: the set list, the rail's counts, the routine's
// checkmarks, the "last time" values, the 1RM card and the totals.
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFullscreenDialog } from "../components/dialogFocus";
import { drawTrendLine } from "../lib/charts";
import { translateExerciseName } from "./exerciseI18n";
import { oneRepMaxSeries } from "./oneRepMax";
import { vibrate } from "../lib/haptics";
import { useLanguage, useT } from "../i18n";
import { CardioList } from "./CardioList";
import { ExerciseSearch } from "./ExerciseSearch";
import { adjustRest, closeSession, type Exercise, finishRestIfDue, getLogger, selectExercise, showPicker, skipRest, subscribeLogger } from "./logger";
import { deleteSession, deleteSet, finishSession, submitSet } from "./sessionActions";
import {
  elapsedSeconds,
  formatElapsed,
  formatRestClock,
  type LoggedSet,
  type LoggerSession,
  lastSetFor,
  type PlannedExercise,
  railEntries,
  sameExercise,
  schemeSuffix,
  sessionMinutes,
  sessionVolume,
  setsFor,
  stepValue,
} from "./sessionModel";
import { allSetsFlat, findSession, getSessions } from "./sessionsStore";
import { useSessions } from "./useSessions";

export function useLogger() {
  return useSyncExternalStore(subscribeLogger, getLogger);
}

/** Re-renders the caller once a second while `active`. */
function useSecondTick(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
}

const TRASH = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const CHECK = (
  <svg className="wd-routine-chip-check" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------
/** Derived from started_at on every tick rather than counted, so a throttled
 *  background tab (a locked phone mid-set) is right again when it wakes. */
function Elapsed({ session }: { session: LoggerSession }) {
  useSecondTick(!session.ended_at);
  return (
    <span className="ws-elapsed mono" id="ws-elapsed" aria-live="off">
      {formatElapsed(elapsedSeconds(session, new Date()))}
    </span>
  );
}

/** Once a second, never per frame: the figure changes once a second, and the
 *  bar's 1 s linear transition (style.css) smooths it on the compositor. */
function RestTimer() {
  const t = useT();
  const { rest } = useLogger();
  useSecondTick(rest !== null);
  useEffect(() => {
    if (!rest) return;
    finishRestIfDue();
  });
  const remainingMs = rest ? rest.endAt - Date.now() : 0;
  return (
    <div className="wd-rest-timer glass-strong" id="wd-rest-timer" role="timer" aria-label={t("workoutDiary.restTimerAriaLabel")} hidden={!rest}>
      <span className="wd-rest-timer-time mono" id="wd-rest-timer-time">
        {formatRestClock(Math.max(0, Math.ceil(remainingMs / 1000)))}
      </span>
      <div className="wd-rest-timer-bar">
        <i id="wd-rest-timer-fill" style={{ transform: `scaleX(${rest ? Math.max(0, Math.min(1, remainingMs / rest.totalMs)) : 1})` }} />
      </div>
      <div className="wd-rest-timer-actions">
        <button type="button" className="wd-rest-timer-step" id="wd-rest-timer-minus" aria-label={t("workoutDiary.restTimerSubtractAriaLabel")} onClick={() => adjustRest(-15)}>
          −15
        </button>
        <button type="button" className="wd-rest-timer-step" id="wd-rest-timer-plus" aria-label={t("workoutDiary.restTimerAddAriaLabel")} onClick={() => adjustRest(15)}>
          +15
        </button>
        <button type="button" className="btn btn-primary wd-rest-timer-skip" id="wd-rest-timer-skip" onClick={skipRest}>
          {t("workoutDiary.restTimerSkip")}
        </button>
      </div>
    </div>
  );
}

/** Every exercise the session touches; tapping one switches to it. Taps, not
 *  a swipe: the tab swipe already owns horizontal drags at this width. */
function ExerciseRail({ session, routine, exercise }: { session: LoggerSession; routine: PlannedExercise[]; exercise: Exercise | null }) {
  const t = useT();
  const lang = useLanguage();
  const railRef = useRef<HTMLDivElement>(null);
  const entries = railEntries(session, routine, exercise);
  const activeName = exercise?.name ?? "";

  // Keep the current exercise in view: past four or so it can sit off-screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the selection moves
  useEffect(() => {
    railRef.current?.querySelector(".ws-rail-chip-active")?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [activeName]);

  return (
    <div className="ws-rail" id="ws-rail" role="tablist" aria-label={t("workoutSession.railAria")} ref={railRef}>
      {entries.map((entry) => {
        const active = sameExercise(entry.name, activeName) && activeName.trim() !== "";
        const classes = ["ws-rail-chip"];
        if (active) classes.push("ws-rail-chip-active");
        if (entry.sets > 0) classes.push("ws-rail-chip-done");
        return (
          <button key={entry.name.trim().toLowerCase()} type="button" className={classes.join(" ")} role="tab" aria-selected={active} onClick={() => selectExercise(entry.name, entry.category)}>
            <span className="ws-rail-chip-name">{translateExerciseName(entry.name, lang)}</span>
            {entry.sets > 0 ? <span className="ws-rail-chip-count mono">{entry.sets}</span> : null}
          </button>
        );
      })}
      <button type="button" className="ws-rail-chip ws-rail-chip-add" aria-label={t("workoutSession.addExerciseAria")} onClick={showPicker}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
function Summary({ session }: { session: LoggerSession }) {
  const t = useT();
  const minutes = sessionMinutes(session);
  return (
    <>
      <div className="analytics-stat-row wd-summary-stat-row">
        <div className="analytics-stat wd-summary-stat" data-stat="volume">
          <span className="wd-stat-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 10v4M2.5 9v6M7 8v8M17 8v8M19.5 9v6M21.5 10v4M7 12h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="analytics-stat-label">{t("workoutDiary.summaryVolume")}</span>
          <span className="analytics-stat-value mono" id="wd-summary-volume">{`${Math.round(sessionVolume(session))} kg`}</span>
        </div>
        <div className="analytics-stat wd-summary-stat" data-stat="calories">
          <span className="wd-stat-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 2.5c1.3 3.6-2.6 5.4-2.6 9a2.6 2.6 0 005.2 0c0-1.1-.4-1.8-.9-2.5.4 1.4-.9 2-1.6 1.2 1-2 .1-4.7-1.1-6.7z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M8 13.5a4 4 0 108 0c0 3-1.2 4-1.2 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="analytics-stat-label">{t("workoutDiary.summaryCalories")}</span>
          <span className="analytics-stat-value mono" id="wd-summary-calories">
            {session.calories_burned ? `${Math.round(session.calories_burned)} kcal` : "—"}
          </span>
        </div>
        <div className="analytics-stat wd-summary-stat" data-stat="duration">
          <span className="wd-stat-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.3" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 7.3V12l3.1 1.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="analytics-stat-label">{t("workoutDiary.summaryDuration")}</span>
          <span className="analytics-stat-value mono" id="wd-summary-duration">
            {minutes === null ? "—" : `${minutes} min`}
          </span>
        </div>
      </div>
      {/* The burn is NET of resting metabolism; a smaller number with no
          explanation is just a smaller number. */}
      <p className="wd-summary-basis">{t("workoutDiary.burnBasisNote")}</p>
    </>
  );
}

/** A routine-started session's exercises as chips, checked once logged.
 *  Nothing at all on a free session. */
function RoutineSuggestions({ session, routine }: { session: LoggerSession; routine: PlannedExercise[] }) {
  const lang = useLanguage();
  const logged = new Set((session.sets || []).map((s) => s.exercise_name.toLowerCase()));
  return (
    <div className="wd-routine-suggestions" id="wd-routine-suggestions" hidden={!routine.length}>
      {routine.map((ex) => {
        const done = logged.has(ex.exercise_name.toLowerCase());
        return (
          <button
            key={ex.exercise_name.toLowerCase()}
            type="button"
            className={done ? "wd-routine-chip wd-routine-chip-done" : "wd-routine-chip"}
            onClick={() => selectExercise(ex.exercise_name, ex.category || null)}
          >
            {done ? CHECK : null}
            <span>{`${translateExerciseName(ex.exercise_name, lang)}${schemeSuffix(ex)}`}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Estimated 1RM: one best estimate per session, hidden until the exercise
 *  has a set inside the estimator's honest rep range. The trophy shines on a
 *  new record (celebrations.ts::celebratePr). */
function OneRepMaxCard({ exerciseName }: { exerciseName: string }) {
  const t = useT();
  const chartRef = useRef<SVGSVGElement>(null);
  const series = oneRepMaxSeries(getSessions(), exerciseName) as { date: string; est: number }[];
  const drawn = series.length >= 2;
  useLayoutEffect(() => {
    if (drawn && chartRef.current) drawTrendLine(chartRef.current, series, "est");
  });
  return (
    <div className="wd-onerm-card" id="wd-onerm-card" hidden={!series.length}>
      <div className="wd-onerm-header">
        <span className="wd-onerm-label">{t("workoutDiary.oneRmLabel")}</span>
        <span className="wd-onerm-badge" id="wd-onerm-pr-badge" aria-hidden="true">
          🏆
        </span>
      </div>
      <span className="wd-onerm-value mono" id="wd-onerm-value">
        {series.length ? `${Math.max(...series.map((p) => p.est))} kg` : "—"}
      </span>
      {/* `hidden` is not in React's SVG prop types, but it is an attribute
          every element has, and style.css hides [hidden] charts. */}
      <svg className="onerm-chart" id="wd-onerm-chart" viewBox="0 0 200 48" {...({ hidden: !drawn } as object)} ref={chartRef} aria-hidden="true" />
    </div>
  );
}

function SetList({ session, exerciseName }: { session: LoggerSession; exerciseName: string }) {
  const t = useT();
  return (
    <div className="wd-set-list" id="wd-set-list">
      {setsFor(session, exerciseName).map((set: LoggedSet) => (
        <div key={set.id} className="wd-set-row">
          <span className="wd-set-row-index mono">#{set.set_number}</span>
          <span className="wd-set-row-detail mono">{`${set.weight_kg > 0 ? `${set.weight_kg}kg × ` : ""}${set.reps}`}</span>
          <span className="wd-set-row-rpe mono">{set.rpe ? `RPE ${set.rpe}` : ""}</span>
          <button type="button" className="wd-set-row-delete" aria-label={t("workoutDiary.deleteSetAriaLabel")} data-set-id={set.id} onClick={() => deleteSet(set.id)}>
            {TRASH}
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Footer: the entry form
// ---------------------------------------------------------------------------
interface StepperProps {
  id: string;
  label: string;
  step: number;
  min: number;
  max: number;
  inputStep: string;
  inputMode: "decimal" | "numeric";
  value: string;
  placeholder: string;
  downAria: string;
  upAria: string;
  onChange: (value: string) => void;
}

/** ± around a typeable field. A 44 px target hit with a thumb is the common
 *  entry ("same again", "one less"); the keyboard is for a big jump. A tap
 *  at a bound does nothing and does not buzz, which is how a thumb knows. */
function Stepper(p: StepperProps) {
  const tap = (direction: 1 | -1) => {
    const next = stepValue(p.value, p.placeholder, p.step, direction, { min: p.min, max: p.max });
    if (next === null) return;
    vibrate(8);
    p.onChange(next);
  };
  return (
    <div className="wd-set-entry-field">
      <label htmlFor={p.id}>{p.label}</label>
      <div className="wd-stepper" data-step={p.step}>
        <button type="button" className="wd-stepper-btn" data-dir="-1" data-target={p.id} aria-label={p.downAria} onClick={() => tap(-1)}>
          −
        </button>
        <input
          type="number"
          id={p.id}
          min={p.min}
          max={p.max}
          step={p.inputStep}
          inputMode={p.inputMode}
          required
          value={p.value}
          placeholder={p.placeholder}
          onChange={(e) => p.onChange(e.target.value)}
        />
        <button type="button" className="wd-stepper-btn" data-dir="1" data-target={p.id} aria-label={p.upAria} onClick={() => tap(1)}>
          +
        </button>
      </div>
    </div>
  );
}

/** Keyed by the selection, so a newly picked exercise starts empty. After a
 *  set, weight and reps stay (the next straight set is one tap) and only the
 *  RPE clears, since effort differs set to set. */
function SetEntryForm({ exerciseName, prefillReps }: { exerciseName: string; prefillReps: number | null }) {
  const t = useT();
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState(prefillReps ? String(prefillReps) : "");
  const [rpe, setRpe] = useState<number | null>(null);
  const last = lastSetFor(allSetsFlat() as LoggedSet[], exerciseName);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const repCount = Number(reps);
    if (!repCount) return;
    setRpe(null);
    void submitSet({ weightKg: weight === "" ? 0 : Number(weight), reps: repCount, rpe });
  };

  return (
    <form className="wd-set-entry" id="wd-set-entry-form" onSubmit={submit}>
      <div className="wd-set-entry-row">
        <Stepper
          id="wd-set-weight"
          label={t("workoutDiary.weightLabel")}
          step={2.5}
          min={0}
          max={500}
          inputStep="0.5"
          inputMode="decimal"
          value={weight}
          placeholder={last ? String(last.weight_kg) : ""}
          downAria={t("workoutDiary.weightDownAria")}
          upAria={t("workoutDiary.weightUpAria")}
          onChange={setWeight}
        />
        <Stepper
          id="wd-set-reps"
          label={t("workoutDiary.repsLabel")}
          step={1}
          min={1}
          max={200}
          inputStep="1"
          inputMode="numeric"
          value={reps}
          placeholder={last ? String(last.reps) : ""}
          downAria={t("workoutDiary.repsDownAria")}
          upAria={t("workoutDiary.repsUpAria")}
          onChange={setReps}
        />
      </div>
      {/* The placeholder vanishes as soon as a field holds a value, so "last
          time" is also spelled out where it stays legible. */}
      <p className="wd-ghost-hint mono" id="wd-ghost-hint" hidden={!last}>
        {last
          ? last.weight_kg > 0
            ? t("workoutDiary.lastSetHint", { weight: last.weight_kg, reps: last.reps })
            : t("workoutDiary.lastSetHintBodyweight", { reps: last.reps })
          : ""}
      </p>
      <div className="wd-set-entry-field">
        <span className="wd-rpe-label" id="wd-rpe-label">
          {t("rpe.label")}
        </span>
        <div className="rpe-scale" id="wd-rpe-scale" role="radiogroup" aria-labelledby="wd-rpe-label">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            // biome-ignore lint/a11y/useSemanticElements: a 1-10 segmented scale, styled as one bar
            <button
              key={n}
              type="button"
              className={rpe === n ? "rpe-scale-btn wd-rpe-active" : "rpe-scale-btn"}
              data-rpe={n}
              role="radio"
              aria-checked={rpe === n}
              onClick={() => setRpe((current) => (current === n ? null : n))}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="wd-rpe-hint">{t("rpe.hint")}</p>
      </div>
      <button type="submit" className="btn btn-primary btn-block">
        {t("workoutDiary.addSetBtn")}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------
export function SessionLogger() {
  const t = useT();
  useLanguage();
  useSessions();
  const { sessionId, exercise, routine, selection, pickerOpens, prefillReps } = useLogger();
  const session = sessionId ? (findSession(sessionId) as LoggerSession | null) : null;
  const lang = useLanguage();
  const view = useRef<HTMLDivElement>(null);
  useFullscreenDialog(view, !!session, closeSession);

  return (
    <div
      id="workout-session-view"
      className="fullscreen-view ws-view"
      ref={view}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wd-active-session-title"
      tabIndex={-1}
      hidden={!session}
    >
      {session ? (
        <>
          <header className="ws-header glass-strong">
            <div className="ws-header-row">
              <button type="button" className="fullscreen-view-close" id="ws-close-btn" aria-label={t("workoutSession.closeAria")} onClick={closeSession}>
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
              <div className="ws-header-titles">
                <h2 id="wd-active-session-title">{session.name || t("workoutDiary.sessionUntitled")}</h2>
                <Elapsed session={session} />
              </div>
              <button type="button" className="ws-header-icon-btn" id="wd-delete-session-btn" aria-label={t("workoutDiary.deleteSessionAriaLabel")} onClick={() => deleteSession(session.id)}>
                {TRASH}
              </button>
            </div>
            <RestTimer />
            <ExerciseRail session={session} routine={routine} exercise={exercise} />
          </header>

          <div className="ws-body" id="ws-body">
            <Summary session={session} />
            <div id="wd-exercise-picker" hidden={exercise !== null}>
              <RoutineSuggestions session={session} routine={routine} />
              {exercise === null ? (
                <ExerciseSearch
                  key={pickerOpens}
                  inputId="wd-exercise-search-input"
                  resultsId="wd-exercise-search-results"
                  label={t("workoutDiary.exerciseLabel")}
                  onSelect={selectExercise}
                  autoFocus
                />
              ) : null}
            </div>
            <div id="wd-current-exercise-panel" hidden={exercise === null}>
              {exercise ? (
                <>
                  <div className="wd-current-exercise">
                    <span className="wd-current-exercise-name" id="wd-current-exercise-name">
                      {translateExerciseName(exercise.name, lang)}
                    </span>
                  </div>
                  <OneRepMaxCard exerciseName={exercise.name} />
                  <SetList session={session} exerciseName={exercise.name} />
                </>
              ) : null}
            </div>
            <div id="wd-cardio-root">
              <CardioList />
            </div>
          </div>

          <footer className="ws-footer glass-strong">
            <div id="ws-entry" hidden={exercise === null}>
              {exercise ? <SetEntryForm key={selection} exerciseName={exercise.name} prefillReps={prefillReps} /> : null}
            </div>
            <button type="button" className="btn btn-ghost-sm btn-block ws-finish-btn" id="wd-finish-session-btn" onClick={() => void finishSession()}>
              {t("workoutDiary.finishBtn")}
            </button>
          </footer>
        </>
      ) : null}
    </div>
  );
}
