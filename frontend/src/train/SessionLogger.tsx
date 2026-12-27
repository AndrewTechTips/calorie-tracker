// The full screen a workout is on: its sets while it is under way (or being
// changed), and what it came to once it is over (WorkoutReview.tsx).
//
// The page itself, the rows and the rest timer are workout.ts's; what is
// logged is read from the shared list of sessions.
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useFullscreenDialog } from "../components/dialogFocus";
import { CloseThinIcon, InfoIcon, PlusIcon } from "../components/icons";
import { useLanguage } from "../i18n";
import { CardioList } from "./CardioList";
import { exerciseNamed } from "./exercises/find";
import { groupsWorked, pastOf, type Sessions } from "./history";
import { hintOf, groupsTitle, gt, longDay, pastLine, say, shownName, titleOf, useGT } from "./i18n";
import { openInfo } from "./infoStore";
import { closeSession } from "./logger";
import { pickToAdd } from "./pickerStore";
import { WorkoutReview } from "./WorkoutReview";
import { deleteSession } from "./sessionActions";
import { elapsedSeconds, formatElapsed, formatRestClock, type LoggerSession, todayIso, underWay } from "./sessionModel";
import { findSession } from "./sessionsStore";
import { SetRows } from "./SetRows";
import { useSessions } from "./useSessions";
import {
  addExercises,
  addRow,
  addWeight,
  adjustRest,
  adviceFor,
  asksWeight,
  FEELS,
  type Feel,
  feel,
  feelOf,
  finishRestIfDue,
  finishWorkout,
  getWorkout,
  goTo,
  type Item,
  leaveOut,
  nextToDo,
  skipRest,
  stopEditing,
  useWorkout,
} from "./workout";

/** Draws the caller again once a second while `active`. */
function useSecondTick(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
}

/** From when it started, not counted, so a phone that was locked between two
 *  sets shows the right figure when it wakes. */
function Elapsed({ session }: { session: LoggerSession }) {
  useSecondTick(true);
  return <span className="gym-elapsed">{formatElapsed(elapsedSeconds(session, new Date()))}</span>;
}

const setsDone = (item: Item) => item.rows.filter((row) => row.setId).length;

/** One bar per exercise, filling as its sets are ticked. */
function Progress({ items, at }: { items: Item[]; at: number }) {
  const t = useGT();
  if (items.length < 2) return null;
  return (
    <nav className="gym-progress" aria-label={t("gym.progressAria")}>
      {items.map((item, i) => {
        const done = setsDone(item);
        const all = item.rows.length;
        return (
          <button
            key={item.key}
            type="button"
            aria-current={i === at ? "step" : undefined}
            data-full={done === all}
            aria-label={t("gym.doneOf", { name: shownName(item.name), done, all })}
            onClick={() => goTo(i)}
          >
            <i>
              <b style={{ transform: `scaleX(${all ? done / all : 0})` } as CSSProperties} />
            </i>
          </button>
        );
      })}
    </nav>
  );
}

function HowItFelt({ item }: { item: Item }) {
  const t = useGT();
  const said = feelOf(item);
  if (said === undefined) return null;
  return (
    <section className="gym-section">
      <h3 className="gym-label" id="gym-felt">
        {t("gym.howWas")}
      </h3>
      {/* biome-ignore lint/a11y/useSemanticElements: three buttons, any of which can be taken back */}
      <div className="gym-felt" role="group" aria-labelledby="gym-felt">
        {(Object.keys(FEELS) as Feel[]).map((how) => (
          <button key={how} type="button" className="gym-chip" aria-pressed={said === how} onClick={() => feel(item, how)}>
            {t(`gym.${how}`)}
          </button>
        ))}
      </div>
    </section>
  );
}

const addMore = () =>
  pickToAdd(
    getWorkout().items.map((item) => item.name),
    addExercises,
  );

function AddButton() {
  const t = useGT();
  return (
    <button type="button" className="gym-quiet-btn" id="gym-add" onClick={addMore}>
      <PlusIcon />
      {t("gym.addExercises")}
    </button>
  );
}

function Exercise({ item, at, session, editing }: { item: Item; at: number; session: LoggerSession; editing: boolean }) {
  const t = useGT();
  const sessions = useSessions() as Sessions;
  const { items, routine } = useWorkout();
  const name = shownName(item.name);
  const exercise = exerciseNamed(item.name);
  const past = pastOf(sessions, item.name, session)[0];
  const planned = routine.find((p) => p.exercise_name === item.name) ?? null;
  const next = nextToDo();
  const following = next === null ? null : items[next];
  const followingKind = following ? exerciseNamed(following.name) : null;
  return (
    <div className="gym-exercise">
      <div className="gym-exercise-head">
        <h3>{name}</h3>
        <button type="button" className="gym-info-btn" aria-label={t("gym.howAria", { name })} onClick={() => openInfo(item.name)}>
          <InfoIcon />
        </button>
      </div>
      {past ? <p className="gym-quiet">{pastLine(past, exercise?.unit ?? "kg", todayIso())}</p> : null}
      {editing ? null : <p className="gym-advice">{say(adviceFor(item, planned).say)}</p>}

      <SetRows item={item} at={at} />
      <div className="gym-row-of-two">
        <button type="button" className="gym-quiet-btn" id="gym-add-set" onClick={() => addRow(at)}>
          {t("gym.anotherSet")}
        </button>
        {exercise?.unit === "reps" && !asksWeight(item) ? (
          <button type="button" className="gym-quiet-btn" onClick={() => addWeight(at)}>
            {t("gym.withWeight")}
          </button>
        ) : null}
      </div>

      <HowItFelt item={item} />

      {following && next !== null ? (
        <section className="gym-section">
          <h3 className="gym-label">{t("gym.upNext")}</h3>
          <button type="button" className="gym-card" onClick={() => goTo(next)}>
            <span className="gym-row-text">
              <span className="gym-row-name">{shownName(following.name)}</span>
              {followingKind ? <span className="gym-row-about">{hintOf(followingKind)}</span> : null}
            </span>
          </button>
        </section>
      ) : null}
      <div className="gym-row-of-two">
        <AddButton />
        {setsDone(item) === 0 && items.length > 1 ? (
          <button type="button" className="gym-quiet-btn" onClick={() => leaveOut(at)}>
            {t("gym.leaveOut")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Once a second, not every frame: the figure changes that often, and the
 *  line's one-second transition makes up the rest. */
function RestTimer() {
  const t = useGT();
  const { rest } = useWorkout();
  useSecondTick(rest !== null);
  useEffect(() => {
    if (rest) finishRestIfDue();
  });
  if (!rest) return null;
  const left = Math.max(0, rest.endAt - Date.now());
  return (
    <div className="gym-rest" role="timer" aria-label={t("gym.rest")}>
      <i className="gym-rest-line" aria-hidden="true">
        <b style={{ transform: `scaleX(${Math.min(1, left / rest.totalMs)})` } as CSSProperties} />
      </i>
      <span className="gym-rest-time" id="gym-rest-time">
        {formatRestClock(Math.ceil(left / 1000))}
      </span>
      <span className="gym-rest-word">{t("gym.rest")}</span>
      <button type="button" className="gym-pill" aria-label={t("gym.restLess")} onClick={() => adjustRest(-15)}>
        −15
      </button>
      <button type="button" className="gym-pill" aria-label={t("gym.restMore")} onClick={() => adjustRest(15)}>
        +15
      </button>
      <button type="button" className="gym-pill gym-rest-done" onClick={skipRest}>
        {t("gym.restDone")}
      </button>
    </div>
  );
}

function Logging({ session }: { session: LoggerSession }) {
  const t = useGT();
  const { items, at, editing, finishing } = useWorkout();
  const body = useRef<HTMLDivElement>(null);
  const item = items[at];
  const key = item?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another exercise starts at its top
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [key]);

  const groups = groupsWorked(items.map((i) => ({ exercise_name: i.name, category: i.category })));
  const next = nextToDo();
  // While there are sets left here, the ticks are what stands out.
  const main = item && setsDone(item) < item.rows.length ? "btn gym-main-later btn-block" : "btn btn-primary btn-block";
  const finish = () => void finishWorkout();
  return (
    <>
      <header className="gym-head">
        <button type="button" className="fullscreen-view-close" id="gym-close" aria-label={t("gym.close")} onClick={closeSession}>
          <CloseThinIcon />
        </button>
        <div className="gym-head-text">
          <h2 id="gym-title">{session.name || (groups.length ? groupsTitle(groups) : gt("gym.workout"))}</h2>
          {session.session_date === todayIso() ? null : <p className="gym-quiet">{longDay(session.session_date)}</p>}
        </div>
        {editing ? null : <Elapsed session={session} />}
      </header>
      <Progress items={items} at={at} />

      <div className="fullscreen-view-body gym-body" ref={body}>
        {item ? (
          <Exercise key={item.key} item={item} at={at} session={session} editing={editing} />
        ) : (
          <div className="gym-empty">
            <p>{t("gym.nothingYet")}</p>
            <AddButton />
          </div>
        )}
        <CardioList />
        {session.sets?.length ? (
          <button type="button" className="gym-quiet-btn gym-remove" onClick={() => deleteSession(session.id)}>
            {t("gym.remove")}
          </button>
        ) : null}
      </div>

      <footer className="gym-foot">
        <RestTimer />
        {editing ? (
          <button type="button" className="btn btn-primary btn-block" id="gym-main" onClick={stopEditing}>
            {t("gym.doneEditing")}
          </button>
        ) : next === null ? (
          <button type="button" className={main} id="gym-main" disabled={finishing} onClick={finish}>
            {t("gym.finish")}
          </button>
        ) : (
          <>
            <button type="button" className={main} id="gym-main" onClick={() => goTo(next)}>
              {t("gym.nextExercise")}
            </button>
            <button type="button" className="gym-quiet-btn" id="gym-finish" disabled={finishing} onClick={finish}>
              {t("gym.finishHere")}
            </button>
          </>
        )}
      </footer>
    </>
  );
}

export function SessionLogger() {
  useLanguage();
  useSessions();
  const { sessionId, editing } = useWorkout();
  const session = findSession(sessionId) as LoggerSession | null;
  const view = useRef<HTMLDivElement>(null);
  useFullscreenDialog(view, session !== null, closeSession);
  return (
    <div id="workout-session-view" className="fullscreen-view gym-view" ref={view} role="dialog" aria-modal="true" aria-labelledby="gym-title" tabIndex={-1} hidden={!session}>
      {session ? editing || underWay(session) ? <Logging session={session} /> : <WorkoutReview key={session.id} session={session} title={titleOf(session)} /> : null}
    </div>
  );
}
