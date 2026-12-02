import { describe, expect, it } from "vitest";
import { AI_FEATURES, usageRows } from "../../src/settings/aiUsageModel";

const f = (feature: string, used: number, limit: number, monthly?: [number, number]) => ({
  feature,
  used,
  limit,
  ...(monthly ? { monthly_used: monthly[0], monthly_limit: monthly[1] } : {}),
});

describe("AI usage rows", () => {
  it("follows the display order, not the server's, and drops unknown features", () => {
    const rows = usageRows({ features: [f("suggest_meals", 0, 8), f("mystery", 1, 2), f("scan", 1, 8)] });
    expect(rows.map((r) => r.feature)).toEqual(["scan", "suggest_meals"]);
    expect(AI_FEATURES[0]).toBe("scan");
  });

  it("counts what is left and never goes below zero", () => {
    const [row] = usageRows({ features: [f("scan", 10, 8)] });
    expect(row).toMatchObject({ dailyRemaining: 0, cappedDaily: true, fraction: 1, tone: "danger" });
  });

  it("warns from 80% of the day's allowance", () => {
    expect(usageRows({ features: [f("scan", 6, 8)] })[0]?.tone).toBeNull();
    expect(usageRows({ features: [f("scan", 7, 8)] })[0]).toMatchObject({ tone: "warning", dailyRemaining: 1 });
  });

  it("a zero allowance is empty, not full or capped", () => {
    expect(usageRows({ features: [f("scan", 0, 0)] })[0]).toMatchObject({ fraction: 0, cappedDaily: false, tone: null });
  });

  it("carries the monthly allowance only where there is one", () => {
    const [scan, recap] = usageRows({ features: [f("scan", 1, 8), f("weekly_recap", 1, 2, [8, 8])] });
    expect(scan).toMatchObject({ monthlyRemaining: null, cappedMonthly: false });
    expect(recap).toMatchObject({ monthlyRemaining: 0, cappedMonthly: true, cappedDaily: false });
  });

  it("an empty or missing summary has no rows", () => {
    expect(usageRows(null)).toEqual([]);
    expect(usageRows({})).toEqual([]);
  });
});
