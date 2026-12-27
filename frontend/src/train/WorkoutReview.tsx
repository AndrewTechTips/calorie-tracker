// A workout that is over: what went better, what was done, and what to try
// next time. Never a mark, and never what went worse (review.ts).
import { useEffect, useRef, useState } from "react";
import { CloseThinIcon, RiseIcon } from "../components/icons";
import { fireConfetti } from "../lib/confetti";
import { CardioList } from "./CardioList";
import { exerciseNamed, keyOf } from "./exercises/find";
import { exercisesOf, loadOfSession, minutesOf, type Sessions } from "./history";
import { countedMinutes, countedSets, longDay, number, say, setsInWords, shownName, useGT, wordFor } from "./i18n";
import { startAgain } from "./index";
import { openInfo } from "./infoStore";
import { closeSession } from "./logger";
import { saveRoutine, usePlan } from "./planActions";
import { type Better, forNextTime, isFirstEver, whatWentBetter } from "./review";
import { deleteSession } from "./sessionActions";
import type { LoggerSession } from "./sessionModel";
import { useSessions } from "./useSessions";
import { loadRoutines } from "./weeklyPlan";
import { editWorkout, useWorkout } from "./workout";

const HEADLINE = { session: "gym.bravo", volume: "gym.bravoVolume", coverage: "gym.bravoCoverage", routine: "gym.bravoRoutine" } as const;

function Lines({ list, icon }: { list: Better[]; icon?: boolean }) {
  return (
    <ul className="gym-better">
      {list.map(({ name, say: line }) => (
        <li key={name}>
          {icon ? <RiseIcon /> : null}
          <div>
            <b>{shownName(name)}</b>
            <span>{say(line)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Total({ n, word }: { n: number; word: string }) {
  return (
    <div>
      <dd>{number(Math.round(n))}</dd>
      <dt>{word}</dt>
    </div>
  );
}

/** Keeps the exercises as a routine, unless one like it is there already. */
function Keep({ session, title }: { session: LoggerSession; title: string }) {
  const t = useGT();
  const { routines } = usePlan();
  const [busy, setBusy] = useState(false);
  useEffect(() => void loadRoutines(), []);
  const done = exercisesOf(session);
  if (!done.length) return null;
  const alike = (names: string[]) => [...new Set(names.map(keyOf))].sort().join("|");
  const mine = alike(done.map((d) => d.name));
  const kept = routines.some((r) => alike(r.exercises.map((e) => e.exercise_name)) === mine);
  const keep = async () => {
    setBusy(true);
    await saveRoutine(null, {
      name: title,
      exercises: done.map((d) => ({ exercise_name: d.name, category: d.category, target_sets: Math.min(20, d.sets.length), target_reps: Math.max(...d.sets.map((s) => s.reps)) })),
    });
    setBusy(false);
  };
  return (
    <button type="button" className="gym-quiet-btn" id="gym-keep" disabled={kept || busy} onClick={() => void keep()}>
      {t(kept ? "gym.kept" : "gym.keep")}
    </button>
  );
}

export function WorkoutReview({ session, title }: { session: LoggerSession; title: string }) {
  const t = useGT();
  const sessions = useSessions() as Sessions;
  const { finished } = useWorkout();
  const heading = useRef<HTMLHeadingElement>(null);
  const sets = session.sets ?? [];
  const done = exercisesOf(session);
  const better = whatWentBetter(session, sessions);
  const next = finished ? forNextTime(session) : [];
  const minutes = minutesOf(session);
  const load = loadOfSession(session);
  const reps = sets.reduce((n, s) => n + (exerciseNamed(s.exercise_name)?.unit === "time" ? 0 : s.reps), 0);
  const day = longDay(session.session_date);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it is finished
  useEffect(() => {
    if (!finished) return;
    heading.current?.focus({ preventScroll: true }); // read out, and the button that was pressed is gone
    if (session.sets?.length) fireConfetti(heading.current);
  }, [finished]);

  const about = [finished ? title : day, minutes === null ? null : countedMinutes(minutes)].filter(Boolean).join(", ");
  return (
    <>
      <header className="gym-head">
        <button type="button" className="fullscreen-view-close" id="gym-close" aria-label={t("gym.close")} onClick={closeSession}>
          <CloseThinIcon />
        </button>
      </header>
      <div className="fullscreen-view-body gym-body">
        <section className="gym-plate gym-over">
          <h2 id="gym-title" ref={heading} tabIndex={-1}>
            {finished ? t(HEADLINE[finished]) : title}
          </h2>
          <p className="gym-quiet">{about}</p>
          {better.length ? (
            <Lines list={better} icon />
          ) : sets.length && isFirstEver(session, sessions) ? (
            <p className="gym-over-line">
              <b>{t("gym.firstEver")}</b>
              <span>{t("gym.firstEverSub")}</span>
            </p>
          ) : sets.length && finished ? (
            <p className="gym-over-line">
              <b>{t("gym.showedUp")}</b>
              <span>{t("gym.showedUpSub", { sets: countedSets(sets.length) })}</span>
            </p>
          ) : null}
          <dl className="gym-totals">
            {sets.length ? <Total n={sets.length} word={wordFor(sets.length, "gym.totalSet", "gym.totalSets")} /> : null}
            {load > 0 ? (
              <Total n={load} word={t("gym.totalKg")} />
            ) : reps ? (
              <Total n={reps} word={wordFor(reps, "gym.rep", "gym.reps")} />
            ) : null}
            {session.calories_burned ? <Total n={session.calories_burned} word={t("gym.totalKcal")} /> : null}
          </dl>
          {session.calories_burned ? <p className="gym-note">{t("gym.kcalNote")}</p> : null}
        </section>

        {next.length ? (
          <section className="gym-section">
            <h3 className="gym-label">{t("gym.nextTimeTitle")}</h3>
            <Lines list={next} />
          </section>
        ) : null}

        {done.length ? (
          <section className="gym-section">
            <h3 className="gym-label">{t("gym.whatYouDid")}</h3>
            <ul className="gym-did">
              {done.map((d) => (
                <li key={keyOf(d.name)}>
                  <button type="button" onClick={() => openInfo(d.name)}>
                    <b>{shownName(d.name)}</b>
                    <span>{setsInWords(d.sets, exerciseNamed(d.name)?.unit ?? "kg")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <CardioList />

        <div className="gym-over-more">
          {sets.length ? (
            <button type="button" className="gym-quiet-btn" id="gym-change" onClick={editWorkout}>
              {t("gym.change")}
            </button>
          ) : null}
          <button type="button" className="gym-quiet-btn gym-remove" id="gym-remove" onClick={() => deleteSession(session.id)}>
            {t("gym.remove")}
          </button>
        </div>
      </div>
      <footer className="gym-foot">
        {finished || !done.length ? (
          <button type="button" className="btn btn-primary btn-block" id="gym-main" onClick={closeSession}>
            {t("gym.ok")}
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-block" id="gym-main" onClick={() => startAgain(session)}>
            {t("gym.again")}
          </button>
        )}
        <Keep session={session} title={title} />
      </footer>
    </>
  );
}
