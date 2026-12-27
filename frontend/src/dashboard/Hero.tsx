// The top of the dashboard: the calorie ring
// and the macros, Ollie's status line, and End day with its recap. What they
// show is day.ts.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { computeDailyTotals, computeMacroContributions } from "../lib/nutritionMath";
import { useNow } from "../shell/useNow";
import { getHeader } from "../shell/whoIsIn";
import { animateNumber } from "../components/motion";
import { showToast } from "../components/toast";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { type CalorieStatus, getCalorieStatus } from "./calorieStatus";
import { type Good, todayDone, tomorrow } from "./closing";
import {
  BONUS_MACROS,
  type Day,
  type DayTargets,
  type DayTotals,
  dayHost,
  getDay,
  isRingPaceEnabled,
  MACROS,
  type Macro,
  macroState,
  paceTick,
  RING_CIRCUMFERENCE,
  RING_RADIUS,
  ringFor,
  subscribeDay,
} from "./day";
import { vibrate } from "../lib/haptics";
import { OllieSays } from "./OllieSays";
import { StatusIcon } from "./StatusIcon";
import { getWater, subscribeWater } from "./water";
import { getLocale } from "../i18n/runtime";

const NO_TARGETS: DayTargets = { daily_calories: 0, daily_protein: 0, daily_carbs: 0, daily_fats: 0, daily_fiber: 0 };
const useDay = () => useSyncExternalStore(subscribeDay, getDay);

export function Hero() {
  const day = useDay();
  const targets = day.targets ?? NO_TARGETS;
  const totals = useMemo(() => computeDailyTotals(day.logs) as DayTotals, [day.logs]);
  const status = document.getElementById("status-root");
  const endDay = document.getElementById("end-day-root");
  return (
    <>
      <section className="gauge-cluster glass-strong">
        <CalorieRing calories={totals.calories} target={targets.daily_calories} />
        <Macros totals={totals} targets={targets} logs={day.logs} />
      </section>
      {status ? createPortal(<StatusLine day={day} totals={totals} />, status) : null}
      {endDay ? createPortal(<EndDay day={day} totals={totals} />, endDay) : null}
    </>
  );
}

// ------------------------------------------------------------------ the ring
function CalorieRing({ calories, target }: { calories: number; target: number }) {
  const t = useT();
  const ring = ringFor(calories, target);
  // Counts to the new figure; its text is animateNumber's from then on.
  useEffect(() => animateNumber("cal-remaining", ring.figure), [ring.figure]);
  return (
    <button
      type="button"
      className={ring.over ? "ring-wrap over-target" : "ring-wrap"}
      id="ring-wrap"
      title={t("dashboard.changeTargets")}
      onClick={() => {
        vibrate(8);
        dayHost.openTargets();
      }}
    >
      <svg className="ring ring-cal" viewBox="0 0 200 200" aria-hidden="true">
        <circle className="ring-track" cx="100" cy="100" r={RING_RADIUS} />
        <circle
          className="ring-fill"
          id="ring-calories"
          cx="100"
          cy="100"
          r={RING_RADIUS}
          style={{
            strokeDasharray: RING_CIRCUMFERENCE,
            strokeDashoffset: ring.offset,
            stroke: ring.over ? "var(--c-danger)" : "var(--c-calories)",
          }}
        />
        {/* The svg is turned a quarter so twelve o'clock is the start; the
            tick turns with it. */}
        {isRingPaceEnabled() ? <line className="ring-pace-marker" id="ring-pace-marker" {...paceTick(new Date())} /> : null}
      </svg>
      <span className="ring-center">
        <span className="ring-value mono" id="cal-remaining">
          0
        </span>
        <span className="ring-label" id="ring-label">
          {t(ring.over ? "dashboard.kcalOver" : "dashboard.kcalLeft")}
        </span>
        <span className="ring-sub mono" id="cal-consumed-of-target">
          {Math.round(calories)} / {Math.round(target)} kcal
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- the macros
const DETAIL_ROWS = 6;

/** The four in two columns, one of them open at a time: its foods take the
 *  whole width under its pair (style.css places them). */
function Macros({ totals, targets, logs }: { totals: DayTotals; targets: DayTargets; logs: Day["logs"] }) {
  const [open, setOpen] = useState<Macro | null>(null);
  return (
    <div className="macro-rows">
      {MACROS.map((macro) => (
        <MacroRow
          key={macro}
          macro={macro}
          current={totals[macro]}
          target={targets[`daily_${macro}`]}
          logs={logs}
          open={open === macro}
          onToggle={() => setOpen((was) => (was === macro ? null : macro))}
        />
      ))}
    </div>
  );
}

interface MacroRowProps {
  macro: Macro;
  current: number;
  target: number;
  logs: Day["logs"];
  open: boolean;
  onToggle: () => void;
}
function MacroRow({ macro, current, target, logs, open, onToggle }: MacroRowProps) {
  const t = useT();
  const { scale, over, bonus, excess } = macroState(macro, current, target);
  useEffect(() => animateNumber(`${macro}-current`, current), [macro, current]);
  const flagged = over || bonus;
  const label = () => {
    if (!bonus) return t("dashboard.overByLabel", { amount: excess });
    if (excess < 1) return t("dashboard.targetReachedLabel");
    return t(macro === "protein" ? "dashboard.proteinBonusLabel" : "dashboard.fiberBonusLabel", { amount: excess });
  };
  return (
    <div className={`macro-row${over ? " over-target" : ""}${bonus ? " bonus-target" : ""}`} data-macro={macro}>
      <button type="button" className="macro-cell" aria-expanded={open} aria-controls={`${macro}-detail`} onClick={onToggle}>
        <span className="macro-label">
          <span className={`macro-dot dot-${macro}`} />
          <span className="macro-name">{t(`dashboard.${macro}`)}</span>
        </span>
        <span className="macro-amount">
          <span className="macro-figure mono">
            <span id={`${macro}-current`}>0</span>
            <span className="dim">
              /<span id={`${macro}-target`}>{Math.round(target)}</span>g
            </span>
          </span>
          <span
            className={`macro-warning${flagged ? " is-visible" : ""}${BONUS_MACROS.has(macro) ? " macro-warning-bonus" : ""}`}
            id={`${macro}-warning`}
            role="img"
            aria-label={flagged ? label() : undefined}
            aria-hidden={flagged ? undefined : true}
          >
            {BONUS_MACROS.has(macro) ? (
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <StatusIcon name="alert" />
            )}
          </span>
        </span>
        <span className="bar-track">
          <span className={`bar-fill fill-${macro}`} id={`bar-${macro}`} style={{ transform: `scaleX(${scale})` }} />
        </span>
      </button>
      <ul className="macro-row-detail" id={`${macro}-detail`} hidden={!open}>
        {open ? <MacroDetail macro={macro} logs={logs} /> : null}
      </ul>
    </div>
  );
}

function MacroDetail({ macro, logs }: { macro: Macro; logs: Day["logs"] }) {
  const t = useT();
  const items = useMemo(() => computeMacroContributions(logs, macro).slice(0, DETAIL_ROWS), [logs, macro]);
  if (!items.length) return <li className="macro-row-detail-empty">{t("dashboard.macroDetailEmpty")}</li>;
  return items.map((item) => (
    <li key={item.name} className="macro-row-detail-item">
      <span className="macro-row-detail-name">{item.name}</span>
      <span className="macro-row-detail-value mono">
        {Math.round(item.value)}g · {Math.round(item.pct)}%
      </span>
    </li>
  ));
}

// ----------------------------------------------------------- the status line
function StatusLine({ day, totals }: { day: Day; totals: DayTotals }) {
  const t = useT();
  const next = day.ended ? tomorrow() : null;
  let status: CalorieStatus = { tone: "info", icon: "info", text: next ? t("day.endedBanner", figures(next)) : "" };
  if (day.targets && !day.ended) status = day.comeback ? { tone: "success", icon: "leaf", text: t("day.comeback") } : getCalorieStatus(totals, day.targets);
  return <OllieSays day={day} status={status} />;
}
const figures = ({ calories, protein }: { calories: number; protein: number }) => ({ calories: calories.toLocaleString(getLocale()), protein });

// ------------------------------------------------------------------- End day
/** From this hour the button stands out: the day is about done. */
const EVENING_HOUR = 20;

function EndDay({ day, totals }: { day: Day; totals: DayTotals }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // The button pops in when it takes the other's place, not on arrival.
  const swapped = useRef(false);
  if (day.ended) swapped.current = true;

  const run = async (request: () => Promise<void>, done: string, failed: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await request();
      setOpen(false);
      showToast(done, "success");
    } catch (err) {
      showToast((err as Error).message || failed, "error");
    } finally {
      setBusy(false);
    }
  };

  const targets = day.targets;
  const evening = useNow().getHours() >= EVENING_HOUR && day.logs.length > 0;
  const pop = swapped.current ? " pop-in" : "";
  return (
    <>
      {day.ended ? (
        <button
          key="reopen"
          id="reopen-day-btn"
          type="button"
          className={`section-action-btn reopen-day-btn${pop}`}
          disabled={busy}
          // No confirmation: reopening is undone by ending the day again.
          onClick={() => run(() => dayHost.reopenDay(), t("endDay.reopenedToast"), t("endDay.couldNotReopen"))}
        >
          {t("endDay.reopenButton")}
        </button>
      ) : (
        <button key="end" id="end-day-btn" type="button" className={`section-action-btn${evening ? " is-evening" : ""}${pop}`} onClick={() => targets && setOpen(true)}>
          {t("endDay.button")}
        </button>
      )}
      <Sheet id="end-day-sheet" open={open} onClose={() => setOpen(false)} title={t("endDay.title")}>
        {targets ? <Recap totals={totals} targets={targets} /> : null}
        <button
          type="button"
          className="btn btn-primary btn-block"
          id="end-day-done-btn"
          disabled={busy}
          onClick={() => run(() => dayHost.endDay(), t("endDay.startedToast"), t("endDay.couldNotEnd"))}
        >
          {t("endDay.doneBtn")}
        </button>
        <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
      </Sheet>
    </>
  );
}

function Recap({ totals, targets }: { totals: DayTotals; targets: DayTargets }) {
  const t = useT();
  const water = useSyncExternalStore(subscribeWater, getWater);
  const good = todayDone(targets.daily_calories);
  const next = tomorrow();
  const whole = (n: number) => Math.round(n).toLocaleString(getLocale());
  return (
    <>
      {good.length ? (
        <section className="end-day-good" aria-labelledby="end-day-good-title">
          <h3 id="end-day-good-title">{t("endDay.wellTitle")}</h3>
          <ul id="end-day-good">
            {good.map((what) => (
              <li key={what}>
                <GoodIcon />
                {t(GOOD[what], { days: getHeader().streak })}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="end-day-quiet" id="end-day-quiet">
          {t("endDay.quiet")}
        </p>
      )}
      <div className="end-day-stat-grid">
        <Stat id="calories" label={t("field.calories")} value={`${whole(totals.calories)} / ${whole(targets.daily_calories)}`} />
        {MACROS.map((macro) => (
          <Stat
            key={macro}
            id={macro}
            label={t(`dashboard.${macro}`)}
            value={`${Math.round(totals[macro])} / ${Math.round(targets[`daily_${macro}`])}g`}
          />
        ))}
        <Stat id="water" label={t("dashboard.water")} value={`${whole(water.total_ml)} / ${whole(water.target_ml)} ml`} />
      </div>
      {next ? (
        <p className="end-day-tomorrow" id="end-day-tomorrow">
          <span>{t("endDay.tomorrow")}</span>
          <strong>{t("endDay.tomorrowTarget", figures(next))}</strong>
        </p>
      ) : null}
    </>
  );
}

const GOOD = {
  target: "endDay.wellTarget",
  streak: "endDay.wellStreak",
  protein: "endDay.wellProtein",
  trained: "endDay.wellTrained",
  water: "endDay.wellWater",
  fiber: "endDay.wellFiber",
  logged: "endDay.wellLogged",
} as const satisfies Record<Good, string>;
const GoodIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Stat({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <div className="end-day-stat">
      <span className="end-day-stat-label">{label}</span>
      <span className="end-day-stat-value mono" id={`end-day-${id}`}>
        {value}
      </span>
    </div>
  );
}
