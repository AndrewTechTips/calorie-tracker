// "Log again" on the home screen (UPGRADE_PLAN.md 6.10): one tap logs one of
// the user's own foods. Which, and in what order: tests/unit/logAgain.test.ts.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test } from "./fixtures";

type Log = MockApi["logs"][number];
type Meal = MockApi["savedMeals"][number];

const daysAgo = (n: number, hour = 9) => {
  const at = new Date();
  at.setDate(at.getDate() - n);
  at.setHours(hour, 0, 0, 0);
  return at;
};
const log = (id: string, name: string, n: number, more: object = {}) =>
  ({
    id, food_name: name, calories: 420, protein: 16.5, carbs: 68, fats: 9, fiber: 8, sugar: 12, sodium: 90, weight_g: 310, source: "ai",
    log_date: daysAgo(n).toISOString().slice(0, 10), logged_at: daysAgo(n).toISOString(), workout_tag: "regular", ingredients: null, ...more,
  }) as unknown as Log;
const meal = (id: string, name: string, more: object = {}) =>
  ({ id, name, weight_g: 600, calories: 900, protein: 60, carbs: 90, fats: 30, fiber: 6, sugar: 3, sodium: 300, servings: 1, type: "meal", created_at: "2026-11-01T10:00:00Z", ...more }) as unknown as Meal;

const cards = (page: Page) => page.locator(".log-again-card");
const card = (page: Page, name: string) => cards(page).filter({ hasText: name });
const journal = (page: Page) => page.locator("#log-list .journal-card-name");
const left = (page: Page) => page.locator("#cal-remaining");
const toast = (page: Page) => page.locator("#toast");
/** What is sent to POST /logs from here on. */
function posted(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/logs") bodies.push(r.postDataJSON());
  });
  return bodies;
}
const sent = (api: MockApi, key: string) => api.writes.filter((w) => w.key === key).map((w) => w.body as Record<string, unknown>);

test("nothing of one's own yet: the row is not there", async ({ page, api }) => {
  api.logs = [log("a", "First ever", 0)];
  await openApp(page);
  await expect(journal(page)).toHaveText(["First ever"]);
  await expect(page.locator(".log-again")).toHaveCount(0);
});

test("a food of the week: one tap logs it for today, as it was, and Undo takes it back", async ({ page, api }) => {
  const ingredients = [{ name: "Oats", weight_g: 60, calories: 230, protein: 8, carbs: 40, fats: 4, fiber: 6, sugar: 1, sodium: 2 }];
  api.logs = [log("a", "Porridge", 1, { ingredients, workout_tag: "pre_workout", discover_recipe_id: "r1" })];
  const logs = posted(page);
  await openApp(page);
  await expect(left(page)).toHaveText("2,200");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toHaveAccessibleName("Log Porridge again, 420 kcal");
  await cards(page).click();

  await expect(journal(page)).toHaveText(["Porridge"]);
  await expect(left(page)).toHaveText("1,780");
  await expect(cards(page)).toHaveClass(/is-done/);
  await expect.poll(() => logs.length).toBe(1);
  const body = logs[0];
  expect(body).toMatchObject({ food_name: "Porridge", weight_g: 310, calories: 420, protein: 16.5, sugar: 12, sodium: 90, source: "ai", ingredients, log_date: new Date().toISOString().slice(0, 10) });
  // Only true of that day's.
  expect(body).not.toHaveProperty("workout_tag");
  expect(body).not.toHaveProperty("discover_recipe_id");

  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(journal(page)).toHaveCount(0);
  await expect(left(page)).toHaveText("2,200");
  await expect.poll(() => sent(api, "DELETE /logs/:id").length).toBe(1);
});

test("a saved meal is logged as such, a recipe by the portion", async ({ page, api }) => {
  api.savedMeals = [meal("m1", "Shake"), meal("m2", "Chilli", { servings: 3 })];
  const logs = posted(page);
  await openApp(page);
  await card(page, "Shake").click();
  await expect.poll(() => sent(api, "POST /meals/:id/log")).toMatchObject([{ meal: "m1" }]);
  await expect(card(page, "Chilli")).toContainText("300 kcal");
  await card(page, "Chilli").click();
  await expect.poll(() => logs).toMatchObject([{ food_name: "Chilli", calories: 300, protein: 20, saved_meal_id: "m2" }]);
  await expect(left(page)).toHaveText("1,000");
});

test("a double tap is one; the same again, once it says so, is another", async ({ page, api }) => {
  api.logs = [log("a", "Coffee", 1)];
  const logs = posted(page);
  await openApp(page);
  await cards(page).dblclick();
  await expect(journal(page)).toHaveCount(1);
  await expect(cards(page)).not.toHaveClass(/is-done/, { timeout: 4000 });
  await cards(page).click();
  await expect(journal(page)).toHaveCount(2);
  await expect.poll(() => logs.length).toBe(2);
});

for (const width of [412, 360, 320, 280])
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 660 } });
    test("the row stays under the finger, whatever changes above and below it", async ({ page, api }) => {
      api.logs = Array.from({ length: 6 }, (_, i) => log(`x${i}`, `Food ${i}`, 1));
      await openApp(page);
      await page.waitForTimeout(1200);
      // The end of the page: the empty journal under it is about to shrink.
      await page.locator("#app").evaluate((app) => app.scrollTo(0, app.scrollHeight));
      const row = () => page.locator(".log-again-strip").evaluate((e) => Math.round(e.getBoundingClientRect().top));
      const before = await row();
      for (let i = 0; i < 6; i++) {
        await cards(page).nth(i).evaluate((b: HTMLElement) => b.click());
        await page.waitForTimeout(350);
        expect(Math.abs((await row()) - before), `after food ${i + 1}`).toBeLessThanOrEqual(1);
      }
      await expect(journal(page)).toHaveCount(6);
      // The room it needed is not there for good.
      await page.locator('.nav-btn[data-view="train"]').click();
      await expect(page.locator("#journal-root")).not.toHaveAttribute("style", /min-height: \d/);
    });
  });

test("the cards stay where they are after a tap, and settle again behind another screen", async ({ page, api }) => {
  api.logs = [log("a", "Porridge", 1), log("b", "Porridge", 2), log("c", "Porridge", 3), log("d", "Eggs", 1)];
  await openApp(page);
  await expect(cards(page)).toContainText(["Porridge", "Eggs"]);
  await page.waitForTimeout(1500); // its entrance
  // The row near the bottom of the screen, the new entry's place under the bar.
  await page.locator("#app").evaluate((app) => {
    const row = document.querySelector(".log-again-strip") as HTMLElement;
    app.scrollTop += row.getBoundingClientRect().bottom - (window.innerHeight - 120);
  });
  const before = await card(page, "Eggs").boundingBox();
  await card(page, "Porridge").click();
  await expect(journal(page)).toHaveCount(1);
  await page.waitForTimeout(600);
  expect(await card(page, "Eggs").boundingBox()).toEqual(before);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await page.locator('.nav-btn[data-view="dashboard"]').click();
  await expect(cards(page)).toContainText(["Eggs", "Porridge"]);
});

test("with no connection it is kept, and sent later", async ({ page, api }) => {
  api.logs = [log("a", "Porridge", 1)];
  await openApp(page);
  await expect(cards(page)).toHaveCount(1);
  api.down = true;
  await cards(page).click();
  await expect(page.locator(".journal-card-pending")).toHaveCount(1);
  await expect(cards(page)).toHaveCount(1);
  api.down = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".journal-card-pending")).toHaveCount(0);
  await expect(journal(page)).toHaveText(["Porridge"]);
});

test("an ended day offers nothing, until it is opened again", async ({ page, api }) => {
  api.logs = [log("a", "Porridge", 1), log("b", "Soup", 0)];
  await openApp(page);
  await expect(cards(page)).toHaveCount(1);
  await page.locator("#end-day-btn").click();
  await page.locator("#end-day-done-btn").click();
  await expect(page.locator(".log-again")).toHaveCount(0);
  await page.locator("#reopen-day-btn").click();
  await expect(cards(page)).toHaveCount(1);
});

for (const lang of ["ro", "en"] as const)
  test.describe(`names on a small phone, ${lang}`, () => {
    test.use({ viewport: { width: 320, height: 640 }, lang });
    test("a long name is cut at a word, with no dots, inside its card", async ({ page, api }) => {
      api.logs = [log("a", "Piept de pui la grătar cu orez basmati și salată verde cu roșii", 1), log("b", "Iaurt", 1)];
      await openApp(page);
      const name = card(page, "Piept").locator(".log-again-name");
      const seen = await name.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const line = Number.parseFloat(getComputedStyle(el).lineHeight);
        return { lines: box.height / line, dots: getComputedStyle(el).textOverflow, wide: el.scrollWidth - el.clientWidth };
      });
      expect(seen.lines).toBeCloseTo(2, 1);
      expect(seen.dots).toBe("clip");
      expect(seen.wide).toBeLessThanOrEqual(0);
      const [add, cal] = await Promise.all([".log-again-add", ".log-again-cal"].map((s) => card(page, "Piept").locator(s).boundingBox()));
      expect(add && cal && add.x > cal.x + 50).toBe(true);
      expect(await page.locator("#app").evaluate((a) => a.scrollWidth - a.clientWidth)).toBe(0);
    });
  });

test("signing out leaves none of it for the next account", async ({ page, api }) => {
  api.logs = [log("a", "Porridge", 1)];
  await openApp(page);
  await expect(cards(page)).toHaveCount(1);
  await page.locator("#settings-btn").click();
  await page.locator("#logout-btn").evaluate((b: HTMLElement) => b.click());
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(page.locator(".log-again")).toHaveCount(0);
});
