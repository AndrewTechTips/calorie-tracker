// On a computer: two columns, and what is a whole screen on a phone in a window.
import type { Page } from "@playwright/test";
import { expect, horizontalOverflow, openApp, test } from "./fixtures";

test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} is not on the screen`);
  return b;
};
const beside = async (page: Page, left: string, right: string) => {
  const [a, b] = [await box(page, left), await box(page, right)];
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  expect(Math.abs(a.y - b.y)).toBeLessThan(4);
};

test("each screen uses the width", async ({ page, api: _api }) => {
  await openApp(page);
  await beside(page, ".gauge-cluster", "#status-root > *");
  for (const [view, left, right] of [
    ["progress", "#progress-hero-root > *", "#progress-milestones-root > *"],
    ["train", "#train-today", "#train-muscle-map"],
  ] as const) {
    await page.locator(`.nav-btn[data-view="${view}"]`).click();
    await expect(page.locator(right).first()).toBeVisible();
    await expect.poll(() => beside(page, `${left} >> nth=0`, `${right} >> nth=0`).then(() => "beside", () => "not yet")).toBe("beside");
    expect(await horizontalOverflow(page)).toEqual([]);
  }
});

// A low window is wider, so that his hearts stand beside what he says.
for (const [height, width] of [
  [800, 480],
  [640, 880],
] as const) {
  test(`Ollie comes in a window, and a click beside it closes it (${height} px high)`, async ({ page, api: _api }) => {
    test.slow();
    await page.setViewportSize({ width: 1280, height });
    await openApp(page);
    await page.locator("#status-banner").click();
    const sheet = page.locator("#ai-coach-sheet > .sheet");
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    // Its own size: it grows a little as it arrives.
    expect(await sheet.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])).toEqual([width, height - 48]);
    await page.mouse.click(60, height / 2);
    await expect(sheet).toBeHidden();
  });
}

test("a phone on its side still gives him the whole screen", async ({ page, api: _api }) => {
  test.slow();
  await page.setViewportSize({ width: 915, height: 412 });
  await openApp(page);
  await page.locator("#status-banner").click();
  const sheet = page.locator("#ai-coach-sheet > .sheet");
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  expect(await sheet.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])).toEqual([915, 412]);
  // Once it has arrived, on the screen too.
  await expect.poll(async () => (await sheet.boundingBox())?.height, { timeout: 15_000 }).toBe(412);
});

test("opened on the Pantry, the bar's mark is under a button", async ({ page, api: _api }) => {
  await page.goto("/?view=saved");
  await expect(page.locator("#view-saved")).toBeVisible({ timeout: 15_000 });
  const middle = (b: { x: number; width: number }) => b.x + b.width / 2;
  await expect.poll(async () => Math.abs(middle(await box(page, "#nav-indicator")) - middle(await box(page, '.nav-btn[data-view="dashboard"]')))).toBeLessThan(2);
});
