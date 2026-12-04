// Mounts the Weight detail sheet's React halves (UPGRADE_PLAN.md Phase 3.4a).
// One island, rendered into the weight block's own `.pd-block` (the blocks
// are siblings, and `.pd-block + .pd-block` draws the rule between them, so
// they cannot be wrapped), with the measurements block portalled into its
// own `.pd-block` and the measurement sheet into <body> (Sheet does that).
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { mountIsland } from "../react/island";
import { Bento, TargetReviewBanner } from "./Bento";
import { MilestoneSheet, MilestonesCard } from "./Milestones";
import { MomentumHero } from "./Momentum";
import { FRESH_WEEK_MS, PastWeeks, RetentionNote, SundayCheckin } from "./Weeks";
import { getWeeks, type WeekSnapshot } from "./weekHistory";
import { MeasurementSheet, MeasurementsSection, WeightSection } from "./BodySections";
import { CardInfoSheet } from "./CardInfoSheet";
import { CalorieChartBlock, DayHistoryBlock, MacroConsistencyBlock, TopFoodsBlock } from "./TrendSections";

function BodyIsland({ measurementsHost }: { measurementsHost: Element }) {
  return (
    <>
      <WeightSection />
      {createPortal(<MeasurementsSection />, measurementsHost)}
      <MeasurementSheet />
    </>
  );
}

let unmount: (() => void) | null = null;

export function mountBody(): void {
  if (unmount) return;
  const weightHost = document.getElementById("progress-weight-root");
  const measurementsHost = document.getElementById("progress-measurements-root");
  if (!weightHost || !measurementsHost) return;
  unmount = mountIsland(weightHost, BodyIsland, { measurementsHost });
}

// The Calories and Macros sections and the "About this card" sheet (Phase
// 3.4b): one island in the chart's block, the other three blocks portalled
// into their own `.pd-block`s, the sheet into <body>.
function TrendsIsland({ hosts }: { hosts: { history: Element; macros: Element; foods: Element } }) {
  return (
    <>
      <CalorieChartBlock />
      {createPortal(<DayHistoryBlock />, hosts.history)}
      {createPortal(<MacroConsistencyBlock />, hosts.macros)}
      {createPortal(<TopFoodsBlock />, hosts.foods)}
      <CardInfoSheet />
    </>
  );
}

let unmountTrends: (() => void) | null = null;

export function mountTrends(): void {
  if (unmountTrends) return;
  const chart = document.getElementById("progress-calorie-chart-root");
  const history = document.getElementById("progress-day-history-root");
  const macros = document.getElementById("progress-macro-consistency-root");
  const foods = document.getElementById("progress-top-foods-root");
  if (!chart || !history || !macros || !foods) return;
  unmountTrends = mountIsland(chart, TrendsIsland, { hosts: { history, macros, foods } });
}

// The target-review banner and the bento (Phase 3.4c), into one host that
// draws no box of its own (`display: contents`), so both stay direct flex
// items of #view-progress and keep its 16px rhythm; a hidden banner leaves
// no gap behind.
function BentoIsland() {
  return (
    <>
      <TargetReviewBanner />
      <Bento />
    </>
  );
}

let unmountBento: (() => void) | null = null;

export function mountBento(): void {
  if (unmountBento) return;
  const host = document.getElementById("progress-bento-root");
  if (!host) return;
  unmountBento = mountIsland(host, BentoIsland, {});
}

// The Milestones card and its badge sheet (Phase 3.4d), in a host that draws
// no box, like the bento's.
function MilestonesIsland() {
  return (
    <>
      <MilestonesCard />
      <MilestoneSheet />
    </>
  );
}

let unmountMilestones: (() => void) | null = null;

export function mountMilestones(): void {
  if (unmountMilestones) return;
  const host = document.getElementById("progress-milestones-root");
  if (!host) return;
  unmountMilestones = mountIsland(host, MilestonesIsland, {});
}

// The top of the tab (Phase 3.4e): the Sunday check-in and the Momentum hero
// in one host, the past-weeks rack and the retention note portalled into the
// host at the bottom. Both hosts draw no box. The check-in and the rack share
// the dismiss: the card folds away, then the week it filed is highlighted.
function TopIsland({ weeksHost }: { weeksHost: Element }) {
  const [leaving, setLeaving] = useState<WeekSnapshot | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const onGone = useCallback(() => {
    setLeaving(null);
    setFresh(getWeeks().find((w) => w.dismissed)?.key ?? null);
  }, []);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), FRESH_WEEK_MS);
    return () => clearTimeout(timer);
  }, [fresh]);
  return (
    <>
      <SundayCheckin leaving={leaving} onLeave={setLeaving} onGone={onGone} />
      <MomentumHero />
      {createPortal(
        <>
          <PastWeeks fresh={fresh} />
          <RetentionNote />
        </>,
        weeksHost,
      )}
    </>
  );
}

let unmountTop: (() => void) | null = null;

export function mountTop(): void {
  if (unmountTop) return;
  const host = document.getElementById("progress-hero-root");
  const weeksHost = document.getElementById("progress-weeks-root");
  if (!host || !weeksHost) return;
  unmountTop = mountIsland(host, TopIsland, { weeksHost });
}
