// Settings → AI Limits (UPGRADE_PLAN.md Phase 3.1c): turns GET /ai-usage into
// the rows the list shows. Pure, so the arithmetic is unit-tested without a DOM.

/** Display order: roughly how a user meets these features day to day. Mirrors
 *  backend/services/ai_usage_service.py's feature keys. */
export const AI_FEATURES = ["scan", "scan_describe", "log_correction", "coach_chat", "weekly_recap", "suggest_meals"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export interface AiFeatureUsage {
  feature: string;
  used: number;
  limit: number;
  monthly_used?: number | null;
  monthly_limit?: number | null;
}

export interface AiUsageSummary {
  features?: AiFeatureUsage[];
}

export const FEATURE_LABEL_KEYS = {
  scan: "aiUsage.featureScan",
  scan_describe: "aiUsage.featureScanDescribe",
  log_correction: "aiUsage.featureLogCorrection",
  coach_chat: "aiUsage.featureCoachChat",
  weekly_recap: "aiUsage.featureWeeklyRecap",
  suggest_meals: "aiUsage.featureSuggestMeals",
} as const satisfies Record<AiFeature, string>;

/** Only the two that read alike ("Describe a meal" vs "Coach chat") get a hint. */
export const FEATURE_HINT_KEYS: Partial<Record<AiFeature, "aiUsage.featureScanDescribeHint" | "aiUsage.featureCoachChatHint">> = {
  scan_describe: "aiUsage.featureScanDescribeHint",
  coach_chat: "aiUsage.featureCoachChatHint",
};

export interface AiUsageRow {
  feature: AiFeature;
  dailyRemaining: number;
  cappedDaily: boolean;
  /** null when the feature has no monthly allowance. */
  monthlyRemaining: number | null;
  cappedMonthly: boolean;
  /** Daily use as a 0..1 fraction (the bar shows the allowance that resets soonest). */
  fraction: number;
  tone: "danger" | "warning" | null;
}

export function usageRows(summary: AiUsageSummary | null | undefined): AiUsageRow[] {
  const byFeature = new Map((summary?.features ?? []).map((f) => [f.feature, f]));
  const rows: AiUsageRow[] = [];
  for (const feature of AI_FEATURES) {
    const f = byFeature.get(feature);
    if (!f) continue;
    const cappedDaily = f.limit > 0 && f.used >= f.limit;
    const hasMonthly = f.monthly_limit != null;
    const monthlyLimit = f.monthly_limit ?? 0;
    const monthlyUsed = f.monthly_used ?? 0;
    const fraction = f.limit > 0 ? Math.min(1, f.used / f.limit) : 0;
    rows.push({
      feature,
      dailyRemaining: Math.max(0, f.limit - f.used),
      cappedDaily,
      monthlyRemaining: hasMonthly ? Math.max(0, monthlyLimit - monthlyUsed) : null,
      cappedMonthly: hasMonthly && monthlyUsed >= monthlyLimit,
      fraction,
      tone: cappedDaily ? "danger" : fraction >= 0.8 ? "warning" : null,
    });
  }
  return rows;
}
