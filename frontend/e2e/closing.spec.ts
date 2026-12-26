// The end of the day, and coming back after a few.
// What counts as having gone well: tests/unit/closing.test.ts.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { dateAgo, food, seed } from "./progressWeek";

const good = (page: Page) => page.locator("#end-day-good li");
const line = (page: Page) => page.locator("#status-banner-text");
const at = async (page: Page, hour: number) => {
  const time = new Date();
  time.setHours(hour, 0, 0, 0);
  await page.clock.setFixedTime(time);
};
const eaten = (api: MockApi, daysAgo: number[]) => {
  api.targets.recent_days = daysAgo.map((n) => ({ date: dateAgo(n), calories: 2150, target: 2200 }));
};

test.describe("the summary", () => {
  test("says what went well, then tomorrow's target, which stays in Ollie's words", async ({ page, api }) => {
    seed(api, [0, 1, 2, 3].map((n) => food("Dinner", n, 2150, 160, 200, 60, 10)));
    eaten(api, [1, 2, 3]);
    Object.assign(api.targets, { temp_calorie_override: 2000, temp_override_date: dateAgo(-1) });
    await openApp(page);
    await page.locator("#end-day-btn").click();
    await expect(good(page)).toHaveText(["Right around your calorie target", "4 days in a row on target", "Protein goal reached"]);
    await expect(page.locator("#end-day-tomorrow")).toHaveText("Tomorrow2,000 kcal, 150 g protein");
    await page.locator("#end-day-done-btn").click();
    await expect(line(page)).toHaveText("That's today done. Tomorrow: 2,000 kcal and 150 g of protein.");
  });

  test("of a day far over is not a telling-off", async ({ page, api }) => {
    api.targets.goal_type = "cut";
    seed(api, [food("Feast", 0, 3400, 60, 300, 140, 5)]);
    await openApp(page);
    await page.locator("#end-day-btn").click();
    await expect(good(page)).toHaveText(["You kept track of what you ate"]);
    await expect(page.locator("#end-day-calories")).toHaveText("3,400 / 2,200");
    await expect(page.locator("#end-day-sheet")).not.toContainText(/over|past|deficit/);
  });

  test("of a day with nothing in it", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#end-day-btn").click();
    await expect(page.locator("#end-day-quiet")).toHaveText("A quiet day. Tomorrow is a new one.");
    await expect(good(page)).toHaveCount(0);
  });

  for (const [hour, stands] of [[14, false], [20, true]] as const)
    test(`at ${hour}:00 its button ${stands ? "stands out" : "does not"}`, async ({ page, api }) => {
      seed(api, [food("Lunch", 0, 700, 40, 60, 20, 5)]);
      await at(page, hour);
      await openApp(page);
      await expect(page.locator("#end-day-btn")).toHaveClass(stands ? /is-evening/ : "section-action-btn");
    });

  for (const lang of ["en", "ro"] as const)
    for (const [width, height] of [[412, 860], [390, 844], [360, 640], [320, 640], [280, 653]] as const)
      test.describe(`${lang} at ${width}`, () => {
        test.use({ lang, viewport: { width, height } });
        test("every figure is whole", async ({ page, api }) => {
          seed(api, [food("Dinner", 0, 2150, 160, 200, 60, 32)]);
          api.targets.daily_carbs = 1050;
          api.waterEntries = [{ id: "a", amount_ml: 2250, log_date: dateAgo(0), logged_at: new Date().toISOString() }] as MockApi["waterEntries"];
          await openApp(page);
          await page.locator("#end-day-btn").click();
          await expect(good(page)).toHaveCount(3);
          const cut = await page.locator("#end-day-sheet .sheet").evaluate((sheet) => {
            const edge = sheet.getBoundingClientRect().right;
            return [...sheet.querySelectorAll("*")].filter((e) => e.clientWidth > 0 && getComputedStyle(e).position !== "absolute" && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > edge)).map((e) => `${e.tagName}#${e.id}.${e.className}`);
          });
          expect(cut).toEqual([]);
        });
      });
});

test.describe("back after a few days", () => {
  test("Ollie is glad, and offers one thing; nothing about the time away", async ({ page, api }) => {
    // Not under test: drawn by the processor, he can outlast the test.
    await page.route("**/ollie-*.glb", (route) => route.abort());
    eaten(api, [5, 6, 7]);
    await openApp(page);
    await expect(line(page)).toHaveText("Welcome back! Good to see you.Add a meal");
    await expect(page.locator("#status-banner")).toHaveAttribute("data-face", "happy");
    await expect(page.locator("#status-banner")).toHaveAccessibleName(/Welcome back! Good to see you\.\s*Add a meal$/);
    await page.locator("#status-banner").click();
    await expect(page.locator("#add-sheet")).toBeVisible();
    await expect(page.locator("#ai-coach-sheet")).toBeHidden();
    // The first food ends it, and the line is about today again.
    await page.locator("#opt-manual").click();
    await page.locator("#manual-sheet #manual-name").fill("Soup");
    await page.locator('#manual-sheet .ingredient-input[data-field="weight_g"]').first().fill("300");
    await page.locator('#manual-sheet .ingredient-input[data-field="calories"]').first().fill("300");
    await page.locator("#manual-sheet #manual-submit-btn").click();
    await expect(line(page)).toContainText("1900 kcal");
    await page.locator("#status-banner").click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible();
  });

  test("is said all day, and not the next one", async ({ page, api }) => {
    eaten(api, [5]);
    await openApp(page);
    await expect(line(page)).toContainText("Welcome back");
    await page.reload();
    await expect(line(page)).toContainText("Welcome back");
    api.day = { date: dateAgo(-1), ended: false };
    await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
    await page.reload();
    await expect(line(page)).toContainText("kcal");
    await expect(page.locator(".ollie-next")).toHaveCount(0);
  });

  for (const [who, daysAgo] of [["yesterday's", [1]], ["a two-day gap's", [2, 3]]] as const)
    test(`not at ${who} user`, async ({ page, api }) => {
      eaten(api, [...daysAgo]);
      await openApp(page);
      await expect(line(page)).toContainText("kcal");
    });

  test("a server that does not say which days: nothing is guessed", async ({ page, api }) => {
    delete (api.targets as Partial<typeof api.targets>).recent_days;
    api.targets.created_at = "2026-01-01T00:00:00Z";
    await openApp(page);
    await expect(line(page)).toContainText("kcal");
  });
});
