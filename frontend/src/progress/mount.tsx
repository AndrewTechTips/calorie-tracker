// Mounts the Progress tab's React islands (UPGRADE_PLAN.md Phase 3.4).
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { mountIsland } from "../react/island";
import { Bento, TargetReviewBanner } from "./Bento";
import { MeasurementSheet } from "./BodySections";
import { CardInfoSheet } from "./CardInfoSheet";
import { DetailSheet } from "./DetailSheet";
import { MilestoneSheet, MilestonesCard } from "./Milestones";
import { MomentumHero } from "./Momentum";
import { FRESH_WEEK_MS, PastWeeks, RetentionNote, SundayCheckin } from "./Weeks";
import { getWeeks, type WeekSnapshot } from "./weekHistory";

// The shared detail sheet with every section in it (Phase 3.4f), and the two
// sheets it opens over itself. All three portal to <body> (Sheet does that),
// so the host only anchors the root.
function DetailIsland() {
  return (
    <>
      <DetailSheet />
      <CardInfoSheet />
      <MeasurementSheet />
    </>
  );
}

let unmountDetail: (() => void) | null = null;

export function mountDetail(): void {
  if (unmountDetail) return;
  const host = document.getElementById("progress-detail-root");
  if (!host) return;
  unmountDetail = mountIsland(host, DetailIsland, {});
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
