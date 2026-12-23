// A row that scrolls sideways must not hold on to a finger going up or down
// (UPGRADE_PLAN.md 6.3), and what is behind an open sheet rests (6.1).
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test, USER_ID } from "./fixtures";
import { dateAgo, seed, weekLogs } from "./progressWeek";

type Schemas = components["schemas"];

const LAST_WEEKS = [7, 14, 21, 28];
function monday(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const week = (key: string) => {
  const start = new Date(`${key}T00:00:00Z`).getTime();
  const days = Array.from({ length: 7 }, (_, i) => ({ date: new Date(start - (7 - i) * 86_400_000).toISOString().slice(0, 10), adherent: i < 4, logged: true }));
  return {
    key,
    startDate: days[0]?.date,
    endDate: days[6]?.date,
    savedAt: 1,
    days,
    score: 40,
    tierKey: "Rolling",
    onTrack: 4,
    judged: 7,
    headline: { key: "progress.weekHeadlineOnTrack", vars: { count: 4 } },
    nudgeKey: "progress.weekNudgeBuilding",
    dismissed: true,
    lang: "en",
  };
};

const recipe = (i: number) =>
  ({
    id: `r${i}`,
    name: `Recipe ${i}`,
    icon: "bowl",
    tags: ["romanian", "cut", "bulk"].slice(0, 1 + (i % 3)),
    calories: 400 + i,
    protein: 30,
    carbs: 40,
    fats: 12,
    fiber: 5,
    prep_minutes: 25,
    weight_g: 350,
    servings: 1,
    image_url: null,
    tagline: null,
    ingredients: [],
    instructions: [],
  }) as Schemas["RecipeResult"];

const savedMeal = (i: number) =>
  ({
    id: `m${i}`,
    name: `Meal ${i}`,
    weight_g: 200,
    calories: 300 + i * 10,
    protein: 30,
    carbs: 30,
    fats: 10,
    fiber: 2,
    type: "meal",
    servings: 1,
    created_at: "2026-11-01T10:00:00Z",
  }) as Schemas["SavedMealResponse"];

const scrollTop = (page: Page, root: string) => page.evaluate((r) => document.querySelector(r)?.scrollTop ?? 0, root);

/** A real finger, dragged `dx`/`dy` from the middle of the element. */
async function drag(page: Page, selector: string, dx: number, dy: number) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not on screen`);
  const x = Math.min(Math.max(box.x + box.width / 2, 200), 300);
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(80); // no fling
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(150);
  await cdp.detach();
}

/** The row in the middle of its scroller, which is itself mid-way. */
async function centre(page: Page, row: string) {
  await page.locator(row).first().evaluate((e) => {
    e.scrollIntoView({ block: "center" });
    e.scrollLeft = 0;
  });
  await page.waitForTimeout(200);
}

/** Up and down moves the page; sideways, even a little slanted, moves the row
 *  and not the page. */
async function lettingThePageScroll(page: Page, row: string, root = "#app") {
  await centre(page, row);
  const before = await scrollTop(page, root);
  const direction = before > 130 ? 1 : -1;
  await drag(page, row, 0, 120 * direction);
  expect(Math.abs((await scrollTop(page, root)) - before), `${row}: the page follows the finger`).toBeGreaterThan(80);

  await centre(page, row);
  const wide = await page.locator(row).first().evaluate((e) => e.scrollWidth - e.clientWidth);
  if (wide < 40) return;
  const still = await scrollTop(page, root);
  // Past half a card, or it snaps back to where it was.
  await drag(page, row, -150, 24);
  expect(await page.locator(row).first().evaluate((e) => e.scrollLeft), `${row}: the row follows the finger`).toBeGreaterThan(20);
  expect(Math.abs((await scrollTop(page, root)) - still), `${row}: the page holds still`).toBeLessThan(3);
}

test.beforeEach(({ api }) => {
  seed(api);
  api.logs = weekLogs();
  api.recipes = Array.from({ length: 14 }, (_, i) => recipe(i));
  api.savedMeals = Array.from({ length: 12 }, (_, i) => savedMeal(i));
});

test.describe("rows that scroll sideways", () => {
  test("Progress: from the milestones and the past weeks the page scrolls", async ({ page }) => {
    await page.addInitScript(([key, value]) => localStorage.setItem(key as string, value as string), [
      `ironlog_week_history:${USER_ID}`,
      JSON.stringify({ v: 1, seededKey: monday(dateAgo(7)), weeks: LAST_WEEKS.map((n) => week(monday(dateAgo(n)))) }),
    ]);
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await page.waitForTimeout(600);
    await lettingThePageScroll(page, ".milestone-shelf");
    await lettingThePageScroll(page, "#past-weeks-list");
  });

  test("Progress → Calories: from the suggested targets the sheet scrolls", async ({ page, api }) => {
    api.insights = {
      forecast: { data_sufficient: false, method: "regression", anomaly_window_days: 14, projections: [], anomalies: [] },
      adaptive_goal: { reason: "stalled_no_progress", suggested_daily_calories: 2099, suggested_protein: 150, suggested_carbs: 220, suggested_fats: 70, locked_macro: null },
      avg_daily_calories_burned: 0,
    } as unknown as typeof api.insights;
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await page.locator("#bento-tile-calories").click();
    await expect(page.locator("#progress-detail-sheet .analytics-stat-row").first()).toBeVisible();
    await page.waitForTimeout(500);
    await lettingThePageScroll(page, "#progress-detail-sheet .analytics-stat-row", "#progress-detail-sheet .sheet");
  });

  test("Pantry and Discover: from their shelves the page scrolls", async ({ page }) => {
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect(page.locator(".ready-now-strip .ready-card").first()).toBeVisible();
    await page.waitForTimeout(500);
    await lettingThePageScroll(page, ".ready-now-strip");
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(page.locator(".discover-shelf-strip .discover-card").first()).toBeVisible();
    await page.waitForTimeout(500);
    await lettingThePageScroll(page, ".discover-shelf-strip");
  });
});

test.describe("behind an open sheet", () => {
  const filters = (page: Page) =>
    page.evaluate(() => {
      const of = (selector: string, pseudo?: string) => {
        const e = document.querySelector(selector);
        return e ? getComputedStyle(e, pseudo).backdropFilter : "missing";
      };
      return {
        ring: of("#app .gauge-cluster"),
        water: of("#app .water-card"),
        bar: of(".bottom-nav", "::before"),
        scrim: of(".sheet-overlay:not([hidden])"),
        sheet: of(".sheet-overlay:not([hidden]) .sheet"),
      };
    });

  test("the page's cards and the bar stop blurring; the sheet's blur stays; all of it comes back", async ({ page }) => {
    await openApp(page);
    await expect(page.locator("#app .water-card")).toBeVisible();
    const open = { ring: "blur(14px) saturate(1.5)", water: "blur(12px) saturate(1.4)", bar: "blur(24px) saturate(1.5)" };
    const rest = { ring: "saturate(1.5)", water: "saturate(1.4)", bar: "saturate(1.5)" };
    expect(await filters(page)).toMatchObject(open);
    await page.locator("#settings-btn").click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    expect(await filters(page)).toEqual({ ...rest, scrim: "blur(4px)", sheet: expect.stringContaining("blur(") });
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    expect(await filters(page)).toMatchObject(open);
  });
});
