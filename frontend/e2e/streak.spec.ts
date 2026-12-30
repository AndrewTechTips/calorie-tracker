// The day streak past the week its meals are kept for.
// The rule: tests/unit/streak.test.ts and parity.test.ts.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { dateAgo, food, seed } from "./progressWeek";

const TARGET = 2200;
const flame = (page: Page) => page.locator("#greeting-streak");
/** On target on each of these days ago; the last week's with their meals. */
function onTarget(api: MockApi, daysAgo: number[], target = TARGET) {
  seed(api, daysAgo.filter((n) => n < 7).map((n) => food("Dinner", n, target, 100, 200, 60, 20)));
  api.targets.recent_days = daysAgo.map((n) => ({ date: dateAgo(n), calories: target, target })).reverse();
}
const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => i + from);
async function eat(page: Page, calories: number) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  await page.locator("#manual-sheet #manual-name").fill("Soup");
  await page.locator('#manual-sheet .ingredient-input[data-field="weight_g"]').first().fill("300");
  await page.locator('#manual-sheet .ingredient-input[data-field="calories"]').first().fill(String(calories));
  await page.locator("#manual-sheet #manual-submit-btn").click();
  await expect(page.locator("#manual-sheet")).toBeHidden();
}

test("twenty days show in the header and in Settings; breakfast does not end them, dinner adds one", async ({ page, api }) => {
  onTarget(api, upTo(20));
  await openApp(page);
  await expect(flame(page)).toHaveText("20");
  await expect(flame(page)).toHaveAccessibleName("20-day streak");
  await eat(page, 500);
  await expect(flame(page)).toHaveText("20");
  await eat(page, 1600);
  await expect(flame(page)).toHaveText("21");
  await expect(flame(page)).toHaveClass("greeting-streak");
  await page.locator("#settings-btn").click();
  await expect(page.locator("#profile-stat-streak")).toHaveText("21");
});

test("a new target does not end it", async ({ page, api }) => {
  onTarget(api, upTo(12), 1800);
  await openApp(page);
  await expect(flame(page)).toHaveText("12");
});

test("a short one, or none, is not mentioned", async ({ page, api }) => {
  onTarget(api, [1, 2]);
  await openApp(page);
  await expect(page.locator("#greeting-date")).toBeVisible();
  await expect(flame(page)).toHaveCount(0);
});

test("a server that does not send the days yet: the week's own", async ({ page, api }) => {
  onTarget(api, upTo(5));
  delete (api.targets as Partial<typeof api.targets>).recent_days;
  await openApp(page);
  await expect(flame(page)).toHaveText("5");
});

test("one missed day is bridged, and drawn so on Progress", async ({ page, api }) => {
  onTarget(api, [1, 2, ...upTo(16, 4)]);
  await openApp(page);
  await expect(flame(page)).toHaveText("15");
  await page.locator('.nav-btn[data-view="progress"]').click();
  const cells = page.locator("#momentum-week .momentum-day");
  await expect.poll(() => cells.evaluateAll((els) => els.map((e) => e.getAttribute("data-state")))).toEqual(["on", "on", "on", "grace", "on", "on", "today"]);
  await page.locator("#bento-tile-calories").click();
  await expect(page.locator("#day-history-list .day-history-item").nth(3)).toHaveClass(/status-frozen/);
});

test("a badge for the longest one outlives it", async ({ page, api }) => {
  // Fifteen days, then a week with nothing.
  onTarget(api, upTo(22, 8));
  await openApp(page);
  await expect(flame(page)).toHaveCount(0);
  await page.locator('.nav-btn[data-view="progress"]').click();
  const badge = (key: string) => page.locator(`.milestone-badge[data-key="${key}"]`);
  for (const key of ["streak3", "streak7", "streak14"]) await expect(badge(key)).toHaveClass(/earned/);
  await expect(badge("streak30")).not.toHaveClass(/earned/);
  await badge("streak30").click();
  await expect(page.getByText("30 days in a row. One missed day a week is forgiven.")).toBeVisible();
});

for (const [lang, width] of [["ro", 412], ["ro", 320], ["en", 320], ["ro", 280], ["en", 280]] as const)
  test.describe(`${lang} at ${width}`, () => {
    test.use({ lang, viewport: { width, height: 700 } });
    test("the date is whole beside it, on one line", async ({ page, api }) => {
      onTarget(api, upTo(80));
      await openApp(page);
      await expect(flame(page)).toBeAttached();
      const { date, row, flameTop } = await page.locator(".greeting-day").evaluate((e) => {
        const d = e.querySelector("#greeting-date") as HTMLElement;
        const f = e.querySelector("#greeting-streak") as HTMLElement;
        return { date: [d.scrollWidth, d.clientWidth] as const, row: e.getBoundingClientRect(), flameTop: f.getBoundingClientRect().top };
      });
      expect(date[0]).toBeLessThanOrEqual(date[1]);
      expect(row.height).toBe(16);
      // English on the narrowest phone has room for it on most days, not on a
      // Wednesday in every browser: then it is out of sight, not cut.
      if (lang === "en" && width === 280 && flameTop > row.top + 1) expect(flameTop).toBeGreaterThanOrEqual(row.bottom);
      else expect(flameTop).toBeCloseTo(row.top, 0);
    });
  });

test("where there is no room for the flame, none of it shows and the date is whole", async ({ page, api }) => {
  await page.setViewportSize({ width: 230, height: 700 });
  onTarget(api, upTo(80));
  await openApp(page);
  await expect(flame(page)).toBeAttached();
  const { date, below } = await page.locator(".greeting-day").evaluate((e) => {
    const d = e.querySelector("#greeting-date") as HTMLElement;
    d.textContent = "Wednesday";
    const f = e.querySelector("#greeting-streak") as HTMLElement;
    return { date: [d.scrollWidth, d.clientWidth] as const, below: f.getBoundingClientRect().top - e.getBoundingClientRect().bottom };
  });
  expect(date[0]).toBeLessThanOrEqual(date[1]);
  expect(below).toBeGreaterThanOrEqual(0);
});
