// The two Predictive Analytics blocks in the Progress detail sheet
// (UPGRADE_PLAN.md Phase 3.4f; were index.html's static markup filled by
// js/analytics.js). Same ids and classes. The data and the writes are
// analytics.ts's.
import { useLayoutEffect, useRef } from "react";
import { useLanguage, useT } from "../i18n";
import { applyAdaptiveGoal, type LockChoice, saveLockedMacro, useAnalytics } from "./analytics";
import { useBody } from "./bodyStore";
import { drawForecastChart } from "./forecastChart";
import { type AnalyticsKey, useAT } from "./i18n";

type Reason = "on_track" | "stalled_no_progress" | "stalled_wrong_direction" | "drifting" | "insufficient_data";

const REASON_TONE: Record<Reason, string> = {
  on_track: "success",
  stalled_no_progress: "warning",
  stalled_wrong_direction: "danger",
  drifting: "warning",
  insufficient_data: "info",
};

const REASON_TEXT: Record<Reason, AnalyticsKey> = {
  on_track: "analytics.reasonOnTrack",
  stalled_no_progress: "analytics.reasonStalledNoProgress",
  stalled_wrong_direction: "analytics.reasonStalledWrongDirection",
  drifting: "analytics.reasonDrifting",
  insufficient_data: "analytics.reasonInsufficientData",
};

const WarningIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3.5L22 20H2L12 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

function ReasonIcon({ reason }: { reason: Reason }) {
  if (reason === "on_track") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (reason === "insufficient_data") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 8v5M12 16v.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return <WarningIcon />;
}

const LOCKS: { type: LockChoice; label: "analytics.lockNone" | "settings.protein" | "settings.carbs" | "settings.fats" }[] = [
  { type: "", label: "analytics.lockNone" },
  { type: "protein", label: "settings.protein" },
  { type: "carbs", label: "settings.carbs" },
  { type: "fats", label: "settings.fats" },
];

/** Adaptive goals, in the Calories sheet. */
export function AdaptiveGoalsBlock() {
  const { insights, lockChoice, lockPending, applying } = useAnalytics();
  const at = useAT();
  const t = useT();
  const goal = insights?.adaptive_goal ?? null;
  const reason = goal?.reason ?? "on_track";
  const tone = REASON_TONE[reason] ?? "info";
  const selected: LockChoice = lockChoice ?? goal?.locked_macro ?? "";

  return (
    <>
      <h3 className="pd-block-title">{at("analytics.adaptiveTitle")}</h3>
      <p className="empty-state analytics-empty" id="analytics-adaptive-empty" hidden={!!goal}>
        <span>{at("analytics.adaptiveEmpty")}</span>
      </p>
      <div id="analytics-adaptive-content" hidden={!goal}>
        {goal ? (
          <>
            {/* The tone is the .tone-* class (style.css); data-tone is kept
                in step, as on every other status banner. */}
            <div className={`status-banner tone-${tone}`} id="analytics-adaptive-banner" data-tone={tone}>
              <span className="status-banner-icon" id="analytics-adaptive-banner-icon" aria-hidden="true">
                <ReasonIcon reason={reason} />
              </span>
              <p className="status-banner-text" id="analytics-adaptive-banner-text">
                {(at as (key: AnalyticsKey) => string)(REASON_TEXT[reason] ?? "analytics.reasonOnTrack")}
              </p>
            </div>

            <div className="analytics-stat-row">
              <Stat label={at("analytics.suggestedCalories")} id="analytics-suggested-calories" value={`${Math.round(goal.suggested_daily_calories)} kcal`} />
              <Stat label={at("analytics.suggestedProtein")} id="analytics-suggested-protein" value={`${goal.suggested_protein} g`} />
              <Stat label={at("analytics.suggestedCarbs")} id="analytics-suggested-carbs" value={`${goal.suggested_carbs} g`} />
              <Stat label={at("analytics.suggestedFats")} id="analytics-suggested-fats" value={`${goal.suggested_fats} g`} />
            </div>

            {/* A <div>, not the <label> it used to be: a label forwards a tap
                on its text to the first button inside it, so tapping the
                words "Lock a macro" quietly saved None and unlocked it. */}
            <div className="field">
              <span id="analytics-lock-label">{at("analytics.lockMacroLabel")}</span>
              {/* A group so the buttons are read with their label; a <fieldset>
                  would bring a border and padding the pill row is not styled for. */}
              {/* biome-ignore lint/a11y/useSemanticElements: see above */}
              <div className={`pill-tabs${lockPending ? " pill-tabs-pending" : ""}`} id="analytics-lock-tabs" role="group" aria-labelledby="analytics-lock-label">
                {LOCKS.map(({ type, label }) => (
                  <button
                    key={type || "none"}
                    type="button"
                    className={`pill-tab${selected === type ? " active" : ""}`}
                    data-type={type}
                    aria-pressed={selected === type}
                    onClick={() => saveLockedMacro(type)}
                  >
                    {label === "analytics.lockNone" ? at(label) : t(label)}
                  </button>
                ))}
              </div>
            </div>

            <button type="button" className="btn btn-primary btn-block" id="analytics-apply-btn" disabled={applying} onClick={() => applyAdaptiveGoal()}>
              {at("analytics.applyBtn")}
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}

function Stat({ label, value, id, wrapperId }: { label: string; value: string; id: string; wrapperId?: string }) {
  return (
    <div className="analytics-stat" id={wrapperId}>
      <span className="analytics-stat-label">{label}</span>
      <span className="analytics-stat-value mono" id={id}>
        {value}
      </span>
    </div>
  );
}

/** The weight forecast, in the Weight sheet. */
export function ForecastBlock() {
  const { insights } = useAnalytics();
  const at = useAT();
  const lang = useLanguage();
  // Bumped when the Weight sheet opens: the line is drawn at the width the
  // sheet is laid out at, which is 0 while it is hidden.
  const { layout } = useBody();
  const chartRef = useRef<SVGSVGElement>(null);

  const forecast = insights?.forecast;
  const ready = !!forecast?.data_sufficient && forecast.current_weight_kg != null;
  const burn = insights?.avg_daily_calories_burned ?? 0;
  const anomalies = forecast?.anomalies?.length ?? 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: layout and lang are why it draws again
  useLayoutEffect(() => {
    const svg = chartRef.current;
    if (!svg || !ready || !forecast || forecast.current_weight_kg == null) return;
    drawForecastChart(svg, forecast.current_weight_kg, forecast.projections ?? [], {
      today: at("analytics.chartToday"),
      day: (days) => at("analytics.chartDayLabel", { days }),
    });
  }, [forecast, ready, layout, lang]);

  return (
    <>
      <h3 className="pd-block-title">{at("analytics.forecastTitle")}</h3>
      <p className="empty-state analytics-empty" id="analytics-forecast-empty" hidden={ready}>
        <span>{at("analytics.forecastEmpty")}</span>
      </p>
      <div id="analytics-forecast-content" hidden={!ready}>
        {ready && forecast ? (
          <>
            <div className="analytics-stat-row">
              <Stat label={at("analytics.currentWeight")} id="analytics-current-weight" value={`${forecast.current_weight_kg} kg`} />
              <Stat label={at("analytics.bmrLabel")} id="analytics-bmr" value={`${Math.round(forecast.bmr_estimate ?? 0)} kcal`} />
              <Stat label={at("analytics.tdeeLabel")} id="analytics-tdee" value={`${Math.round(forecast.tdee_estimate ?? 0)} kcal`} />
              {/* Shown once there is any logged training, even when the trend
                  method means it did not move the estimate (the note says
                  which; analytics_service's calculate_tdee_with_logged_activity). */}
              {burn > 0 ? (
                <Stat label={at("analytics.trainingBurnLabel")} id="analytics-training-burn" wrapperId="analytics-training-burn-stat" value={`${Math.round(burn)} kcal`} />
              ) : null}
            </div>

            {burn > 0 ? (
              <p className="settings-hint" id="analytics-training-burn-note">
                {at(forecast.method === "formula" ? "analytics.trainingBurnUsed" : "analytics.trainingBurnNotUsed")}
              </p>
            ) : null}

            {/* .progress-card-panel-heavy: see the calorie chart's panel. */}
            <div className="progress-card-panel-heavy">
              <svg ref={chartRef} id="analytics-forecast-chart" className="trend-chart" viewBox="0 0 320 140" aria-hidden="true" />
            </div>

            <div className="analytics-projection-row" id="analytics-projection-list">
              {(forecast.projections ?? []).map((p) => (
                <div key={p.days} className="analytics-projection-tile">
                  <span className="analytics-projection-days">{at("analytics.projectionDays", { days: p.days })}</span>
                  <span className="analytics-projection-weight mono">{`${p.weight_kg} kg`}</span>
                </div>
              ))}
            </div>

            <p className="settings-hint" id="analytics-method-note">
              {forecast.method === "regression" ? at("analytics.methodRegression", { days: forecast.anomaly_window_days }) : at("analytics.methodFormula")}
            </p>

            {anomalies > 0 ? (
              <div className="status-banner tone-warning analytics-anomaly-note" id="analytics-anomaly-note" data-tone="warning">
                <span className="status-banner-icon" aria-hidden="true">
                  <WarningIcon />
                </span>
                <p className="status-banner-text" id="analytics-anomaly-note-text">
                  {at("analytics.anomalyNote", { count: anomalies })}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
