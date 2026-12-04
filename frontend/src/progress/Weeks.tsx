// The Sunday check-in, the past-weeks rack and the retention note
// (UPGRADE_PLAN.md Phase 3.4e; were progress.js's renderSundayCheckin,
// renderPastWeeks and dismissSundayCheckin over static markup). Same ids and
// classes. The weeks themselves are weekHistory.ts's.
import { useEffect, useRef, type TransitionEvent } from "react";
import { t as legacyT } from "../../js/i18n.js";
import { vibrate } from "../../js/ui.js";
import { useLocale, usePT } from "./i18n";
import { useTrends } from "./trendsStore";
import { formatWeekRange, snapshotDayState, snapshotWeekCounts, weekdayNarrow } from "./weekView";
import { dismissPendingCheckin, getPendingCheckin, getWeeks, type SnapshotDay, useWeekHistoryVersion, type WeekSnapshot } from "./weekHistory";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long the check-in's exit may take before it is cut short (a
 *  backgrounded tab never fires transitionend). */
export const CHECKIN_EXIT_FALLBACK_MS = 650;
/** How long the week that just joined the rack keeps its highlight. */
export const FRESH_WEEK_MS = 1500;

/** A finished week's marks: no fill and no "today". */
function WeekStrip({ days, locale }: { days: readonly SnapshotDay[]; locale: string }) {
  return days.map((day) => (
    <div key={day.date} className="momentum-day" data-state={snapshotDayState(day)}>
      <span className="momentum-day-label">{weekdayNarrow(day.date, locale)}</span>
    </div>
  ));
}

const headlineText = (w: WeekSnapshot) => translate(w.headline.key, w.headline.vars);

const OwlGlyph = () => (
  <svg className="momentum-insight-owl" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 9c0-3 2.2-5 5-5 1.4 0 2 .6 3 .6s1.6-.6 3-.6c2.8 0 5 2 5 5 0 5-3.2 11-8 11S4 14 4 9Z" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="9.3" cy="10" r="1.4" fill="currentColor" />
    <circle cx="14.7" cy="10" r="1.4" fill="currentColor" />
    <path d="M10.8 13.4c.7.5 1.7.5 2.4 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Appears above the hero on the first Progress paint of a new week. "Done"
 *  files the week on the rack, and the card folds down toward it.
 *  `leaving` is the week whose card is on its way out (kept on screen while
 *  it animates); `onLeave`/`onGone` are the island's. */
export function SundayCheckin({
  leaving,
  onLeave,
  onGone,
}: {
  leaving: WeekSnapshot | null;
  onLeave: (week: WeekSnapshot) => void;
  onGone: () => void;
}) {
  useWeekHistoryVersion();
  const pt = usePT();
  const locale = useLocale();
  const week = leaving ?? getPendingCheckin();
  const settled = useRef(false);

  // The fallback for a transitionend that never comes.
  useEffect(() => {
    if (!leaving) return;
    settled.current = false;
    const timer = window.setTimeout(() => {
      if (settled.current) return;
      settled.current = true;
      onGone();
    }, CHECKIN_EXIT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [leaving, onGone]);

  if (!week) return null;

  const dismiss = () => {
    if (leaving) return;
    dismissPendingCheckin();
    if (reducedMotion()) {
      onGone();
      return;
    }
    onLeave(week);
    vibrate(8);
  };
  const onTransitionEnd = (e: TransitionEvent<HTMLElement>) => {
    if (!leaving || settled.current || e.target !== e.currentTarget || e.propertyName !== "opacity") return;
    settled.current = true;
    onGone();
  };

  return (
    <section
      className={`glass-strong sunday-checkin${leaving ? " is-dismissing" : ""}`}
      id="sunday-checkin"
      aria-labelledby="sunday-checkin-headline"
      onTransitionEnd={onTransitionEnd}
    >
      <div className="sunday-checkin-top">
        <span className="sunday-checkin-eyebrow">{pt("progress.sundayCheckinEyebrow")}</span>
        <button type="button" className="sunday-checkin-dismiss" id="sunday-checkin-dismiss" onClick={dismiss}>
          {pt("progress.sundayCheckinDismiss")}
        </button>
      </div>
      <p className="sunday-checkin-headline" id="sunday-checkin-headline">
        {headlineText(week)}
      </p>
      <div className="momentum-week is-set" id="sunday-checkin-week" role="img" aria-label={pt("progress.pastWeekStripAria", snapshotWeekCounts(week.days))}>
        <WeekStrip days={week.days} locale={locale} />
      </div>
      <p className="momentum-insight sunday-checkin-nudge">
        <OwlGlyph />
        <span id="sunday-checkin-nudge-text">{translate(week.nudgeKey)}</span>
      </p>
    </section>
  );
}

/** Finished weeks, newest first. The still-pending week is the check-in's,
 *  not the rack's: it joins once dismissed. `fresh` is the week that just
 *  did, highlighted for a moment. */
export function PastWeeks({ fresh }: { fresh: string | null }) {
  useWeekHistoryVersion();
  const pt = usePT();
  const locale = useLocale();
  const weeks = getWeeks().filter((w) => w.dismissed);
  if (!weeks.length) return null;
  return (
    <div className="progress-group" id="past-weeks-group">
      <p className="progress-group-label">
        <svg className="group-label-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M7 4.5v15M17 4.5v15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span>{pt("progress.pastWeeksLabel")}</span>
      </p>
      <div className="past-weeks-list" id="past-weeks-list">
        {weeks.map((w, i) => {
          const headline = headlineText(w);
          const range = formatWeekRange(w.startDate, w.endDate, locale);
          const tier = translate(`progress.momentumTier${w.tierKey}`);
          return (
            // A group so its label is read: a <fieldset> would bring a border,
            // padding and min-width the card is not styled for.
            // biome-ignore lint/a11y/useSemanticElements: see above
            <div
              key={w.key}
              className={`past-week-card${i === 0 && w.key === fresh ? " is-fresh" : ""}`}
              role="group"
              aria-label={pt("progress.pastWeekRowAria", { headline, range, tier })}
            >
              <div className="momentum-week is-set is-mini" aria-hidden="true">
                <WeekStrip days={w.days} locale={locale} />
              </div>
              <span className="past-week-card-date mono">{range}</span>
              <span className="past-week-tier">{tier}</span>
              <span className="past-week-card-headline">{headline}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "Showing the last 7 days", once there are days to show. */
export function RetentionNote() {
  const { days } = useTrends();
  const pt = usePT();
  return (
    <p className="retention-note" id="progress-retention-note">
      {days ? pt("progress.retentionNote", { days: days.length }) : ""}
    </p>
  );
}
