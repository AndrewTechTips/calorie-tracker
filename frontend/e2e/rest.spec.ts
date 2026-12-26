// What moves by itself on a page nobody is touching.
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

const SMALL = ["fab-breathe-glow"];
const WATER = ["bubble-rise", "wave-slosh-back", "wave-slosh-front"];

/** The endless animations playing now, by name. */
const moving = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      document
        .getAnimations()
        .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY)
        .map((a) => (a as CSSAnimation).animationName),
    ),
  ].sort());
const poured = { id: "w1", amount_ml: 750, logged_at: new Date().toISOString() };

test("the + button rests after a while, Ollie never starts for good; the water never does", async ({ page, api }) => {
  test.slow();
  api.waterEntries = [poured as (typeof api.waterEntries)[number]];
  await openApp(page);
  await expect.poll(() => moving(page)).toEqual([...SMALL, ...WATER].sort());
  await expect.poll(() => moving(page), { timeout: 25_000 }).toEqual(WATER);
  // (Some small thing he does by himself may just be on: it is over in a moment.)
  await expect.poll(() => page.locator("#ollie-home").evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
  // At rest he looks as he does between two breaths: eyes open.
  await expect.poll(() => page.locator("#ollie-home .oh-eyes-open").evaluate((e) => getComputedStyle(e).transform)).toBe("none");
  await page.locator('.nav-btn[data-view="train"]').click();
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining(SMALL));
});

test("Progress comes to rest too, Ollie and today's cell included", async ({ page, api: _api }) => {
  test.slow();
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining(["pulse-ollie-bob"]));
  await page.locator("#bento-tile-weight").click();
  await expect(page.locator("#progress-detail-sheet")).toBeVisible();
  await expect.poll(() => moving(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining(["pulse-ollie-bob"]));
  await expect.poll(() => moving(page), { timeout: 25_000 }).toEqual([]);
});

test("under a sheet the page holds still, and goes on when it closes", async ({ page, api }) => {
  api.waterEntries = [poured as (typeof api.waterEntries)[number]];
  await openApp(page);
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining(WATER));
  await page.locator("#fab-add").click();
  await expect(page.locator("#opt-manual")).toBeVisible();
  await expect.poll(() => moving(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect.poll(() => moving(page)).toEqual([...SMALL, ...WATER].sort());
});

test.describe("asked for less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("nothing goes round for ever", async ({ page, api }) => {
    api.waterEntries = [poured as (typeof api.waterEntries)[number]];
    await openApp(page);
    await expect(page.locator("#water-capsule")).toBeVisible();
    await expect.poll(() => moving(page)).toEqual([]);
  });
});
