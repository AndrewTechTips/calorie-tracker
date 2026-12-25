// "Your week": the Wrapped-style weekly recap sheet (UPGRADE_PLAN.md Phase
// 3.4f; was js/weeklyRecap.js over a static sheet). Same ids and classes.
//
// The backend's insights engine (services/recap_service.py) sends numbers and
// stable kind/variant keys, never prose; every line is localized here from
// the recap.* strings. The one AI-written part is the optional caption, and
// the sheet reads fine without it.
import { type ReactNode, useState } from "react";
import { getLocale, translate } from "../i18n/runtime";
import { Sheet } from "../components/Sheet";
import { showToast } from "../components/toast";
import { useLanguage, useT } from "../i18n";
import { shareOrSave } from "../lib/shareFile";
import { closeRecap, loadRecap, type Recap, useRecap } from "./recapStore";
import { type ShareCard, shareCard } from "./shareCard";
import { drawShareImage } from "./shareImage";

const SHEET_ID = "weekly-recap-sheet";

type Metrics = Recap["metrics"];

const fmt = (n: number | null | undefined) => Number(n || 0).toLocaleString(getLocale() as string);
const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(getLocale() as string, { month: "short", day: "numeric" });

/** An insight's numbers, formatted (thousands separators, the locale's
 *  decimals) before they go into its sentence. */
function insightVars(data: Record<string, unknown>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(data || {})) out[k] = typeof v === "number" ? fmt(v) : String(v);
  return out;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

function Hero({ metrics }: { metrics: Metrics }) {
  const t = useT();
  const { headline } = metrics;
  return (
    <>
      <div className="recap-hero-value">
        {headline.kind === "onTarget" ? (
          <>
            <span>{fmt(headline.value)}</span>
            <span className="recap-hero-of">{`/${fmt(headline.of)}`}</span>
          </>
        ) : (
          fmt(headline.value)
        )}
      </div>
      <div className="recap-hero-label">
        {t(headline.kind === "streak" ? "recap.hero.streakLabel" : headline.kind === "onTarget" ? "recap.hero.onTargetLabel" : "recap.hero.quietLabel")}
      </div>
      {headline.kind === "quiet" ? <p className="recap-hero-sub">{t("recap.hero.quietSub")}</p> : null}
    </>
  );
}

const SPARK_W = 300;
const SPARK_BASE = 58;
const SPARK_TOP = 6;

/** The week's calories as seven bars, with the target as a line. */
function Spark({ metrics }: { metrics: Metrics }) {
  const t = useT();
  const { spark } = metrics;
  const target = metrics.target_calories;
  const chartH = SPARK_BASE - SPARK_TOP;
  const maxVal = Math.max(target || 0, ...spark.map((p) => p.calories), 1) * 1.1;
  const slot = SPARK_W / spark.length;
  const barW = slot * 0.56;
  const targetY = SPARK_BASE - Math.min(target / maxVal, 1) * chartH;
  return (
    <>
      <svg className="recap-spark" viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true">
        {spark.map((p, i) => {
          const h = p.logged ? Math.max(3, (p.calories / maxVal) * chartH) : 3;
          const cls = p.logged ? (p.adherent ? "recap-spark-bar recap-spark-bar--hit" : "recap-spark-bar") : "recap-spark-bar recap-spark-bar--empty";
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
        {target > 0 ? (
          <line x1="0" x2={String(SPARK_W)} y1={targetY.toFixed(1)} y2={targetY.toFixed(1)} className="recap-spark-target" vectorEffect="non-scaling-stroke" />
        ) : null}
      </svg>
      <p className="recap-spark-caption">{t("recap.spark.caption")}</p>
    </>
  );
}

function MetricCard({ label, value, sub }: { label: string; value: string; sub: string | null }) {
  return (
    <div className="recap-metric">
      <span className="recap-metric-label">{label}</span>
      <span className="recap-metric-value">{value}</span>
      {sub ? <span className="recap-metric-sub">{sub}</span> : null}
    </div>
  );
}

/** Up to four cards, each with its comparison: last week's average, else
 *  the recent norm, else the target. */
function metricCards(m: Metrics, t: ReturnType<typeof useT>) {
  const cards: { key: string; label: string; value: string; sub: string | null }[] = [];
  if (m.days_logged > 0) {
    const vs =
      m.prev_week_avg_calories != null
        ? t("recap.metrics.vsLastWeek", { delta: `${signed(m.avg_calories - m.prev_week_avg_calories)} kcal` })
        : m.baseline_avg_calories != null
          ? t("recap.metrics.vsBaseline", { delta: `${signed(m.avg_calories - m.baseline_avg_calories)} kcal` })
          : t("recap.metrics.vsTarget", { delta: `${signed(m.avg_calories - m.target_calories)} kcal` });
    cards.push({ key: "avg", label: t("recap.metrics.avgCalories"), value: fmt(m.avg_calories), sub: vs });
    cards.push({
      key: "onTarget",
      label: t("recap.metrics.onTarget"),
      value: `${fmt(m.days_adherent)}/${fmt(m.days_logged)}`,
      sub: t("recap.metrics.pct", { n: m.adherence_pct }),
    });
  }
  if (m.target_protein > 0 && m.days_logged > 0) {
    cards.push({
      key: "protein",
      label: t("recap.metrics.protein"),
      value: `${fmt(m.protein_hit_days)}/${fmt(m.days_logged)}`,
      sub: t("recap.metrics.avgG", { n: fmt(m.avg_protein) }),
    });
  }
  if (m.target_water_ml > 0) {
    cards.push({ key: "water", label: t("recap.metrics.water"), value: `${fmt(m.water_hit_days)}/${fmt(m.window_days)}`, sub: null });
  }
  if (m.streak > 0) {
    cards.push({ key: "streak", label: t("recap.metrics.streak"), value: fmt(m.streak), sub: t("recap.metrics.days", { n: m.streak }) });
  }
  if (m.weigh_ins > 0) {
    cards.push({
      key: "weighIns",
      label: t("recap.metrics.weighIns"),
      value: fmt(m.weigh_ins),
      sub: m.weight_change_kg != null ? t("recap.metrics.weightDelta", { delta: `${signed(m.weight_change_kg)} kg` }) : null,
    });
  }
  return cards.slice(0, 4);
}

const weekDates = (recap: Recap) => `${fmtDate(recap.week_start)} – ${fmtDate(recap.week_end)}`;

function ShareButton({ card, dates }: { card: ShareCard; dates: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const how = await shareOrSave(await drawShareImage(card, dates), t("recap.shareTitle"));
      if (how === "saved") showToast(t("recap.shareSaved"), "success");
    } catch {
      showToast(t("recap.shareFailed"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn btn-feature recap-share-btn" id="recap-share-btn" disabled={busy} onClick={share}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 15V4m0 0L8 8m4-4l4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{t("recap.share")}</span>
    </button>
  );
}

function RecapBody({ recap }: { recap: Recap }) {
  const t = useT();
  const card = shareCard(recap);
  const cards = metricCards(recap.metrics, t);
  const sections: { key: string; className: string; content: ReactNode }[] = [
    {
      key: "eyebrow",
      className: "recap-eyebrow-row",
      content: (
        <>
          <span className="recap-eyebrow">{t("recap.eyebrow")}</span>
          <span className="recap-daterange">{weekDates(recap)}</span>
        </>
      ),
    },
    { key: "hero", className: "recap-hero", content: <Hero metrics={recap.metrics} /> },
    { key: "spark", className: "recap-spark-wrap", content: <Spark metrics={recap.metrics} /> },
  ];
  if (recap.caption) {
    sections.push({ key: "caption", className: "recap-caption-wrap", content: <p className="recap-caption">{recap.caption}</p> });
  }
  sections.push({
    key: "insights",
    className: "recap-insights",
    content: recap.insights.map((ins, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: the insights are a fixed, ranked list per fetch
      <div key={i} className="recap-insight-card" data-family={ins.family}>
        <p className="recap-insight-text">{translate(`recap.insights.${ins.kind}.${ins.variant}`, insightVars(ins.data))}</p>
      </div>
    )),
  });
  if (cards.length) {
    sections.push({
      key: "metrics",
      className: "recap-metrics",
      content: cards.map((c) => <MetricCard key={c.key} label={c.label} value={c.value} sub={c.sub} />),
    });
  }
  if (card) sections.push({ key: "share", className: "recap-share", content: <ShareButton card={card} dates={weekDates(recap)} /> });
  // One staggered reveal, top to bottom, as each recap lands.
  const reveal = !reducedMotion();
  return (
    <>
      {sections.map((s, i) => (
        <div
          key={s.key}
          className={`recap-section ${s.className}${reveal ? " recap-reveal" : ""}`}
          style={reveal ? { animationDelay: `${i * 55}ms` } : undefined}
        >
          {s.content}
        </div>
      ))}
    </>
  );
}

export function WeeklyRecap() {
  const { open, status, recap } = useRecap();
  const t = useT();
  useLanguage();
  return (
    <Sheet id={SHEET_ID} open={open} onClose={closeRecap} label={t("aiCoach.recapLabel")} sheetClassName="sheet glass recap-sheet">
      <button type="button" className="recap-close-btn" id="weekly-recap-close-btn" aria-label={t("recap.close")} data-close={SHEET_ID} onClick={closeRecap}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <div className="recap-body" id="weekly-recap-body">
        {status === "ready" && recap ? (
          // Keyed by the week, so a fresh recap replays the reveal.
          <RecapBody key={`${recap.week_start}:${recap.week_end}`} recap={recap} />
        ) : status === "error" ? (
          <div className="recap-error">
            <p>{t("recap.error")}</p>
            <button type="button" className="btn btn-ghost-sm" onClick={() => loadRecap()}>
              {t("recap.retry")}
            </button>
          </div>
        ) : (
          <div className="recap-loading">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="recap-skeleton-row" />
            ))}
            <p className="recap-loading-label">{t("recap.loading")}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
