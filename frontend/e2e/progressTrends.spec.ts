// The Progress tab's Calories and Macros detail sections and the "About this
// card" sheet (UPGRADE_PLAN.md Phase 3.4b).
//
// The week is built FROM the food logs: app.js re-derives the trends' daily
// totals from state.logs on every render (progress.js's syncLiveTotals), so a
// GET /trends answer that disagreed with the logs would be overwritten.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const TARGET = 2200; // fixtures.targets.daily_calories
const TODAY = new Date().toISOString().slice(0, 10);
/** n days before today, as YYYY-MM-DD. */
const dateAgo = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const shortDate = (date: string, locale = "en-US") =>
  new Date(`${date}T00:00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" });
const weekday = (date: string, locale = "en-US") => new Date(`${date}T00:00:00`).toLocaleDateString(locale, { weekday: "short" });

let logId = 0;
const food = (
  name: string,
  daysAgo: number,
  calories: number,
  protein: number,
  carbs: number,
  fats: number,
  fiber: number,
): Schemas["DailyLogResponse"] => ({
  id: `l${++logId}`,
  food_name: name,
  weight_g: 100,
  calories,
  protein,
  carbs,
  fats,
  fiber,
  sodium: 0,
  sugar: 0,
  source: "manual",
  custom_food_saved: false,
  workout_tag: "regular",
  log_date: dateAgo(daysAgo),
  logged_at: `${dateAgo(daysAgo)}T12:00:00Z`,
});

/** Six days back to today: nothing 6 days ago, an over day, a short day the
 *  streak freeze bridges, three days on target, and nothing yet today. */
function weekLogs() {
  return [
    food("Pizza", 5, 2600, 90, 300, 110, 5),
    food("Salad", 4, 1000, 40, 80, 50, 12),
    food("Chicken rice", 3, 1400, 110, 150, 30, 6),
    food("Oats", 3, 800, 30, 130, 15, 10),
    food("Chicken rice", 2, 1400, 110, 150, 30, 6),
    food("Pizza", 2, 750, 25, 90, 28, 2),
    food("Chicken rice", 1, 1400, 110, 150, 30, 6),
    food("Oats", 1, 700, 25, 110, 12, 9),
  ];
}

/** What GET /trends answers for those logs: the backend's own aggregation. */
function trendsFor(logs: Schemas["DailyLogResponse"][]): Schemas["TrendsResponse"] {
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => {
    const date = dateAgo(n);
    const rows = logs.filter((l) => l.log_date === date);
    const sum = (k: "calories" | "protein" | "carbs" | "fats") => rows.reduce((s, l) => s + l[k], 0);
    const calories = sum("calories");
    return {
      date,
      calories,
      protein: sum("protein"),
      carbs: sum("carbs"),
      fats: sum("fats"),
      water_ml: 0,
      calories_burned: 0,
      adherent: rows.length > 0 && Math.abs(calories - TARGET) <= TARGET * 0.1,
    };
  });
  return { days, streak: 3 };
}

const detail = (page: Page) => page.locator("#progress-detail-sheet");
const chart = (page: Page) => page.locator("#calorie-trend-chart");
const history = (page: Page) => page.locator("#day-history-list");
const cardInfo = (page: Page) => page.locator("#card-info-sheet-overlay");

/** The detail sheet is still static markup (until 3.4f) and has no Escape
 *  handling of its own: its close button is the way out. */
async function closeDetail(page: Page) {
  await page.locator("#progress-detail-sheet .progress-detail-close").click();
  await expect(detail(page)).toBeHidden();
}

/** The collapsed list shows its first three rows whole: measured while the
 *  sheet was hidden, it would be clipped to a sliver. */
async function expectThreeRowsShown(page: Page, listId: string) {
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const list = document.getElementById(id);
        const third = list?.children[2];
        if (!list || !third) return "missing";
        const listBox = list.getBoundingClientRect();
        const rowBox = third.getBoundingClientRect();
        return rowBox.height > 0 && rowBox.bottom <= listBox.bottom + 1 ? "shown" : `clipped at ${Math.round(listBox.height)}px`;
      }, listId),
    )
    .toBe("shown");
}

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

async function openDetail(page: Page, tile: "calories" | "macros", title: string) {
  await page.locator(`#bento-tile-${tile}`).click();
  await expect(detail(page)).toBeVisible();
  await expect(page.locator("#progress-detail-title")).toHaveText(title);
}

function seed(api: { logs: Schemas["DailyLogResponse"][]; trends: Schemas["TrendsResponse"] }) {
  api.logs = weekLogs();
  api.trends = trendsFor(api.logs);
}

test.describe("Progress → Calories", () => {
  test("the chart: one bar per logged day, the over day marked, the target and the average", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await expect(chart(page).locator("rect.chart-bar-bg")).toHaveCount(7);
    await expect(chart(page).locator("rect.chart-bar")).toHaveCount(5);
    await expect(chart(page).locator("rect.chart-bar.over")).toHaveCount(1);
    await expect(chart(page).locator("rect.chart-bar.over")).toHaveAttribute("fill", "url(#barGradOver)");
    await expect(chart(page).locator("defs linearGradient#barGradOver stop")).toHaveCount(2);
    await expect(chart(page).locator("defs linearGradient#barGradUnder stop")).toHaveCount(2);
    // Nothing logged today: no today bar, but today's label is still marked.
    await expect(chart(page).locator("rect.today-bar")).toHaveCount(0);
    await expect(chart(page).locator("text.chart-value-label")).toHaveText(["2,600", "1,000", "2,200", "2,150", "2,100"]);
    await expect(chart(page).locator("text.chart-value-label.over")).toHaveText("2,600");
    await expect(chart(page).locator("text.chart-label")).toHaveText([6, 5, 4, 3, 2, 1, 0].map((n) => weekday(dateAgo(n))));
    await expect(chart(page).locator("text.chart-label.today")).toHaveText(weekday(TODAY));
    await expect(chart(page).locator("line.chart-target")).toHaveCount(1);
    await expect(chart(page).locator("text.chart-target-label")).toHaveText("2,200");
    await expect(page.locator("#calorie-avg-stat")).toHaveText("Avg: 2,010 / 2,200");
    await expect(page.locator("#progress-calorie-chart-root .chart-legend")).toContainText("Under target");
    // Drawn while the sheet was closed (no width), measured again on open.
    await expect
      .poll(() =>
        chart(page).evaluate((svg) => {
          const box = svg.getBoundingClientRect();
          return Number(svg.getAttribute("viewBox")?.split(" ")[2]) === Math.round(box.width) && box.width > 0;
        }),
      )
      .toBe(true);
  });

  test("the chart with nothing logged: tracks and the target, no bars, no average", async ({ page, api }) => {
    api.trends = trendsFor([]);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await expect(chart(page).locator("rect.chart-bar-bg")).toHaveCount(7);
    await expect(chart(page).locator("rect.chart-bar")).toHaveCount(0);
    await expect(chart(page).locator("text.chart-target-label")).toHaveText("2,200");
    await expect(page.locator("#calorie-avg-stat")).toHaveText("");
  });

  test("the daily history: newest first, a glyph per status, the frozen day, the macros", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    const rows = history(page).locator(".day-history-item");
    await expect(rows).toHaveCount(7);
    await expect(rows.locator(".log-item-name")).toHaveText(["Today", ...[1, 2, 3, 4, 5, 6].map((n) => shortDate(dateAgo(n)))]);
    const statuses = await rows.evaluateAll((els) => els.map((el) => el.querySelector(".day-history-status-icon")?.className));
    expect(statuses).toEqual(
      ["none", "adherent", "adherent", "adherent", "frozen", "off", "none"].map((s) => `log-item-icon day-history-status-icon status-${s}`),
    );
    await expect(rows.nth(0)).toHaveClass("log-item day-history-item today");
    await expect(rows.nth(1)).toHaveClass(/^log-item day-history-item status-adherent( is-inserted)?$/);
    await expect(rows.nth(4)).toHaveClass(/status-frozen/);
    await expect(rows.nth(5)).toHaveClass(/status-off/);
    await expect(rows.nth(6)).not.toHaveClass(/status-/);
    await expect(rows.nth(0).locator(".log-item-meta")).toHaveText(`${shortDate(TODAY)} · No logs`);
    await expect(rows.nth(0).locator(".day-history-cal")).toHaveText("—");
    await expect(rows.nth(1).locator(".log-item-meta")).toHaveText("P135 C260 F42");
    await expect(rows.nth(1).locator(".day-history-cal-value")).toHaveText("2,100");
    await expect(rows.nth(1).locator(".day-history-cal-target")).toHaveText("/ 2,200 kcal");
    await expect(rows.nth(5).locator(".day-history-cal-value")).toHaveText("2,600");
    // Each status has its own glyph, never colour alone.
    const glyphs = await rows.evaluateAll((els) => els.map((el) => el.querySelector("svg")?.innerHTML));
    expect(new Set(glyphs).size).toBe(4);
    await expect(page.locator("#day-history-list-toggle")).toBeVisible();
    await expectThreeRowsShown(page, "day-history-list");
    await expect(page.locator("#day-history-list-toggle")).toHaveText("Show 4 more");
    await page.locator("#day-history-list-toggle").click();
    await expect(history(page)).toHaveClass(/expanded/);
    await expect(page.locator("#day-history-list-toggle")).toHaveText("Show less");
  });

  test("a row opens that day's entries", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await history(page).locator(".day-history-item").nth(2).click();
    const dayDetail = page.locator("#day-detail-sheet");
    await expect(dayDetail).toBeVisible();
    await expect(page.locator("#day-detail-title")).toHaveText(shortDate(dateAgo(2)));
    await expect(dayDetail).toContainText("Chicken rice");
    await expect(dayDetail).toContainText("Pizza");
  });

  test("logging a food updates today's row, the chart and the average", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await expect(history(page).locator(".day-history-item").first().locator(".day-history-cal")).toHaveText("—");
    await closeDetail(page);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    const sheet = page.locator("#manual-sheet");
    await sheet.locator("#manual-name").fill("Greek yogurt");
    const field = (name: string) => sheet.locator(`.ingredient-input[data-field="${name}"]`).first();
    await field("weight_g").fill("200");
    await field("protein").fill("20");
    await field("carbs").fill("7");
    await field("fats").fill("4");
    await field("calories").fill("146");
    await sheet.locator("#manual-submit-btn").click();
    await expect(sheet).toBeHidden();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await openDetail(page, "calories", "Calories vs target");
    const todayRow = history(page).locator(".day-history-item").first();
    await expect(todayRow.locator(".day-history-cal-value")).toHaveText("146");
    await expect(todayRow.locator(".log-item-meta")).toHaveText(`${shortDate(TODAY)} · P20 C7 F4`);
    await expect(chart(page).locator("rect.chart-bar.today-bar")).toHaveCount(1);
    await expect(chart(page).locator("text.chart-value-label.today")).toHaveText("146");
    await expect(page.locator("#calorie-avg-stat")).toHaveText("Avg: 1,699 / 2,200");
  });
});

test.describe("Progress → Macros", () => {
  test("one row per macro: the % of target, the average, the days on target", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    const rows = page.locator("#macro-consistency .mc-row");
    await expect(rows).toHaveCount(4);
    await expect(rows.locator(".mc-row-label")).toHaveText(["Protein", "Carbs", "Fats", "Fiber"]);
    await expect(rows.locator(".mc-row-pct")).toHaveText(["72%", "97%", "87%", "37%"]);
    await expect(rows.nth(0).locator(".mc-row-meta > span:not([aria-hidden])")).toHaveText(["108g avg of 150g", "3/5 days on target"]);
    await expect(rows.nth(1).locator(".mc-row-meta > span:not([aria-hidden])")).toHaveText(["232g avg of 240g", "3/5 days on target"]);
    await expect(rows.nth(2).locator(".mc-row-meta > span:not([aria-hidden])")).toHaveText(["61g avg of 70g", "4/5 days on target"]);
    await expect(rows.nth(3).locator(".mc-row-meta > span:not([aria-hidden])")).toHaveText(["11g avg of 30g", "0/5 days on target"]);
    await expect(rows.nth(0).locator(".mc-bar-fill")).toHaveAttribute("data-macro", "protein");
    const transforms = await rows.locator(".mc-bar-fill").evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform));
    expect(transforms).toEqual(["scaleX(0.72)", "scaleX(0.97)", "scaleX(0.87)", "scaleX(0.37)"]);
    // A style property set through the CSSOM, which the CSP allows; never an
    // inline style attribute parsed from markup.
    await expect(page.locator("#macro-consistency-insight")).toHaveText(
      "Fiber is your biggest opportunity this week — on target only 0/5 days.",
    );
    await expect(page.locator("#macro-consistency-stat")).toHaveText("73% avg");
  });

  test("a budget blown most days names the food behind it", async ({ page, api }) => {
    api.logs = [1, 2, 3].flatMap((n) => [food("Pasta", n, 1500, 110, 280, 30, 20), food("Bread", n, 700, 40, 120, 10, 12)]);
    api.trends = trendsFor(api.logs);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    await expect(page.locator("#macro-consistency-insight")).toHaveText(
      "Carbs ran over target most days, mostly from Pasta — that's the easiest place to dial back.",
    );
    // 167% of the carb budget: the figure says so, the bar stops at full.
    const carbs = page.locator("#macro-consistency .mc-row").nth(1);
    await expect(carbs.locator(".mc-row-pct")).toHaveText("167%");
    expect(await carbs.locator(".mc-bar-fill").evaluate((el) => (el as HTMLElement).style.transform)).toBe("scaleX(1)");
  });

  test("nothing logged: dashes, no insight, no stat, the top foods' empty state", async ({ page, api }) => {
    api.trends = trendsFor([]);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    await expect(page.locator("#macro-consistency .mc-row-pct")).toHaveText(["—", "—", "—", "—"]);
    await expect(page.locator("#macro-consistency .mc-row").first().locator(".mc-row-meta")).toContainText("No logs");
    await expect(page.locator("#macro-consistency-insight")).toHaveText("");
    await expect(page.locator("#macro-consistency-stat")).toHaveText("");
    await expect(page.locator("#top-foods-list .top-food-item")).toHaveCount(0);
    await expect(page.locator("#top-foods-empty")).toBeVisible();
    await expect(page.locator("#top-foods-empty")).toHaveText("Nothing logged in this window yet.");
    await expect(page.locator("#top-foods-list-toggle")).toBeHidden();
  });

  test("the top foods: ranked by calories, a calorie-weighted macro bar, the share and the count", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    await expect(page.locator("#top-foods-empty")).toBeHidden();
    const items = page.locator("#top-foods-list .top-food-item");
    await expect(items).toHaveCount(4);
    await expect(items.locator(".top-food-name")).toHaveText(["Chicken rice", "Pizza", "Oats", "Salad"]);
    await expect(items.locator(".top-food-value")).toHaveText(["4,200 kcal", "3,350 kcal", "1,500 kcal", "1,000 kcal"]);
    await expect(items.locator(".top-food-rank")).toHaveText(["1", "2", "3", "4"]);
    await expect(items.nth(0).locator(".top-food-rank")).toHaveClass("top-food-rank rank-1");
    await expect(items.nth(0).locator(".top-food-meta > span:not([aria-hidden])")).toHaveText(["42% of calories", "logged 3×", "~1400 kcal/serving"]);
    await expect(items.nth(0).locator(".top-food-macro-bar")).toHaveAttribute("aria-label", "330g protein, 450g carbs, 90g fats");
    const widths = await items
      .nth(0)
      .locator(".seg")
      .evaluateAll((els) => els.map((el) => Number.parseFloat((el as HTMLElement).style.width).toFixed(2)));
    // 1320 + 1800 + 810 kcal from protein, carbs and fat.
    expect(widths).toEqual([((1320 / 3930) * 100).toFixed(2), ((1800 / 3930) * 100).toFixed(2), ((810 / 3930) * 100).toFixed(2)]);
    await expectThreeRowsShown(page, "top-foods-list");
    await expect(page.locator("#top-foods-list-toggle")).toHaveText("Show 1 more");
  });

  test("a food name is shown as text, never parsed as markup", async ({ page, api }) => {
    api.logs = [food('<img src=x onerror="window.__xss=1">', 1, 500, 10, 10, 10, 1)];
    api.trends = trendsFor(api.logs);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    await expect(page.locator("#top-foods-list .top-food-name")).toHaveText('<img src=x onerror="window.__xss=1">');
    await expect(page.locator("#top-foods-list img")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });
});

test.describe("Progress → the About this card sheet", () => {
  test("the detail sheet's ⓘ explains that section, and closing it leaves the section open", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await page.locator("#progress-detail-info-btn").click();
    const dialog = cardInfo(page).getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName("Calories vs. Target");
    await expect(page.locator("#card-info-sheet-title")).toHaveText("Calories vs. Target");
    await expect(page.locator("#card-info-sheet-body")).toContainText("Compares what you actually ate each day");
    await expect(page.locator("#card-info-sheet-icon")).toHaveAttribute("data-accent", "calories");
    await expect(page.locator("#card-info-sheet-icon svg")).toHaveCount(1);
    await cardInfo(page).getByRole("button", { name: "Close" }).click();
    await expect(cardInfo(page)).toBeHidden();
    await expect(detail(page)).toBeVisible();
    // Escape closes the top sheet only.
    await page.locator("#progress-detail-info-btn").click();
    await expect(cardInfo(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(cardInfo(page)).toBeHidden();
    await expect(detail(page)).toBeVisible();
  });

  test("each section gets its own explainer", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    for (const [tile, title, info, accent] of [
      ["macros", "Macro consistency", "Macro Consistency", "macros"],
      ["weight", "Body weight", "Body Weight", "weight"],
    ] as const) {
      await page.locator(`#bento-tile-${tile}`).click();
      await expect(page.locator("#progress-detail-title")).toHaveText(title);
      await page.locator("#progress-detail-info-btn").click();
      await expect(page.locator("#card-info-sheet-title")).toHaveText(info);
      await expect(page.locator("#card-info-sheet-icon")).toHaveAttribute("data-accent", accent);
      await page.keyboard.press("Escape");
      await expect(cardInfo(page)).toBeHidden();
      await closeDetail(page);
    }
  });

  test("the Milestones ⓘ on the tab itself opens it too", async ({ page, api: _api }) => {
    await openProgress(page);
    await page.locator('#view-progress .card-info-btn[data-info-key="achievements"]').click();
    await expect(page.locator("#card-info-sheet-title")).toHaveText("Milestones");
    await expect(page.locator("#card-info-sheet-body")).toContainText("Small rewards for showing up consistently");
    await expect(page.locator("#card-info-sheet-icon")).toHaveAttribute("data-accent", "achievements");
    await page.locator("#card-info-sheet-overlay").click({ position: { x: 10, y: 10 } });
    await expect(cardInfo(page)).toBeHidden();
  });
});

test.describe("Progress → Calories and Macros: a language switch", () => {
  test("weekday labels, rows and copy follow the language, even for a chart drawn before the switch", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "calories", "Calories vs target");
    await expect(chart(page).locator("text.chart-label").last()).toHaveText(weekday(TODAY));
    await closeDetail(page);
    await page.evaluate(() => document.getElementById("settings-btn")?.click());
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await openDetail(page, "calories", "Calorii vs obiectiv");
    await expect(chart(page).locator("text.chart-label")).toHaveText([6, 5, 4, 3, 2, 1, 0].map((n) => weekday(dateAgo(n), "ro-RO")));
    await expect(page.locator("#calorie-avg-stat")).toHaveText(/^Medie: /);
    await expect(page.locator("#progress-calorie-chart-root .chart-legend")).toContainText("Sub obiectiv");
    await expect(detail(page).locator(".pd-block-title").first()).toHaveText("Istoric zilnic");
    await expect(history(page).locator(".log-item-name").first()).toHaveText("Azi");
    await expect(history(page).locator(".log-item-name").nth(1)).toHaveText(shortDate(dateAgo(1), "ro-RO"));
    await page.locator("#progress-detail-info-btn").click();
    await expect(page.locator("#card-info-sheet-title")).toHaveText("Calorii vs. Țintă");
  });
});

test.describe("Progress → Calories and Macros in Romanian", () => {
  test.use({ lang: "ro" });
  test("the macro rows, the insight and the top foods", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "macros", "Consecvență macro");
    await expect(page.locator("#macro-consistency .mc-row").first().locator(".mc-row-meta > span:not([aria-hidden])")).toHaveText(["108g medie din 150g", "3/5 zile în limită"]);
    await expect(page.locator("#macro-consistency-stat")).toHaveText("73% medie");
    await expect(page.locator("#top-foods-list .top-food-item").first().locator(".top-food-meta > span:not([aria-hidden])")).toHaveText(["42% din calorii", "înregistrat de 3×", "~1400 kcal/porție"]);
    await expect(detail(page).locator(".pd-block-title")).toContainText(["Top Contribuitori Calorici"]);
  });
});

test.describe("Progress → Calories and Macros at sign-out", () => {
  test("the next account does not inherit this one's week, foods or the open explainer", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await openDetail(page, "macros", "Macro consistency");
    await page.locator("#progress-detail-info-btn").click();
    await expect(cardInfo(page)).toBeVisible();
    await page.evaluate(() => document.getElementById("settings-btn")?.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(cardInfo(page)).toBeHidden();
    await expect(detail(page)).toBeHidden();
    await expect(page.locator("#top-foods-list .top-food-item")).toHaveCount(0);
    await expect(page.locator("#macro-consistency .mc-row")).toHaveCount(0);
    await expect(history(page).locator(".day-history-item")).toHaveCount(0);
    await expect(page.locator("#calorie-avg-stat")).toHaveText("");
  });
});
