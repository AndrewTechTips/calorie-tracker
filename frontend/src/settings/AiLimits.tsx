// Settings → AI Limits (UPGRADE_PLAN.md Phase 3.1c), ported from
// js/aiUsage.js: one row per AI feature with what is left today (and this
// month, where a feature has a monthly allowance) and a bar for today's use,
// in the same .quota-bar language as the scan sheet's meter.
import type { ReactNode } from "react";
import { useT } from "../i18n";
import { type AiUsageRow, FEATURE_HINT_KEYS, FEATURE_LABEL_KEYS, usageRows } from "./aiUsageModel";
import { useAiUsage } from "./aiUsageStore";

/** Rows enter one after another rather than all at once. */
const ROW_STAGGER_MS = 40;

function Row({ row, index }: { row: AiUsageRow; index: number }) {
  const t = useT();
  const hint = FEATURE_HINT_KEYS[row.feature];
  const daily = row.cappedDaily ? t("aiUsage.capped") : t("aiUsage.remaining", { count: row.dailyRemaining });
  const monthly =
    row.monthlyRemaining === null
      ? null
      : row.cappedMonthly
        ? t("aiUsage.cappedMonthly")
        : t("aiUsage.remainingMonthly", { count: row.monthlyRemaining });
  return (
    <div className="ai-usage-row" style={{ animationDelay: `${index * ROW_STAGGER_MS}ms` }}>
      <div className="ai-usage-row-name">{t(FEATURE_LABEL_KEYS[row.feature])}</div>
      {hint ? <p className="ai-usage-row-hint">{t(hint)}</p> : null}
      <div className="ai-usage-row-top">
        <span className={row.cappedDaily || row.cappedMonthly ? "ai-usage-row-count at-capacity" : "ai-usage-row-count"}>
          {monthly ? `${daily} · ${monthly}` : daily}
        </span>
      </div>
      <div className="quota-bar">
        <div className="quota-bar-track">
          <div className={row.tone ? `quota-bar-fill ${row.tone}` : "quota-bar-fill"} style={{ transform: `scaleX(${row.fraction})` }} />
        </div>
      </div>
    </div>
  );
}

export function AiLimits() {
  const t = useT();
  const { summary, error } = useAiUsage();
  const rows = usageRows(summary);
  let body: ReactNode;
  if (rows.length) body = rows.map((row, index) => <Row key={row.feature} row={row} index={index} />);
  else if (error !== null) body = <p className="ai-usage-empty">{error || t("aiUsage.loadError")}</p>;
  else if (summary) body = <p className="ai-usage-empty">{t("aiUsage.loadError")}</p>;
  else body = <p className="ai-usage-empty">{t("aiUsage.hint")}</p>;
  return (
    <div className="settings-subsection subsection-card badge-protein">
      <div className="settings-subsection-header">
        <span className="subsection-icon-badge">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2.5l2.1 5.9 5.9 2.1-5.9 2.1L12 18.5l-2.1-5.9L4 10.5l5.9-2.1L12 2.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </span>
        <h3>{t("aiUsage.sectionTitle")}</h3>
      </div>
      <p className="settings-hint">{t("aiUsage.hint")}</p>
      <div className="ai-usage-list" id="ai-usage-list" aria-live="polite">
        {body}
      </div>
    </div>
  );
}
