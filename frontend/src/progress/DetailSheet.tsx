// The shared Progress detail sheet (UPGRADE_PLAN.md Phase 3.4f; was
// index.html's #progress-detail-sheet, shown and titled by progress.js). A
// bento tile opens it on its domain: Calories, Macros, Weight or Training.
// Same ids and classes; it is now the shared Sheet, so a named dialog that
// Escape closes.
//
// All four sections stay rendered and only one is shown, as before: the
// charts inside are measured at the sheet's width when it opens (index.ts's
// openedHook bumps the stores' layout counters), and switching tiles must
// not rebuild them.
import { useLayoutEffect } from "react";
import { translateExerciseName } from "../train/exerciseI18n";
import { closeSheet } from "../components/sheets";
import { Sheet, SheetClose } from "../components/Sheet";
import { useLanguage, useT } from "../i18n";
import { goToTrainTab } from "../train/index";
import { trainingSummary } from "../train/sessionModel";
import { useSessions } from "../train/useSessions";
import { AdaptiveGoalsBlock, ForecastBlock } from "./AnalyticsBlocks";
import type { BentoTile } from "./bentoHooks";
import { MeasurementsSection, WeightSection } from "./BodySections";
import { type CardInfoKey, openCardInfo } from "./cardInfo";
import { closeDetail, detailOpened, useDetail } from "./detailStore";
import { type ProgressKey, usePT } from "./i18n";
import { CalorieChartBlock, DayHistoryBlock, MacroConsistencyBlock, TopFoodsBlock } from "./TrendSections";

export const DETAIL_SHEET_ID = "progress-detail-sheet";

const DETAIL_CONFIG: Record<BentoTile, { titleKey: ProgressKey; infoKey: CardInfoKey }> = {
  calories: { titleKey: "progress.calorieTrendTitle", infoKey: "calories" },
  macros: { titleKey: "progress.macroHeatmapTitle", infoKey: "macros" },
  weight: { titleKey: "progress.weightSectionTitle", infoKey: "weight" },
  training: { titleKey: "progress.groupTraining", infoKey: "workout" },
};

/** The training summary line and the way to the Train tab (was
 *  src/train/trainingCard.ts over static markup). */
function TrainingBlock() {
  const sessions = useSessions();
  const t = useT();
  const lang = useLanguage();
  const summary = trainingSummary(sessions);
  const parts: string[] = [];
  if (summary) {
    parts.push(t("workouts.cardSessionsThisWeek", { count: summary.sessionsThisWeek }));
    if (summary.streak > 0) parts.push(t("workouts.cardStreak", { days: summary.streak }));
    if (summary.burnedToday > 0) parts.push(t("workouts.cardBurnedToday", { kcal: Math.round(summary.burnedToday) }));
    if (summary.lastExercise) parts.push(t("workouts.cardLastExercise", { name: translateExerciseName(summary.lastExercise, lang) as string }));
  }
  return (
    <div className="pd-block">
      <p className="empty-state" id="workout-diary-card-empty" hidden={!!summary}>
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 12h16M4 9v6M7 8v8M17 8v8M20 9v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
        <span>{t("workouts.cardEmpty")}</span>
      </p>
      <p className="progress-card-stat" id="workout-diary-card-summary" hidden={!summary}>
        {parts.join(" · ")}
      </p>
      <button
        type="button"
        className="btn btn-primary btn-block"
        id="workout-diary-open-btn"
        onClick={() => {
          // Closed first and directly, so the Train tab's own scroll lock is
          // not released by this sheet closing after it.
          closeSheet(DETAIL_SHEET_ID);
          goToTrainTab();
        }}
      >
        {t("train.openTrainBtn")}
      </button>
    </div>
  );
}

export function DetailSheet() {
  const { open, key } = useDetail();
  const pt = usePT();
  const t = useT();
  const config = key ? DETAIL_CONFIG[key] : null;
  const title = config ? (pt as (key: ProgressKey) => string)(config.titleKey) : "";

  // After Sheet's own layout effect (a child's runs first) has opened it, so
  // the charts measure the width it is laid out at.
  useLayoutEffect(() => {
    if (open && key) detailOpened(key);
  }, [open, key]);

  return (
    <Sheet
      id={DETAIL_SHEET_ID}
      open={open}
      onClose={closeDetail}
      label={title}
      sheetClassName="sheet glass-strong progress-detail-sheet"
      header={
        <div className="progress-detail-head">
          <h2 id="progress-detail-title">{title}</h2>
          <button
            type="button"
            className="progress-detail-info-btn"
            id="progress-detail-info-btn"
            aria-label={pt("progress.detailInfoAria")}
            onClick={() => config && openCardInfo(config.infoKey)}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 11v5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <circle cx="12" cy="8.2" r="1" fill="currentColor" />
            </svg>
          </button>
          <SheetClose className="progress-detail-close" label={t("common.close")}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </SheetClose>
        </div>
      }
    >
      <div className="progress-detail-body">
        <section className="progress-detail-section" data-section="calories" hidden={key !== "calories"}>
          <div className="pd-block" id="progress-calorie-chart-root">
            <CalorieChartBlock />
          </div>
          <div className="pd-block" id="progress-day-history-root">
            <DayHistoryBlock />
          </div>
          <div className="pd-block">
            <AdaptiveGoalsBlock />
          </div>
        </section>

        <section className="progress-detail-section" data-section="macros" hidden={key !== "macros"}>
          <div className="pd-block" id="progress-macro-consistency-root">
            <MacroConsistencyBlock />
          </div>
          <div className="pd-block" id="progress-top-foods-root">
            <TopFoodsBlock />
          </div>
        </section>

        <section className="progress-detail-section" data-section="weight" hidden={key !== "weight"}>
          <div className="pd-block" id="progress-weight-root">
            <WeightSection />
          </div>
          <div className="pd-block">
            <ForecastBlock />
          </div>
          <div className="pd-block" id="progress-measurements-root">
            <MeasurementsSection />
          </div>
        </section>

        <section className="progress-detail-section" data-section="training" hidden={key !== "training"}>
          <TrainingBlock />
        </section>
      </div>
    </Sheet>
  );
}
