// The intermittent fasting sheet (UPGRADE_PLAN.md Phase 3.6a; was index.html's
// static #fasting-sheet driven by js/fastingTimer.js). Same ids and classes.
// The state is fastingModel.ts's; this renders it and ticks once a second,
// only while it is open and a fast is live.
import { useEffect, useState, useSyncExternalStore } from "react";
import { vibrate } from "../../js/ui.js";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import {
  fastingView,
  formatDuration,
  type GoalHours,
  getFasting,
  isTicking,
  RING_CIRCUMFERENCE,
  setGoal,
  startFast,
  stopFast,
  subscribeFasting,
  VALID_GOAL_HOURS,
} from "./fastingModel";

const PLAY_ICON_PATH = "M8 5v14l11-7-11-7z";
const STOP_ICON_PATH = "M7 6h10a1 1 0 011 1v10a1 1 0 01-1 1H7a1 1 0 01-1-1V7a1 1 0 011-1z";

/** The current time, refreshed every second while `live`, and the moment
 *  the tab comes back (a backgrounded phone's interval is throttled, so a
 *  stale second would otherwise show). */
function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = live ? window.setInterval(() => setNow(Date.now()), 1000) : 0;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [live]);
  return now;
}

function Ring({ id, gradient, from, to, pct }: { id: string; gradient: string; from: string; to: string; pct: number }) {
  return (
    <svg className="fasting-ring" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <circle className="fasting-ring-track" cx="100" cy="100" r="88" />
      <circle
        className="fasting-ring-fill"
        id={id}
        cx="100"
        cy="100"
        r="88"
        stroke={`url(#${gradient})`}
        style={{ strokeDasharray: String(RING_CIRCUMFERENCE), strokeDashoffset: String(RING_CIRCUMFERENCE * (1 - pct)) }}
      />
    </svg>
  );
}

export function FastingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const state = useSyncExternalStore(subscribeFasting, getFasting);
  const now = useNow(open && isTicking(state));
  const v = fastingView(state, now);
  const fasting = state.phase === "fasting";
  // Bumped on each start/stop so the icon's pop replays (the icon itself
  // swaps play and stop, this only confirms the tap registered).
  const [pops, setPops] = useState(0);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <Sheet id="fasting-sheet" open={open} onClose={onClose} title={t("fasting.title")}>
      <div className="fasting-flip" id="fasting-flip">
        {/* The whole card turns to the face of the live phase, so the change
            reads as a transition, not a repaint. */}
        <div className={`fasting-flip-inner${fasting ? "" : " flipped"}`} id="fasting-flip-inner">
          <div className={`fasting-face fasting-face-fasting${v.goalReached ? " goal-reached" : ""}`} id="fasting-face-fasting">
            <div className="fasting-ring-wrap">
              <Ring id="fasting-ring-fasting" gradient="fastingRingGradient" from="var(--c-fasting)" to="var(--c-fasting-2)" pct={v.fastingPct} />
              <div className="fasting-ring-center">
                <span className="fasting-ring-time mono" id="fasting-time-fasting">
                  {formatDuration(v.fastingMs)}
                </span>
                <span className="fasting-ring-label">{t("fasting.fastingLabel")}</span>
                <span className="fasting-ring-sub" id="fasting-sub-fasting">
                  {v.goalReached ? t("fasting.goalReachedSub") : t("fasting.goalSub", { hours: state.goalHours })}
                </span>
              </div>
            </div>
          </div>
          <div className={`fasting-face fasting-face-eating${v.windowClosed ? " window-closed" : ""}`} id="fasting-face-eating">
            <div className="fasting-ring-wrap">
              <Ring id="fasting-ring-eating" gradient="eatingRingGradient" from="var(--c-eating)" to="var(--c-eating-2)" pct={v.eatingPct} />
              <div className="fasting-ring-center">
                <span className="fasting-ring-time mono" id="fasting-time-eating">
                  {formatDuration(v.eatingMs)}
                </span>
                <span className="fasting-ring-label">{t("fasting.eatingLabel")}</span>
                <span className="fasting-ring-sub" id="fasting-sub-eating">
                  {v.windowClosed ? t("fasting.windowClosedSub") : v.idle ? t("fasting.idleSub") : t("fasting.windowSub", { hours: v.windowHours })}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* A group of toggles, not tabs: there are no panels to switch. A
          <fieldset> would bring a border the pill row is not styled for. */}
      {/* biome-ignore lint/a11y/useSemanticElements: see above */}
      <div className="pill-tabs fasting-goal-tabs" id="fasting-goal-tabs" role="group" aria-label={t("fasting.goalTabsAriaLabel")}>
        {VALID_GOAL_HOURS.map((hours: GoalHours) => (
          <button
            key={hours}
            type="button"
            className={`pill-tab${state.goalHours === hours ? " active" : ""}`}
            data-type={hours}
            aria-pressed={state.goalHours === hours}
            onClick={() => setGoal(hours)}
          >
            {`${hours}:${24 - hours}`}
          </button>
        ))}
      </div>

      {/* Coloured and iconed for the face showing now, not the action next. */}
      <button
        type="button"
        className={`btn btn-block fasting-toggle-btn ${fasting ? "phase-fasting" : "phase-eating"}`}
        id="fasting-toggle-btn"
        onClick={() => {
          vibrate(15);
          if (!reduced) setPops((n) => n + 1);
          if (fasting) stopFast();
          else startFast();
        }}
      >
        <svg key={pops} className={`fasting-toggle-icon${pops ? " icon-pop" : ""}`} id="fasting-toggle-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path id="fasting-toggle-icon-path" d={fasting ? STOP_ICON_PATH : PLAY_ICON_PATH} fill="currentColor" />
        </svg>
        <span id="fasting-toggle-label">{t(fasting ? "fasting.endBtn" : "fasting.startBtn")}</span>
      </button>

      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}
