// The Damage Control card (UPGRADE_PLAN.md Phase 3.6a; was index.html's
// static #damage-control-card filled by js/damageControl.js). Same ids and
// classes. Shown at once with the opener and the estimated overage; the
// chart, the average and the deflation line arrive with the plan, and the
// actions wait for it.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { t as legacyT } from "../../js/i18n.js";
import { useT } from "../i18n";
import { coast, getDamage, hideDamageControl, moveIt, type Plan, subscribeDamage, trimTomorrow } from "./damageModel";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** Matches --damage-control-exit-ms in style.css. */
const EXIT_MS = 320;

const SPARK_W = 320;
const SPARK_TOP = 8;
const SPARK_BASE = 80;

/** Today's spike as one notch on a 14-day ribbon, with the average it was
 *  already running barely tilting: the reframe is shown, not told. It starts
 *  zoomed in on today and eases out to the whole ribbon. */
function Sparkline({ plan }: { plan: Plan }) {
  const ref = useRef<SVGSVGElement>(null);
  const points = plan.sparkline;
  const chartH = SPARK_BASE - SPARK_TOP;
  const maxVal = Math.max(...points.map((p) => p.calories), ...points.map((p) => p.target), 1) * 1.08;
  const slot = SPARK_W / points.length;
  const barW = slot * 0.6;
  const avg = plan.trailing_avg_excl_today;

  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    svg.classList.add("dc-sparkline--intro");
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove("dc-sparkline--intro")));
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg ref={ref} className="dc-sparkline" id="dc-sparkline" viewBox="0 0 320 88" preserveAspectRatio="none" aria-hidden="true">
      {points.map((p, i) => {
        const h = p.logged ? Math.max(3, (p.calories / maxVal) * chartH) : 3;
        const cls = !p.logged ? "dc-spark-bar dc-spark-bar--empty" : p.is_today ? "dc-spark-bar dc-spark-bar--today" : "dc-spark-bar";
        return (
          <rect
            key={p.date}
            x={(i * slot + (slot - barW) / 2).toFixed(1)}
            y={(SPARK_BASE - h).toFixed(1)}
            width={barW.toFixed(1)}
            height={h.toFixed(1)}
            rx="1.5"
            className={cls}
          />
        );
      })}
      {/* The average before this meal: skipped without history to average. */}
      {avg > 0 ? (
        <line
          x1="0"
          x2={String(SPARK_W)}
          y1={(SPARK_BASE - (avg / maxVal) * chartH).toFixed(1)}
          y2={(SPARK_BASE - (avg / maxVal) * chartH).toFixed(1)}
          className="dc-spark-avg"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </svg>
  );
}

export function DamageControlCard() {
  const t = useT();
  const s = useSyncExternalStore(subscribeDamage, getDamage);
  // hidden -> (one frame displayed) -> .show; on hide, .show goes and the
  // node is hidden once the exit transition has run.
  const [mounted, setMounted] = useState(false);
  const [showing, setShowing] = useState(false);
  useEffect(() => {
    if (s.visible) {
      setMounted(true);
      // Two frames: the card needs one painted frame without `hidden` before
      // .show has anything to transition from.
      let r2 = 0;
      const r1 = requestAnimationFrame(() => {
        r2 = requestAnimationFrame(() => setShowing(true));
      });
      return () => {
        cancelAnimationFrame(r1);
        cancelAnimationFrame(r2);
      };
    }
    setShowing(false);
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [s.visible]);

  const plan = s.status === "plan" ? s.plan : null;
  const over = plan?.calories_over || s.estimatedOverage;
  const delta = plan ? Math.round(plan.trailing_avg - plan.trailing_avg_excl_today) : 0;
  const ready = s.status !== "loading";

  return (
    <div id="damage-control-card" className={`damage-control-card${showing ? " show" : ""}`} hidden={!mounted} role="status" aria-live="polite">
      <div className="damage-control-glow" aria-hidden="true" />
      <div className="damage-control-header">
        <div className="damage-control-title-wrap">
          <strong>{t("damageControl.title")}</strong>
          {/* Empty, not "0 kcal over", when one big meal fired it on a day
              that is not over yet. */}
          <span className="damage-control-subtitle" id="damage-control-subtitle">
            {over > 0 ? t("damageControl.subtitleOver", { amount: Math.round(over).toLocaleString() }) : ""}
          </span>
        </div>
        <button type="button" className="damage-control-close" id="damage-control-dismiss-btn" aria-label={t("damageControl.dismiss")} onClick={hideDamageControl}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div className="damage-control-body">
        <p className="damage-control-opener" id="damage-control-opener">
          {s.visible || mounted ? translate(`damageControl.opener${s.opener}`) : ""}
        </p>
        <figure className="dc-sparkline-wrap" id="dc-sparkline-wrap" hidden={!plan?.sparkline?.length}>
          {plan?.sparkline?.length ? <Sparkline key={s.shown} plan={plan} /> : null}
          <figcaption className="dc-sparkline-caption" id="dc-sparkline-caption" hidden={!plan || plan.trailing_avg_excl_today <= 0}>
            {plan && plan.trailing_avg_excl_today > 0 ? (
              <>
                <span>
                  {t("damageControl.trailingAvgLabel", {
                    before: Math.round(plan.trailing_avg_excl_today).toLocaleString(),
                    after: Math.round(plan.trailing_avg).toLocaleString(),
                  })}
                </span>
                {delta !== 0 ? (
                  <span className="dc-caption-delta">{t("damageControl.trailingAvgDelta", { delta: (delta > 0 ? "+" : "") + delta.toLocaleString() })}</span>
                ) : null}
              </>
            ) : null}
          </figcaption>
        </figure>
        <p className="damage-control-deflation" id="damage-control-deflation" hidden={!plan}>
          {plan
            ? t("damageControl.deflationLine", {
                perDay: Math.round(plan.deflation?.per_day_kcal || 0).toLocaleString(),
                days: plan.deflation?.spread_days || 7,
              })
            : ""}
        </p>
      </div>
      <div className="damage-control-actions">
        <button type="button" className="btn btn-ghost-sm dc-action" id="dc-coast-btn" disabled={!ready} onClick={coast}>
          {t("damageControl.coast")}
        </button>
        <button type="button" className="btn btn-ghost-sm dc-action" id="dc-trim-btn" disabled={!ready || s.trimming} onClick={() => trimTomorrow()}>
          {t("damageControl.trimTomorrow")}
        </button>
        <button type="button" className="btn btn-primary btn-sm dc-action" id="dc-move-btn" disabled={!ready} onClick={moveIt}>
          {t("damageControl.moveIt")}
        </button>
      </div>
    </div>
  );
}
