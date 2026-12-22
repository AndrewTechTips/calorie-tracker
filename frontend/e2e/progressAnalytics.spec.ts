// The Progress detail sheet's shell and its two analytics blocks, adaptive
// goals (Calories) and the weight forecast (Weight) (UPGRADE_PLAN.md Phase
// 3.4f).
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];
type Insights = Schemas["AnalyticsInsightsResponse"];

const detail = (page: Page) => page.locator("#progress-detail-sheet");
const toast = (page: Page) => page.locator("#toast");
const lockTab = (page: Page, type: string) => page.locator(`#analytics-lock-tabs [data-type="${type}"]`);

const forecast = (over: Partial<Schemas["WeightForecastResponse"]> = {}): Schemas["WeightForecastResponse"] => ({
  data_sufficient: true,
  method: "regression",
  anomaly_window_days: 14,
  current_weight_kg: 80.2,
  bmr_estimate: 1750.4,
  tdee_estimate: 2399.6,
  weekly_rate_kg: -0.4,
  projections: [
    { days: 30, weight_kg: 78.5 },
    { days: 60, weight_kg: 76.9 },
    { days: 90, weight_kg: 75.3 },
  ],
  anomalies: [],
  ...over,
});

const goal = (over: Partial<Schemas["AdaptiveGoalSuggestion"]> = {}): Schemas["AdaptiveGoalSuggestion"] => ({
  reason: "stalled_no_progress",
  suggested_daily_calories: 2099.6,
  suggested_protein: 150,
  suggested_carbs: 220,
  suggested_fats: 70,
  locked_macro: null,
  ...over,
});

function insights(api: { insights: Insights }, over: Partial<Insights> = {}) {
  api.insights = { forecast: forecast(), adaptive_goal: goal(), avg_daily_calories_burned: 0, ...over };
}

async function openTile(page: Page, tile: "calories" | "weight" | "macros" | "training", title: string) {
  await page.locator(`#bento-tile-${tile}`).click();
  await expect(detail(page)).toBeVisible();
  await expect(page.locator("#progress-detail-title")).toHaveText(title);
}

async function closeDetail(page: Page) {
  await detail(page).locator(".progress-detail-close").click();
  await expect(detail(page)).toBeHidden();
}

/** The backend answers a saved lock on its next read. */
async function lockIsRead(page: Page, api: { insights: Insights }, delayFirstMs = 0) {
  let first = true;
  await page.route("**/targets", async (route) => {
    if (first && delayFirstMs) {
      first = false;
      await new Promise((resolve) => setTimeout(resolve, delayFirstMs));
    }
    const body = route.request().postDataJSON() as { locked_macro: Schemas["AdaptiveGoalSuggestion"]["locked_macro"] };
    if (api.insights.adaptive_goal) api.insights.adaptive_goal.locked_macro = body.locked_macro;
    await route.fallback();
  });
}

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

test.describe("Progress → the detail sheet", () => {
  test("each tile opens its own section, titled, as a named dialog; Escape closes it", async ({ page, api: _api }) => {
    await openProgress(page);
    for (const [tile, title] of [
      ["calories", "Calories vs target"],
      ["macros", "Macro consistency"],
      ["weight", "Body weight"],
      ["training", "Training"],
    ] as const) {
      await openTile(page, tile, title);
      const visible = await detail(page)
        .locator(".progress-detail-section")
        .evaluateAll((els) => els.filter((e) => !(e as HTMLElement).hidden).map((e) => (e as HTMLElement).dataset.section));
      expect(visible).toEqual([tile]);
      await expect(detail(page).getByRole("dialog")).toHaveAccessibleName(title);
      await page.keyboard.press("Escape");
      await expect(detail(page)).toBeHidden();
    }
  });

  test("the info button explains the section that is open", async ({ page, api: _api }) => {
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await page.locator("#progress-detail-info-btn").click();
    await expect(page.locator("#card-info-sheet-overlay")).toBeVisible();
    await expect(page.locator("#card-info-sheet-overlay")).toContainText(/weigh/i);
  });
});

test.describe("Progress → Weight: the forecast", () => {
  test("nothing to forecast yet: the empty line only", async ({ page, api: _api }) => {
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-forecast-empty")).toBeVisible();
    await expect(page.locator("#analytics-forecast-empty")).toHaveText("Log your weight at least once to unlock a forecast.");
    await expect(page.locator("#analytics-forecast-content")).toBeHidden();
  });

  test("the stats, the three projections, the line, the method and the excluded days", async ({ page, api }) => {
    insights(api, {
      forecast: forecast({
        anomalies: [
          { date: "2026-11-01", calories: 400, bmr_estimate: 1750, ratio: 0.23 },
          { date: "2026-11-02", calories: 500, bmr_estimate: 1750, ratio: 0.29 },
        ],
      }),
    });
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-forecast-empty")).toBeHidden();
    await expect(page.locator("#analytics-current-weight")).toHaveText("80.2 kg");
    await expect(page.locator("#analytics-bmr")).toHaveText("1750 kcal");
    await expect(page.locator("#analytics-tdee")).toHaveText("2400 kcal");
    await expect(page.locator("#analytics-training-burn-stat")).toHaveCount(0);
    await expect(page.locator("#analytics-training-burn")).toHaveCount(0);
    await expect(page.locator("#analytics-training-burn-note")).toHaveCount(0);
    const tiles = page.locator("#analytics-projection-list .analytics-projection-tile");
    await expect(tiles).toHaveCount(3);
    await expect(tiles.nth(0).locator(".analytics-projection-days")).toHaveText("30 days");
    await expect(tiles.nth(2).locator(".analytics-projection-weight")).toHaveText("75.3 kg");
    const chart = page.locator("#analytics-forecast-chart");
    await expect(chart).toBeVisible();
    await expect(chart.locator("path.chart-line")).toHaveCount(1);
    await expect(chart.locator("circle.chart-dot")).toHaveCount(4);
    await expect(chart.locator("text.chart-label")).toHaveText(["Today", "30d", "60d", "90d"]);
    // Sized to the sheet, not the 320 fallback.
    const box = await chart.boundingBox();
    expect(await chart.getAttribute("viewBox")).toBe(`0 0 ${Math.round(box?.width ?? 0)} 130`);
    await expect(page.locator("#analytics-method-note")).toHaveText("Based on your actual logged trend over the last 14 days.");
    await expect(page.locator("#analytics-anomaly-note")).toBeVisible();
    await expect(page.locator("#analytics-anomaly-note-text")).toHaveText(
      "2 day(s) excluded from this estimate — logged calories looked too low to be a complete day's log.",
    );
  });

  test("the line is drawn at the open sheet's width before a slow refresh lands", async ({ page, api }) => {
    insights(api);
    // Only the boot warm-up answers at once; the refreshes the tab and the
    // sheet ask for take a while.
    let calls = 0;
    await page.route("**/analytics/insights", async (route) => {
      if (calls++ > 0) await new Promise((resolve) => setTimeout(resolve, 4000));
      await route.fallback();
    });
    await openApp(page);
    await expect.poll(() => calls).toBeGreaterThan(0);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await openTile(page, "weight", "Body weight");
    const chart = page.locator("#analytics-forecast-chart");
    await expect(chart).toBeVisible();
    const width = Math.round((await chart.boundingBox())?.width ?? 0);
    expect(width).not.toBe(320);
    await expect(chart).toHaveAttribute("viewBox", `0 0 ${width} 130`, { timeout: 2500 });
  });

  test("a formula estimate counts the training burn; a trend estimate says it already reflects it", async ({ page, api }) => {
    insights(api, { forecast: forecast({ method: "formula" }), avg_daily_calories_burned: 212.6 });
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-training-burn-stat")).toBeVisible();
    await expect(page.locator("#analytics-training-burn")).toHaveText("213 kcal");
    await expect(page.locator("#analytics-training-burn-note")).toHaveText("Included in your maintenance estimate above.");
    await expect(page.locator("#analytics-method-note")).toHaveText(
      "Based on a standard formula — log more weigh-ins over time for a personalized estimate.",
    );
    await expect(page.locator("#analytics-anomaly-note")).toBeHidden();
    await closeDetail(page);
    insights(api, { avg_daily_calories_burned: 212.6 });
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-training-burn-note")).toHaveText(
      "Not counted separately — your trend-based estimate already reflects it.",
    );
  });

  test("a failed fetch falls back to the empty lines", async ({ page, api }) => {
    insights(api);
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-forecast-content")).toBeVisible();
    await closeDetail(page);
    api.failing.add("GET /analytics/insights");
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-forecast-empty")).toBeVisible();
    await expect(page.locator("#analytics-forecast-content")).toBeHidden();
    await expect(toast(page)).not.toContainText("broke");
  });
});

test.describe("Progress → Calories: adaptive goals", () => {
  test("no suggestion yet: the empty line only", async ({ page, api: _api }) => {
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await expect(page.locator("#analytics-adaptive-empty")).toHaveText("Log your weight to get a weekly evaluation of your targets.");
    await expect(page.locator("#analytics-adaptive-content")).toBeHidden();
  });

  for (const [reason, tone, text] of [
    ["on_track", "success", "You're on track — your current targets match your goal."],
    ["stalled_no_progress", "warning", "Progress has stalled — your weight trend is barely moving toward your goal."],
    ["stalled_wrong_direction", "danger", "Your weight is moving the wrong way for your goal."],
    ["drifting", "warning", "Your weight is drifting more than expected for a maintain goal."],
    ["insufficient_data", "info", "Not enough weigh-in history yet for a confident read — here's a starting estimate."],
  ] as const) {
    test(`the verdict "${reason}" reads ${tone}`, async ({ page, api }) => {
      insights(api, { adaptive_goal: goal({ reason }) });
      await openProgress(page);
      await openTile(page, "calories", "Calories vs target");
      const banner = page.locator("#analytics-adaptive-banner");
      await expect(banner).toHaveClass(`status-banner tone-${tone}`);
      await expect(banner).toHaveAttribute("data-tone", tone);
      await expect(page.locator("#analytics-adaptive-banner-text")).toHaveText(text);
      await expect(page.locator("#analytics-adaptive-banner-icon svg")).toHaveCount(1);
    });
  }

  test("the suggested numbers, and the locked macro selected", async ({ page, api }) => {
    insights(api, { adaptive_goal: goal({ locked_macro: "protein" }) });
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await expect(page.locator("#analytics-suggested-calories")).toHaveText("2100 kcal");
    await expect(page.locator("#analytics-suggested-protein")).toHaveText("150 g");
    await expect(page.locator("#analytics-suggested-carbs")).toHaveText("220 g");
    await expect(page.locator("#analytics-suggested-fats")).toHaveText("70 g");
    await expect(page.locator("#analytics-lock-tabs .pill-tab.active")).toHaveCount(1);
    await expect(lockTab(page, "protein")).toHaveClass(/active/);
    await expect(page.locator("#analytics-lock-tabs .pill-tab")).toHaveText(["None", "Protein (g)", "Carbs (g)", "Fats (g)"]);
  });

  test("locking a macro saves it with the rest of the targets and reloads the suggestion", async ({ page, api }) => {
    insights(api);
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await expect(lockTab(page, "")).toHaveClass(/active/);
    const before = api.calls.filter((c) => c === "GET /analytics/insights").length;
    await lockIsRead(page, api, 500);
    await lockTab(page, "carbs").click();
    // At once, and marked as saving until it lands.
    await expect(lockTab(page, "carbs")).toHaveClass(/active/);
    await expect(page.locator("#analytics-lock-tabs")).toHaveClass(/pill-tabs-pending/);
    await expect.poll(() => api.writes.filter((w) => w.key === "PUT /targets").length).toBe(1);
    const sent = api.writes.find((w) => w.key === "PUT /targets")?.body as Record<string, unknown>;
    expect(sent.locked_macro).toBe("carbs");
    expect(sent.daily_calories).toBe(api.targets.daily_calories);
    await expect.poll(() => api.calls.filter((c) => c === "GET /analytics/insights").length).toBe(before + 1);
    await expect(page.locator("#analytics-lock-tabs")).not.toHaveClass(/pill-tabs-pending/);
    await expect(lockTab(page, "carbs")).toHaveClass(/active/);
    // None unlocks.
    await lockTab(page, "").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "PUT /targets").length).toBe(2);
    expect((api.writes.filter((w) => w.key === "PUT /targets")[1]?.body as Record<string, unknown>).locked_macro).toBeNull();
    await expect(lockTab(page, "")).toHaveClass(/active/);
  });

  test("tapping the row's label saves nothing", async ({ page, api }) => {
    insights(api, { adaptive_goal: goal({ locked_macro: "fats" }) });
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await page.getByText("Lock a macro (keeps it fixed, rebalances the rest)").click();
    await page.waitForTimeout(400);
    expect(api.writes.filter((w) => w.key === "PUT /targets")).toHaveLength(0);
    await expect(lockTab(page, "fats")).toHaveClass(/active/);
  });

  test("a lock that fails to save goes back to the saved one and says why", async ({ page, api }) => {
    insights(api, { adaptive_goal: goal({ locked_macro: "fats" }) });
    api.targetsWriteFails = true;
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await lockTab(page, "protein").click();
    await expect(toast(page)).toContainText("boom");
    await expect(lockTab(page, "fats")).toHaveClass(/active/);
    await expect(page.locator("#analytics-lock-tabs .pill-tab.active")).toHaveCount(1);
    await expect(page.locator("#analytics-lock-tabs")).not.toHaveClass(/pill-tabs-pending/);
  });

  test("two quick taps: the second choice is the one that stays", async ({ page, api }) => {
    insights(api);
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    // The first save answers last.
    await lockIsRead(page, api, 600);
    await lockTab(page, "carbs").click();
    await lockTab(page, "fats").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "PUT /targets").length).toBe(2);
    await page.waitForTimeout(900);
    await expect(lockTab(page, "fats")).toHaveClass(/active/);
    await expect(page.locator("#analytics-lock-tabs .pill-tab.active")).toHaveCount(1);
  });

  test("applying the suggestion saves it, says so, and the dashboard follows", async ({ page, api }) => {
    insights(api);
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    let release: () => void = () => {};
    await page.route("**/analytics/apply-adaptive-goal", async (route) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fallback();
    });
    await page.locator("#analytics-apply-btn").click();
    await expect(page.locator("#analytics-apply-btn")).toBeDisabled();
    release();
    await expect(toast(page)).toContainText("Targets updated.");
    expect(api.writes.filter((w) => w.key === "POST /analytics/apply-adaptive-goal")).toHaveLength(1);
    await expect(page.locator("#analytics-apply-btn")).toBeEnabled();
    expect(api.targets.daily_calories).toBe(2099.6);
  });

  test("a failed apply says why and the button works again", async ({ page, api }) => {
    insights(api);
    api.failing.add("POST /analytics/apply-adaptive-goal");
    await openProgress(page);
    await openTile(page, "calories", "Calories vs target");
    await page.locator("#analytics-apply-btn").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(page.locator("#analytics-apply-btn")).toBeEnabled();
  });
});

test.describe("Progress → analytics in Romanian", () => {
  test.use({ lang: "ro" });
  test("both blocks follow the language", async ({ page, api }) => {
    insights(api, { forecast: forecast({ method: "formula" }), avg_daily_calories_burned: 100 });
    await openProgress(page);
    await page.locator("#bento-tile-weight").click();
    await expect(page.locator("#analytics-forecast-chart text.chart-label").first()).toHaveText("Azi");
    await expect(page.locator("#analytics-projection-list .analytics-projection-days").first()).toHaveText("30 zile");
    await expect(page.locator("#analytics-training-burn-note")).toHaveText("Inclusă în estimarea de menținere de mai sus.");
    await closeDetail(page);
    await page.locator("#bento-tile-calories").click();
    await expect(page.locator("#analytics-apply-btn")).toHaveText("Aplică obiectivele sugerate");
    await expect(lockTab(page, "")).toHaveText("Niciunul");
  });
});

test.describe("Progress → analytics at sign-out", () => {
  test("the next account does not see this one's forecast or suggestion", async ({ page, api }) => {
    insights(api);
    await openProgress(page);
    await openTile(page, "weight", "Body weight");
    await expect(page.locator("#analytics-forecast-content")).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(detail(page)).toBeHidden();
    await expect(page.getByText("80.2 kg", { exact: true })).toHaveCount(0);
    await expect(page.getByText("2100 kcal", { exact: true })).toHaveCount(0);
  });
});
