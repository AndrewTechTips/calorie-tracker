// The Calories and Macros detail sections (was
// the middle of js/progress.js): the calorie chart and its average, the
// daily history, the macro consistency rows with their insight, and the top
// foods. The Adaptive goals block after them is AnalyticsBlocks.tsx's; all
// of it sits in DetailSheet.tsx.
//
// All of it reads the trends store, which index.ts fills; nothing here
// fetches. The "show more" toggles are src/components/collapsibleList.ts, as in BodySections.tsx.
import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { updateCollapsibleList, wireCollapsibleListToggle } from "../components/collapsibleList";
import { t } from "../i18n";
import { drawCalorieChart } from "./calorieChart";
import { type ProgressT, useLocale, usePT } from "./i18n";
import {
  calorieAverage,
  computeMacroInsight,
  computeMacroWeeklyStats,
  computeTopFoods,
  DEFAULT_CALORIE_TARGET,
  type DayStatus,
  dayHasLogs,
  dayStatus,
  type MacroInsight,
  macroBarSegments,
  macroConsistencyPct,
  type TrendDay,
} from "./trendsMath";
import { openTrendDay, useTrends } from "./trendsStore";
import { useRowEntrance } from "./useRowEntrance";
import { getLocale } from "../i18n/runtime";

/** collapsibleList.ts's collapsed window for these lists. */
const ENTRANCE_BUDGET = 3;

/** The "show more" button under a list, driven by collapsibleList.ts. */
function CollapseToggle({ id, listId }: { id: string; listId: string }) {
  useEffect(() => wireCollapsibleListToggle(listId, id), [listId, id]);
  return (
    <button type="button" className="list-collapse-toggle" id={id} hidden aria-expanded="false">
      <span className="list-collapse-toggle-label" />
      <svg className="list-collapse-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Calories: the chart
// ---------------------------------------------------------------------------

export function CalorieChartBlock() {
  const { days, targets, layout } = useTrends();
  const pt = usePT();
  const locale = useLocale();
  const chartRef = useRef<SVGSVGElement>(null);
  const target = targets?.daily_calories || DEFAULT_CALORIE_TARGET;
  const average = days ? calorieAverage(days) : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: layout is why it runs again on open
  useLayoutEffect(() => {
    const svg = chartRef.current;
    if (svg && days) drawCalorieChart(svg, days, target, locale);
  }, [days, target, locale, layout]);

  return (
    <>
      <svg ref={chartRef} id="calorie-trend-chart" className="trend-chart" viewBox="0 0 320 152" aria-hidden="true" />
      <div className="chart-legend">
        <span className="chart-legend-item">
          <span className="chart-legend-dot dot-under" aria-hidden="true" />
          <span>{pt("progress.legendUnder")}</span>
        </span>
        <span className="chart-legend-item">
          <span className="chart-legend-dot dot-over" aria-hidden="true" />
          <span>{pt("progress.legendOver")}</span>
        </span>
        <span className="chart-legend-item">
          <span className="chart-legend-dash" aria-hidden="true" />
          <span>{pt("progress.legendTarget")}</span>
        </span>
      </div>
      <p className="pd-stat mono" id="calorie-avg-stat">
        {average === null
          ? ""
          : `${pt("progress.avgLabel")}: ${average.toLocaleString(getLocale())} / ${Math.round(target).toLocaleString(getLocale())}`}
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Calories: the daily history
// ---------------------------------------------------------------------------

// One glyph per status, so none of them is told apart by colour alone: a
// check for a day on target, a caution for a miss, an empty calendar for a
// day with nothing logged, a snowflake for a missed day the streak was carried over.
const DAY_STATUS_ICONS: Record<DayStatus, ReactNode> = {
  adherent: (
    <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  ),
  off: (
    <>
      <path d="M12 4.5L21 19H3L12 4.5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M12 10v4M12 16.5v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  none: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4 9.5h16M8 3v3.5M16 3v3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  frozen: <path d="M12 4v16M4.5 8l15 8M19.5 8l-15 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
};

const STATUS_CLASS: Record<DayStatus, string> = {
  adherent: "status-adherent",
  off: "status-off",
  none: "",
  frozen: "status-frozen",
};

const DayRows = memo(function DayRows({
  days,
  target,
  frozenDate,
  locale,
  pt,
}: {
  /** Newest first: the first one is today. */
  days: readonly TrendDay[];
  target: number;
  frozenDate: string | null;
  locale: string;
  pt: ProgressT;
}) {
  const ids = useMemo(() => days.map((d) => d.date), [days]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);
  const pAbbr = t("dashboard.macroAbbrProtein");
  const cAbbr = t("dashboard.macroAbbrCarbs");
  const fAbbr = t("dashboard.macroAbbrFats");
  const todayLabel = pt("progress.today");
  const noLogs = pt("progress.noLogsShort");
  return (
    <>
      {days.map((day, i) => {
        const status = dayStatus(day, frozenDate);
        const hasLogs = dayHasLogs(day);
        const isToday = i === 0;
        const dateLabel = new Date(`${day.date}T00:00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" });
        const macroText = hasLogs
          ? `${pAbbr}${Math.round(day.protein)} ${cAbbr}${Math.round(day.carbs)} ${fAbbr}${Math.round(day.fats)}`
          : noLogs;
        const className = ["log-item", "day-history-item", STATUS_CLASS[status], isToday ? "today" : "", animating.has(day.date) ? "is-inserted" : ""]
          .filter(Boolean)
          .join(" ");
        return (
          // A row tap opens that day's entries, as on every other .log-item list.
          // biome-ignore lint/a11y/useKeyWithClickEvents: parity with every other .log-item list
          <li
            key={day.date}
            data-id={day.date}
            className={className}
            onClick={() => openTrendDay(day)}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) done(day.date);
            }}
          >
            <div className={`log-item-icon day-history-status-icon status-${status}`} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                {DAY_STATUS_ICONS[status]}
              </svg>
            </div>
            <div className="log-item-body">
              <button type="button" className="log-item-name row-open">
                {isToday ? todayLabel : dateLabel}
              </button>
              <div className="log-item-meta">{isToday ? `${dateLabel} · ${macroText}` : macroText}</div>
            </div>
            <div className="day-history-cal">
              <span className="day-history-cal-value">{hasLogs ? Math.round(day.calories).toLocaleString(getLocale()) : "—"}</span>
              {hasLogs ? <span className="day-history-cal-target">/ {Math.round(target).toLocaleString(getLocale())} kcal</span> : null}
            </div>
          </li>
        );
      })}
    </>
  );
});

const NO_DAYS: TrendDay[] = [];

export function DayHistoryBlock() {
  const { days, targets, frozenDate, layout } = useTrends();
  const pt = usePT();
  const locale = useLocale();
  const target = targets?.daily_calories || DEFAULT_CALORIE_TARGET;
  const newestFirst = useMemo(() => (days ? [...days].reverse() : NO_DAYS), [days]);

  // The collapsed height is measured from the rows, so it has to run again
  // once the sheet is open: measured while it is hidden, every row is 0px tall.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows, the language and the sheet opening are why it runs again
  useLayoutEffect(() => {
    updateCollapsibleList("day-history-list", "day-history-list-toggle");
  }, [newestFirst, locale, layout]);

  return (
    <>
      <h3 className="pd-block-title">{pt("progress.dayHistoryTitle")}</h3>
      <ul id="day-history-list" className="day-history-list">
        <DayRows days={newestFirst} target={target} frozenDate={frozenDate} locale={locale} pt={pt} />
      </ul>
      <CollapseToggle id="day-history-list-toggle" listId="day-history-list" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Macros: consistency
// ---------------------------------------------------------------------------

function insightText(insight: MacroInsight | null, pt: ProgressT): string {
  if (!insight) return "";
  if (insight.kind === "good") return pt("progress.macroInsightGood");
  if (insight.kind === "overTop") return pt("progress.macroInsightOverTop", { macro: t(insight.macro), food: insight.food });
  return pt("progress.macroInsightWeak", { macro: t(insight.macro), hit: insight.hit, total: insight.total });
}

export function MacroConsistencyBlock() {
  const { days, targets, logs } = useTrends();
  const pt = usePT();
  const rows = useMemo(
    () => (targets && days?.length ? computeMacroWeeklyStats(days, targets, logs) : null),
    [days, targets, logs],
  );
  const overall = rows ? macroConsistencyPct(rows) : null;
  const insight = useMemo(() => (rows ? computeMacroInsight(rows, logs) : null), [rows, logs]);

  return (
    <>
      <div id="macro-consistency" className="macro-consistency">
        {rows?.map((row) => (
          <div className="mc-row" key={row.key}>
            <div className="mc-row-top">
              <span className="mc-row-label">
                <span className="mc-row-dot" data-macro={row.key} />
                {t(row.nameKey)}
              </span>
              <span className="mc-row-pct mono" data-macro={row.key}>
                {row.loggedCount > 0 ? `${row.pct}%` : "—"}
              </span>
            </div>
            <div className="mc-bar-track">
              {/* A transform set through the CSSOM, never an inline style
                  attribute: the CSP has no 'unsafe-inline' for styles. */}
              <div className="mc-bar-fill" data-macro={row.key} style={{ transform: `scaleX(${Math.max(Math.min(row.pct, 100), 0) / 100})` }} />
            </div>
            <div className="mc-row-meta">
              <span>{pt("progress.macroAvgOfTarget", { avg: Math.round(row.avg), target: Math.round(row.target) })}</span>
              <span className="mc-row-meta-dot" aria-hidden="true" />
              <span>
                {row.loggedCount > 0
                  ? pt("progress.macroHitDays", { hit: row.hitCount, total: row.loggedCount })
                  : pt("progress.noLogsShort")}
              </span>
            </div>
          </div>
        ))}
      </div>
      <p className="macro-consistency-insight" id="macro-consistency-insight">
        {insightText(insight, pt)}
      </p>
      <p className="pd-stat mono" id="macro-consistency-stat">
        {overall === null ? "" : pt("progress.macroConsistencyStat", { pct: overall })}
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Macros: top foods
// ---------------------------------------------------------------------------

export function TopFoodsBlock() {
  const { logs, layout } = useTrends();
  const pt = usePT();
  const items = useMemo(() => (logs?.length ? computeTopFoods(logs) : []), [logs]);

  // Measured again when the sheet opens, as the daily history is.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows and the sheet opening are why it runs again
  useLayoutEffect(() => {
    updateCollapsibleList("top-foods-list", "top-foods-list-toggle");
  }, [items, layout]);

  return (
    <>
      <h3 className="pd-block-title">{pt("progress.topFoodsTitle")}</h3>
      <ul id="top-foods-list" className="top-foods-list">
        {items.map((item, i) => {
          const rank = i + 1;
          const seg = macroBarSegments(item);
          return (
            <li className="top-food-item" key={item.name}>
              <span className={`top-food-rank rank-${rank}`}>{rank}</span>
              <div className="top-food-main">
                <div className="top-food-row">
                  <span className="top-food-name">{item.name}</span>
                  <span className="top-food-value mono">{Math.round(item.calories).toLocaleString(getLocale())} kcal</span>
                </div>
                <div
                  className="top-food-macro-bar"
                  role="img"
                  aria-label={pt("progress.topFoodsMacroBarLabel", {
                    protein: Math.round(item.protein),
                    carbs: Math.round(item.carbs),
                    fats: Math.round(item.fats),
                  })}
                >
                  <span className="seg seg-protein" style={{ width: `${seg.protein}%` }} />
                  <span className="seg seg-carbs" style={{ width: `${seg.carbs}%` }} />
                  <span className="seg seg-fats" style={{ width: `${seg.fats}%` }} />
                </div>
                <div className="top-food-meta">
                  <span>{pt("progress.topFoodsPct", { pct: Math.round(item.pct) })}</span>
                  <span className="top-food-meta-dot" aria-hidden="true" />
                  <span>{pt("progress.topFoodsCount", { count: item.count })}</span>
                  <span className="top-food-meta-dot" aria-hidden="true" />
                  <span>{pt("progress.topFoodsAvg", { avg: Math.round(item.avgCalories) })}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <CollapseToggle id="top-foods-list-toggle" listId="top-foods-list" />
      <p className="empty-state" id="top-foods-empty" hidden={!!logs?.length}>
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 19V10M12 19V5M19 19v-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
        <span>{pt("progress.topFoodsEmpty")}</span>
      </p>
    </>
  );
}
