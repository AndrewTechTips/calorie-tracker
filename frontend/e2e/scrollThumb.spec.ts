// The scroll bar: comes with the finger, says where you are, and with a mouse
// can be taken hold of.
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

const shown = (page: Page) => page.locator(".scroll-thumb").evaluate((e) => e.classList.contains("is-on"));
const place = (page: Page) =>
  page.locator(".scroll-thumb").evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, right: r.right };
  });
const scrolled = (page: Page, selector = "#app") => page.locator(selector).evaluate((e) => e.scrollTop);

/** A finger going up, as the touch events it sends. (Not CDP's
 *  synthesizeScrollGesture: on GitHub's machines it moves nothing.) */
async function swipeUp(page: Page, distance: number, y = 600) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [{ x: 200, y: at }] });
  await touch("touchStart", y);
  for (let i = 1; i <= 12; i++) {
    await touch("touchMove", y - (distance * i) / 12);
    await page.waitForTimeout(16);
  }
  await touch("touchEnd");
  await cdp.detach();
}

test("it comes with a finger, stays above the bottom bar, and leaves", async ({ page, api: _api }) => {
  await openApp(page);
  await expect(page.locator("#hero-root .gauge-cluster")).toBeVisible();
  expect(await shown(page)).toBe(false);
  await swipeUp(page, 150);
  await expect.poll(() => shown(page)).toBe(true);
  const first = await place(page);
  await swipeUp(page, 500);
  await expect.poll(() => place(page).then((p) => p.top)).toBeGreaterThan(first.top);
  const nav = await page.locator(".bottom-nav").boundingBox();
  expect((await place(page)).bottom).toBeLessThanOrEqual(nav?.y ?? 0);
  await expect.poll(() => shown(page)).toBe(false);
  // Under a finger it is only something to look at.
  expect(await page.locator(".scroll-thumb").evaluate((e) => getComputedStyle(e).pointerEvents)).toBe("none");
});

test("the app moving the page by itself does not bring it out", async ({ page, api: _api }) => {
  await openApp(page);
  await page.locator("#app").evaluate((e) => {
    e.scrollTop = 200;
  });
  await page.waitForTimeout(200);
  expect(await shown(page)).toBe(false);
});

test("a long sheet has it too, and it goes when the sheet does", async ({ page, api: _api }) => {
  await openApp(page);
  await page.locator("#settings-btn").click();
  const sheet = page.locator(".sheet-overlay:not([hidden]) .sheet");
  await expect(sheet).toBeVisible();
  await page.locator(".settings-accordion-header").first().click();
  await expect.poll(() => sheet.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(24);
  await swipeUp(page, 300);
  await expect.poll(() => shown(page)).toBe(true);
  const box = await sheet.boundingBox();
  expect((await place(page)).top).toBeGreaterThanOrEqual((box?.y ?? 0) + 20); // below its round corner
  await page.keyboard.press("Escape");
  await expect.poll(() => shown(page), { timeout: 500 }).toBe(false);
  // And again: it is still coming up when it opens, and the bar must not
  // remember it from there.
  await page.locator("#settings-btn").click();
  await expect(sheet).toBeVisible();
  await page.locator(".settings-accordion-header").first().click();
  await expect.poll(() => sheet.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(24);
  await swipeUp(page, 300);
  await expect.poll(() => shown(page)).toBe(true);
  const again = await place(page);
  expect(again.top).toBeGreaterThanOrEqual((box?.y ?? 0) + 20);
  expect(again.bottom).toBeLessThanOrEqual((box?.y ?? 0) + (box?.height ?? 0));
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1440, height: 700 }, isMobile: false, hasTouch: false });

  test("the edge brings it out, and it can be dragged from end to end", async ({ page, api: _api }) => {
    await openApp(page);
    await page.mouse.move(700, 300);
    expect(await shown(page)).toBe(false);
    await page.mouse.move(1432, 300);
    await expect.poll(() => shown(page)).toBe(true);
    const { top, bottom } = await place(page);
    await page.mouse.move(1432, (top + bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(1300, 690, { steps: 8 });
    const atEnd = () => page.locator("#app").evaluate((e) => Math.round(e.scrollHeight - e.clientHeight - e.scrollTop));
    expect(await atEnd()).toBeLessThanOrEqual(1);
    await page.mouse.move(1300, 0, { steps: 8 });
    expect(await scrolled(page)).toBe(0);
    await page.mouse.up();
    await page.mouse.move(700, 300);
    await expect.poll(() => shown(page)).toBe(false);
  });

  test("the wheel moves the page from beside it, but not from behind a sheet", async ({ page, api: _api }) => {
    await openApp(page);
    await page.mouse.move(60, 400);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(30);
    const before = await scrolled(page);
    await page.locator("#fab-add").click();
    await expect(page.locator("#opt-manual")).toBeVisible();
    await page.mouse.move(60, 400);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(200);
    expect(await scrolled(page)).toBe(before);
  });
});
