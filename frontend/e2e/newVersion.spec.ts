// A new version is published while the app is open (src/app/newVersion.ts).
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

/** From now on the server has another version than the one that is open. */
async function publish(page: Page) {
  await page.route(/localhost:4173\/$/, async (route) => {
    if (route.request().isNavigationRequest()) return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 200)); // a phone line
    await route.fulfill({ contentType: "text/html", body: '<script type="module" src="./assets/start-AnotherV.js"></script>' });
  });
}
/** To another app and back, a while after the last time it asked. */
async function comeBack(page: Page, away = 120_000) {
  await page.evaluate((ms) => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + ms;
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => state === "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  }, away);
}
/** Whether the page was loaded again since. */
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { __same: true }));
const same = (page: Page) => page.evaluate(() => "__same" in window);
const asked = (page: Page) => page.waitForResponse((r) => r.url().endsWith(":4173/") && !r.request().isNavigationRequest());

test.beforeEach(async ({ page, api: _api }) => {
  await openApp(page);
  await expect(page.locator("#water-current")).toHaveText("0");
  await page.waitForLoadState("networkidle");
  await mark(page);
});

test("coming back to it, the app starts over on the new one, once", async ({ page }) => {
  await publish(page);
  await comeBack(page);
  await expect.poll(() => same(page).catch(() => true)).toBe(false);
  await expect(page.locator("#water-current")).toHaveText("0");
  // What came is still the old page: it is not asked for again and again.
  await page.waitForLoadState("networkidle");
  await mark(page);
  const answer = asked(page);
  await comeBack(page);
  await answer;
  await page.waitForTimeout(500);
  expect(await same(page)).toBe(true);
});

test("with the same version out, nothing happens", async ({ page }) => {
  const answer = asked(page);
  await comeBack(page);
  await answer;
  await page.waitForTimeout(500);
  expect(await same(page)).toBe(true);
});

test("not over something open or typed; a while after it is put away, it does", async ({ page }) => {
  await publish(page);
  await page.locator("#water-manage-btn").click();
  await page.locator("#water-custom-amount").fill("330");
  const answer = asked(page);
  await comeBack(page);
  await answer;
  await page.waitForTimeout(500);
  expect(await same(page)).toBe(true);
  await expect(page.locator("#water-custom-amount")).toHaveValue("330");

  await page.locator("#water-sheet").getByRole("button", { name: "Close" }).click();
  await expect(page.locator("#water-sheet")).toBeHidden();
  await comeBack(page, 0);
  await expect.poll(() => same(page).catch(() => true)).toBe(false);
});

test("not under a finger already at work", async ({ page }) => {
  await publish(page);
  const answer = asked(page);
  await comeBack(page);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown")));
  await answer;
  await page.waitForTimeout(500);
  expect(await same(page)).toBe(true);
});
