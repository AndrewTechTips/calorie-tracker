// Ollie on the home screen, with the status line as his words (UPGRADE_PLAN.md
// 6.11). The line itself is hero.spec.ts's.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";

const NOW = new Date().toISOString();
let n = 0;
const food = (food_name: string, calories: number, protein = 0, daysAgo = 0) => {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return { id: `o${++n}`, food_name, weight_g: 100, calories, protein, carbs: 0, fats: 0, fiber: 0, source: "manual", saved_meal_id: null, log_date: at.slice(0, 10), logged_at: at, workout_tag: "regular", ingredients: null } as unknown as components["schemas"]["DailyLogResponse"];
};
const ollie = (page: Page) => page.locator("#ollie-home");
const says = (page: Page) => page.locator("#ollie-aside");
const line = (page: Page) => page.locator("#status-banner-text");
const field = (page: Page, f: string) => page.locator(`#manual-sheet .ingredient-input[data-field="${f}"]`).first();
/** Every movement played on him, from now on. */
const watch = (page: Page) =>
  ollie(page).evaluate((node) => {
    const w = window as unknown as { __beats: string[] };
    w.__beats = [];
    new MutationObserver(() => {
      const beat = [...node.classList].find((c) => c.startsWith("is-"));
      if (beat && w.__beats.at(-1) !== beat) w.__beats.push(beat);
    }).observe(node, { attributes: true, attributeFilter: ["class"] });
  });
const beats = (page: Page) => page.evaluate(() => (window as unknown as { __beats: string[] }).__beats);

test("he is on the home screen, and no longer in the header", async ({ page, api: _api }) => {
  await openApp(page);
  await expect(ollie(page)).toBeVisible();
  await expect(page.locator("#header-root button")).toHaveCount(1);
});

test("a glass of water: he drinks, says so, and gives the status line back", async ({ page, api: _api }) => {
  await openApp(page);
  await watch(page);
  const status = await line(page).textContent();
  await page.locator("#water-add-btn").click();
  await expect(says(page)).not.toBeEmpty();
  await expect(says(page)).toHaveCSS("opacity", "1");
  await expect(line(page)).toHaveCSS("opacity", "0");
  expect(await beats(page)).toEqual(["is-drinking"]);
  await expect(says(page)).toBeEmpty({ timeout: 10_000 });
  await expect(line(page)).toHaveCSS("opacity", "1");
  await expect(line(page)).toHaveText(status as string);
  // Nothing is left on him to play again out of nowhere.
  await expect(ollie(page)).toHaveClass("ollie-home");
});

test("a food logged from its form is answered once the form is gone", async ({ page, api: _api }) => {
  await openApp(page);
  await watch(page);
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const form = page.locator("#manual-sheet");
  await form.locator("#manual-name").fill("Eggs");
  await field(page, "weight_g").fill("100");
  await field(page, "calories").fill("200");
  await form.locator("#manual-submit-btn").click();
  await expect(form).toBeHidden();
  await expect(says(page)).toContainText(/Eggs|food/);
  expect(await beats(page)).toEqual(["is-eating"]);
});

test("he cheers for the food that meets the protein goal, and the line says it", async ({ page, api }) => {
  api.logs = [food("Chicken", 900, 140), food("Tuna", 100, 25, 1), food("Tuna", 100, 25, 2)];
  await openApp(page);
  await expect(page.locator("#status-banner")).toHaveAttribute("data-face", "open");
  await watch(page);
  await page.locator(".log-again-card", { hasText: "Tuna" }).click();
  await expect.poll(() => beats(page)).toEqual(["is-cheering"]);
  await expect(line(page)).toContainText(/[Pp]rotein/);
  await expect(says(page)).toBeEmpty();
  await expect(page.locator("#status-banner")).toHaveAttribute("data-face", "happy");
  // Taken back: he ducks, and it is a goal to be met again.
  await page.locator("#toast-action").click();
  await expect.poll(() => beats(page)).toEqual(["is-cheering", "is-dipping"]);
  await expect(page.locator("#status-banner")).toHaveAttribute("data-face", "open");
});

test("and for the glass that meets the water goal", async ({ page, api }) => {
  api.waterEntries = [{ id: "a", amount_ml: 2250, log_date: NOW.slice(0, 10), logged_at: NOW }] as MockApi["waterEntries"];
  await openApp(page);
  await watch(page);
  await page.locator("#water-add-btn").click();
  await expect(says(page)).toContainText("your water for today");
  expect(await beats(page)).toEqual(["is-cheering"]);
});

test("a glass the server refuses is not celebrated on", async ({ page, api }) => {
  await openApp(page);
  api.failWith.set("POST /water", { status: 500, detail: "No luck" });
  await page.locator("#water-add-btn").click();
  await expect(page.locator("#toast")).toContainText("No luck");
  await expect(says(page)).toBeEmpty();
});

for (const [lang, width] of [["ro", 412], ["en", 360], ["ro", 320], ["ro", 280]] as const)
  test.describe(`${lang} at ${width}`, () => {
    test.use({ lang, viewport: { width, height: 700 } });
    test("nothing under him moves because he spoke, and nothing he says is cut", async ({ page, api }) => {
      const long = "Paste integrale cu piept de pui, sos de rosii, busuioc, parmezan si masline negre";
      api.logs = [food("Lunch", 1300, 100), food(long, 1, 0, 1), food(long, 1, 0, 2), food("Ou", 1, 0, 1), food("Ou", 1, 0, 2)];
      await openApp(page);
      const under = () => page.locator("#status-banner").evaluate((e) => Math.round(e.getBoundingClientRect().height));
      const height = await under();
      for (const name of [long, "Ou"]) {
        await page.locator(".log-again-card", { hasText: name }).first().evaluate((e: HTMLElement) => e.click());
        await expect(says(page)).not.toBeEmpty();
        const [has, room] = await says(page).evaluate((e) => [e.scrollHeight, e.clientHeight] as const);
        expect(has).toBeLessThanOrEqual(room + 1);
        expect(await under()).toBe(height);
      }
      const inside = await page.locator(".ollie-bubble").evaluate((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth - 15);
      expect(inside).toBe(true);
    });
  });

test.describe("asked for less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("he says it, and keeps still", async ({ page, api: _api }) => {
    await openApp(page);
    await watch(page);
    await page.locator("#water-add-btn").click();
    await expect(says(page)).not.toBeEmpty();
    expect(await beats(page)).toEqual([]);
  });
});

test("signed out, he does not go on about the last account's food", async ({ page, api }) => {
  api.logs = [food("Secret snack", 100, 0, 1), food("Secret snack", 100, 0, 2)];
  await openApp(page);
  await page.locator(".log-again-card").click();
  await expect(says(page)).not.toBeEmpty();
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(says(page)).toBeEmpty();
});
