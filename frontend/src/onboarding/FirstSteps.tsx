// The dashboard's "Your first week" card for a new account: the day's goal, one
// tap away, ticked off by what the user does rather than by tapping the row.
// Which goals, and when: firstStepsModel.ts.
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { components } from "../api/schema";
import { useChunkT } from "../i18n";
import { useBootData } from "../react/island";
import { fireConfetti } from "../lib/confetti";
import { localDateStr } from "../lib/dates";
import { vibrate } from "../lib/haptics";
import { getView, subscribeView } from "../shell/views";
import { FIRST_STEPS, type FirstStep, firstStepsOn, hideFirstSteps, listedSteps, nextStep, provenSteps } from "./firstStepsModel";
import "./onboarding.css";

type Schemas = components["schemas"];

export interface FirstStepsProps {
  userId: string;
  actions: Record<FirstStep, () => void>;
  /** The user tapped Hide (not the automatic close once all are done):
   *  the host offers an undo. */
  onHidden?: () => void;
  /** After it hides itself: the host unmounts. */
  onClosed: () => void;
}

const ALL_DONE_LINGER_MS = 4200;
// Fade, then fold away: the dashboard below slides up instead of jumping.
const COLLAPSE_MS = 560;

/** True once Ollie's sheet has been opened while this card is mounted. */
function useCoachOpened(): boolean {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const sheet = document.getElementById("ai-coach-sheet");
    if (!sheet) return;
    const check = () => {
      if (!sheet.hidden) setOpened(true);
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
    return () => observer.disconnect();
  }, []);
  return opened;
}

function MiniRing({ done }: { done: number }) {
  const r = 10;
  const c = 2 * Math.PI * r;
  const gap = 2.4;
  const segment = c / FIRST_STEPS.length - gap;
  return (
    <svg className="fs-ring" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      {FIRST_STEPS.map((step, i) => (
        <circle
          key={step}
          className={i < done ? "fs-ring-seg is-hot" : "fs-ring-seg"}
          cx="14"
          cy="14"
          r={r}
          strokeDasharray={`${segment} ${c}`}
          transform={`rotate(${-90 + (i * 360) / FIRST_STEPS.length + ((gap / 2) / c) * 360} 14 14)`}
        />
      ))}
    </svg>
  );
}

export function FirstSteps({ userId, actions, onHidden, onClosed }: FirstStepsProps) {
  const t = useChunkT("onboarding");
  const titleId = useId();
  const logs = useBootData<Schemas["DailyLogResponse"][]>("logs");
  const water = useBootData<Schemas["WaterSummaryResponse"]>("water");
  const savedMeals = useBootData<Schemas["SavedMealResponse"][]>("savedMeals");
  const today = useBootData<Schemas["DayStateResponse"]>("dayState")?.date ?? localDateStr();
  const coachOpened = useCoachOpened();
  const view = useSyncExternalStore(subscribeView, getView);
  const [record, setRecord] = useState(() => firstStepsOn(userId, today));
  const { done } = record;
  const card = useRef<HTMLElement>(null);
  const [closing, setClosing] = useState(false);

  // Fold what the data now proves into the stored record.
  useEffect(() => {
    const proven = provenSteps({
      logCount: logs?.length ?? 0,
      waterMl: water?.total_ml ?? 0,
      savedMealCount: savedMeals?.length ?? 0,
    });
    if (coachOpened) proven.push("ollie");
    if (view === "progress" || view === "discover" || view === "train") proven.push(view);
    setRecord(firstStepsOn(userId, today, proven));
  }, [userId, today, logs, water, savedMeals, coachOpened, view]);

  const allDone = done.length === FIRST_STEPS.length;
  const close = () => {
    hideFirstSteps(userId);
    setClosing(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only writes storage and state
  useEffect(() => {
    // The last one may be a visit to another screen: it waits for them here.
    if (!allDone || view !== "dashboard") return;
    fireConfetti(card.current);
    vibrate([12, 60, 18]);
    const timer = window.setTimeout(close, ALL_DONE_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [allDone, view]);
  useEffect(() => {
    if (!closing) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(onClosed, reduced ? 0 : COLLAPSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing, onClosed]);

  if (!t) return null;
  const listed = listedSteps(record);
  const next = nextStep(record);
  const doneForToday = !allDone && next && listed.every((step) => done.includes(step));

  return (
    <div className={closing ? "fs-fold is-closing" : "fs-fold"}>
    <section className="fs glass" ref={card} aria-labelledby={titleId}>
      <div className="fs-head">
        <MiniRing done={done.length} />
        <div className="fs-heading">
          <h2 className="fs-title" id={titleId}>
            {t("firstSteps.title")}
          </h2>
          <span className="fs-count">{t("firstSteps.count", { done: done.length, total: FIRST_STEPS.length })}</span>
        </div>
        <button
          type="button"
          className="fs-hide"
          onClick={() => {
            close();
            onHidden?.();
          }}
        >
          {t("firstSteps.hide")}
        </button>
      </div>
      {allDone ? (
        <p className="fs-all-done" role="status">
          {t("firstSteps.allDone")}
        </p>
      ) : doneForToday ? (
        <p className="fs-all-done" role="status">
          {t("firstSteps.tomorrow", { item: t(`firstSteps.${next}`) })}
        </p>
      ) : (
        <ul className="fs-list">
          {listed.map((step) => {
            const isDone = done.includes(step);
            const label = t(`firstSteps.${step}`);
            return (
              <li key={step}>
                <button
                  type="button"
                  className={isDone ? "fs-item is-done" : "fs-item"}
                  aria-label={isDone ? t("firstSteps.doneAria", { item: label }) : undefined}
                  onClick={() => actions[step]()}
                >
                  <span className="fs-check" aria-hidden="true" />
                  <span className="fs-label">{label}</span>
                  <svg className="fs-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
    </div>
  );
}
