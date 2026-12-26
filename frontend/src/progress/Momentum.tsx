// The Momentum hero (was index.html's
// #momentum-hero and progress.js's renderMomentumZone). Same ids and classes.
//
// A glance-first card: the Momentum score (0-100, word-tiered), the retention
// window as a row of per-day marks with today filling toward the calorie
// target, one honest line, and Ollie as a live witness. Momentum can slow but
// never resets, so one missed day barely registers (momentumMath.ts).
//
// What moves (the arc, the count-up, the entrance classes, today's swell,
// Ollie's hop and dip) is pulse.ts's: this renders the rest and hands it each
// paint. The dial value, the score and the hero's classes are therefore never
// rendered from here, so a re-render cannot undo an animation in flight.
import { type CSSProperties, useLayoutEffect, useEffect, useRef } from "react";
import { translate } from "../i18n/runtime";
import { Clothes, ClothesBehind, useWorn } from "../coach/Clothes";
import { useLocale, usePT } from "./i18n";
import { computeMomentum } from "./momentumMath";
import { observePulse, paintPulse, usePulseMood } from "./pulse";
import { useTrends } from "./trendsStore";
import { dayState, liveWeekCounts, MOMENTUM_DEFAULT_TARGET, todayFraction, weekdayNarrow } from "./weekView";

function OllieWitness() {
  const mood = usePulseMood();
  const look = useWorn();
  return (
    // Composed from the shared <symbol> set at the top of index.html, the
    // same owl as the landing screen's. <use> content renders into a shadow
    // tree, so each independently toggled part (the three eye sets, the
    // brows) is its own <use>: the .po-* selectors can only match these.
    <div className="pulse-ollie" id="pulse-ollie" data-mood={mood ?? "happy"} aria-hidden="true">
      <svg className="pulse-ollie-svg" viewBox="0 0 120 152" aria-hidden="true" focusable="false">
        <ClothesBehind look={look} />
        <use className="po-wing po-wing-l" href="#ollie-2d-wing-l" />
        <use className="po-wing po-wing-r" href="#ollie-2d-wing-r" />
        <use className="po-base" href="#ollie-2d" />
        <use className="po-eyes po-eyes-open" href="#ollie-2d-eyes-open" />
        <use className="po-eyes po-eyes-happy" href="#ollie-2d-eyes-happy" />
        <use className="po-eyes po-eyes-sick" href="#ollie-2d-eyes-sick" />
        <use className="po-brows" href="#ollie-2d-brows" />
        <Clothes look={look} wing="po-wing po-wing-l" />
      </svg>
    </div>
  );
}

export function MomentumHero() {
  const { days, targets, frozenDate } = useTrends();
  const pt = usePT();
  const locale = useLocale();
  const heroRef = useRef<HTMLElement>(null);
  const todayFillRef = useRef<HTMLSpanElement>(null);

  const target = targets?.daily_calories || MOMENTUM_DEFAULT_TARGET;
  const momentum = days ? computeMomentum(days, target) : null;
  const todayPct = days ? todayFraction(days, target) : 0;

  useEffect(() => (heroRef.current ? observePulse(heroRef.current) : undefined), []);

  // Before paint, so a visible frame is never the resting hero while an
  // entrance is armed.
  const score = momentum?.score ?? null;
  useLayoutEffect(() => {
    if (score === null) return;
    paintPulse(score, todayPct, todayFillRef.current);
  }, [score, todayPct]);

  const tierKey = momentum?.tier.key;
  return (
    <section className="glass-strong momentum-hero" id="momentum-hero" aria-labelledby="momentum-tier" ref={heroRef}>
      <div className="momentum-top">
        <div className="momentum-dial" aria-hidden="true">
          <svg className="momentum-dial-svg" viewBox="0 0 76 76" aria-hidden="true">
            <circle className="momentum-dial-track" cx="38" cy="38" r="32" />
            <circle className="momentum-dial-value" id="momentum-dial-value" cx="38" cy="38" r="32" />
          </svg>
          <span className="momentum-dial-num mono" id="momentum-score" />
        </div>
        <div className="momentum-headline">
          <span className="momentum-tier" id="momentum-tier">
            {tierKey ? translate(`progress.momentumTier${tierKey}`) : ""}
          </span>
          <span className="momentum-sub mono" id="momentum-sub">
            {momentum
              ? momentum.anyActivity
                ? pt("progress.momentumOnTrack", { on: momentum.onTrackDays, total: momentum.judgedDays })
                : pt("progress.momentumNoData")
              : ""}
          </span>
        </div>
        <OllieWitness />
      </div>

      <div className="momentum-week" id="momentum-week" role="img" aria-label={days ? pt("progress.momentumWeekAria", liveWeekCounts(days, frozenDate, target)) : ""}>
        {(days ?? []).map((day, i, all) => {
          const isToday = i === all.length - 1;
          return (
            // Keyed by position, so the cells (and today's CSS pulse) are
            // updated in place rather than rebuilt.
            // biome-ignore lint/suspicious/noArrayIndexKey: the cells are slots in a fixed window
            <div key={i} className="momentum-day" data-state={dayState(day, isToday, frozenDate)} style={{ "--cell-i": String(i) } as CSSProperties}>
              <span
                className="momentum-day-fill"
                ref={isToday ? todayFillRef : undefined}
                style={isToday ? { height: `${(todayPct * 100).toFixed(1)}%` } : undefined}
              />
              <span className="momentum-day-label">{weekdayNarrow(day.date, locale)}</span>
            </div>
          );
        })}
      </div>

      <p className="momentum-insight">
        <span id="momentum-insight-text">
          {momentum ? translate(`progress.${momentum.anyActivity ? `momentumInsight${tierKey}` : "momentumInsightZero"}`) : ""}
        </span>
      </p>
    </section>
  );
}
