// The Progress bento and the target-review banner above it
// (were progress.js's renderBento, renderTargetReviewBanner and
// their static markup). Same ids and classes as before.
//
// Each tile reads its own store, so it follows its own data: Calories and
// Macros the trends (index.ts publishes them), Weight the body store,
// Training the workout sessions. The old bento repainted only when the tab
// did, so a session finished on the Train tab or a weigh-in deleted in the
// Weight sheet waited for the next tab visit.
import { memo, type ReactNode, useMemo, useState } from "react";
import { Button } from "../components/primitives";
import { useT } from "../i18n";
import { useSessions } from "../train/useSessions";
import { useBody } from "./bodyStore";
import { type BentoTile, openBentoDetail, openTargetsFromReview } from "./bentoHooks";
import {
  type BentoMacroRow,
  bentoMacroRows,
  SPARK_HEIGHT,
  SPARK_WIDTH,
  type SparkBar,
  sparklineBars,
  TARGET_REVIEW_DISMISS_KEY,
  targetReview,
  targetReviewDismissKey,
  trainingSummary,
  weightTrend,
} from "./bentoMath";
import { usePT } from "./i18n";
import { calorieAverage, DEFAULT_CALORIE_TARGET } from "./trendsMath";
import { useTrends } from "./trendsStore";
import { getLocale } from "../i18n/runtime";

const Arrow = () => (
  <svg className="bento-tile-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Tile({ tile, label, aria, children }: { tile: BentoTile; label: string; aria: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`glass-strong bento-tile bento-tile-${tile}`}
      id={`bento-tile-${tile}`}
      data-detail={tile}
      aria-description={aria}
      onClick={() => openBentoDetail(tile)}
    >
      <span className="bento-tile-head">
        <span className="bento-tile-label">{label}</span>
        <Arrow />
      </span>
      {children}
    </button>
  );
}

const Sparkline = memo(function Sparkline({ bars }: { bars: SparkBar[] }) {
  return (
    <svg
      className="bento-sparkline"
      id="bento-cal-spark"
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {bars.map((b) => (
        <rect
          key={b.date}
          x={b.x.toFixed(2)}
          y={b.y.toFixed(2)}
          width={b.width.toFixed(2)}
          height={b.height.toFixed(2)}
          rx={1.5}
          className={b.kind === "over" ? "bento-spark-bar over" : b.kind === "empty" ? "bento-spark-bar empty" : "bento-spark-bar"}
        />
      ))}
    </svg>
  );
});

function CaloriesTile() {
  const pt = usePT();
  const { days, targets } = useTrends();
  const target = targets?.daily_calories || DEFAULT_CALORIE_TARGET;
  const average = days ? calorieAverage(days) : null;
  const bars = useMemo(() => (days ? sparklineBars(days, target) : []), [days, target]);
  return (
    <Tile tile="calories" label={pt("progress.bentoCalories")} aria={pt("progress.bentoCaloriesAria")}>
      {days && average === null ? (
        <span className="bento-tile-empty" id="bento-cal-empty">
          {pt("progress.bentoCaloriesEmpty")}
        </span>
      ) : (
        <>
          <span className="bento-tile-main">
            <span className="bento-tile-value mono" id="bento-cal-value">
              {average === null ? "—" : average.toLocaleString(getLocale())}
            </span>
            <span className="bento-tile-unit mono" id="bento-cal-unit">
              {average === null ? "" : pt("progress.bentoCalUnit", { target: Math.round(target).toLocaleString(getLocale()) })}
            </span>
          </span>
          <Sparkline bars={bars} />
        </>
      )}
    </Tile>
  );
}

function MacrosTile() {
  const t = useT();
  const pt = usePT();
  const { days, targets, logs } = useTrends();
  const rows = useMemo<BentoMacroRow[] | null>(
    () => (days && targets && days.some((d) => d.calories > 0) ? bentoMacroRows(days, targets, logs) : null),
    [days, targets, logs],
  );
  return (
    <Tile tile="macros" label={pt("progress.bentoMacros")} aria={pt("progress.bentoMacrosAria")}>
      {rows ? (
        <span className="bento-macro-rows" id="bento-macro-rows">
          {rows.map((row) => (
            <span className="bento-macro-row" key={row.key} role="img" aria-label={`${t(`dashboard.${row.key}`)} ${row.label}`}>
              <span className="bento-macro-letter mono">{row.letter}</span>
              <span className="bento-macro-track">
                <span className="bento-macro-fill" data-macro={row.key} style={{ transform: `scaleX(${row.scale.toFixed(3)})` }} />
              </span>
              <span className="bento-macro-pct mono">{row.label}</span>
            </span>
          ))}
        </span>
      ) : days ? (
        <span className="bento-tile-empty" id="bento-macro-empty">
          {pt("progress.bentoMacrosEmpty")}
        </span>
      ) : null}
    </Tile>
  );
}

function WeightTile() {
  const pt = usePT();
  const { weights } = useBody();
  const trend = useMemo(() => (weights?.length ? weightTrend(weights) : null), [weights]);
  const latest = weights?.[0];
  return (
    <Tile tile="weight" label={pt("progress.bentoWeight")} aria={pt("progress.bentoWeightAria")}>
      {latest && trend ? (
        <>
          <span className="bento-tile-main">
            <span className="bento-tile-value mono" id="bento-weight-value">{`${latest.weight_kg} kg`}</span>
          </span>
          <span className="bento-tile-sub mono" id="bento-weight-sub" data-dir={trend.kind}>
            {trend.kind === "steady"
              ? pt("progress.noChange")
              : trend.kind === "none"
                ? ""
                : `${trend.kind === "down" ? "↓" : "↑"} ${pt("progress.weightTrendRate", { rate: trend.rate })}`}
          </span>
        </>
      ) : weights ? (
        <span className="bento-tile-empty" id="bento-weight-empty">
          {pt("progress.bentoWeightEmpty")}
        </span>
      ) : (
        <span className="bento-tile-main">
          <span className="bento-tile-value mono" id="bento-weight-value">
            —
          </span>
        </span>
      )}
    </Tile>
  );
}

function TrainingTile() {
  const pt = usePT();
  const sessions = useSessions();
  // The week is counted from the clock at render: a render after midnight
  // moves the window, as the old repaint on every tab visit did.
  const summary = useMemo(() => trainingSummary(sessions, Date.now()), [sessions]);
  return (
    <Tile tile="training" label={pt("progress.bentoTraining")} aria={pt("progress.bentoTrainingAria")}>
      {summary.sessions > 0 ? (
        <>
          <span className="bento-tile-main">
            <span className="bento-tile-value mono" id="bento-training-value">
              {pt("progress.bentoTrainingWeek", { count: summary.sessions })}
            </span>
          </span>
          <span className="bento-tile-sub" id="bento-training-sub">
            {summary.neglected
              ? pt("progress.bentoTrainingFocus", { name: pt(`progress.muscleGroup${summary.neglected}`) })
              : pt("progress.bentoTrainingBalanced")}
          </span>
        </>
      ) : (
        <span className="bento-tile-empty" id="bento-training-empty">
          {pt("progress.bentoTrainingEmpty")}
        </span>
      )}
    </Tile>
  );
}

export function Bento() {
  return (
    <div className="progress-bento" id="progress-bento">
      <CaloriesTile />
      <MacrosTile />
      <WeightTile />
      <TrainingTile />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Target review
// ---------------------------------------------------------------------------
function isDismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/** Remembers "Not now" for this day and direction, and drops the older
 *  days' markers, which used to pile up for good (one per day dismissed). */
function rememberDismissal(key: string): void {
  try {
    const store = window.localStorage;
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (k?.startsWith(`${TARGET_REVIEW_DISMISS_KEY}:`) && k !== key) store.removeItem(k);
    }
    store.setItem(key, "1");
  } catch {
    /* private mode: it stays dismissed until the next render of the tab */
  }
}

export function TargetReviewBanner() {
  const pt = usePT();
  const { days, targets } = useTrends();
  // Dismissed in this session, so it stays hidden even where storage is not
  // available.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const review = useMemo(
    () => (days ? targetReview(days, targets?.daily_calories || DEFAULT_CALORIE_TARGET) : null),
    [days, targets],
  );
  if (!days || !review) return null;
  const key = targetReviewDismissKey(days, review.direction);
  if (dismissed === key || isDismissed(key)) return null;

  const dismiss = () => {
    rememberDismissal(key);
    setDismissed(key);
  };
  return (
    <section className="glass progress-card target-review-banner" id="target-review-banner">
      <p className="target-review-text" id="target-review-text">
        {pt(review.direction === "over" ? "progress.targetReviewOver" : "progress.targetReviewUnder", { count: review.count })}
      </p>
      <div className="target-review-actions">
        <Button
          variant="ghost"
          id="target-review-open-btn"
          onClick={() => {
            dismiss();
            openTargetsFromReview();
          }}
        >
          {pt("progress.targetReviewOpen")}
        </Button>
        <Button variant="ghost" id="target-review-dismiss-btn" onClick={dismiss}>
          {pt("progress.targetReviewDismiss")}
        </Button>
      </div>
    </section>
  );
}
