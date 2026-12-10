// A React Sheet behaves like the legacy sheets in a real browser: system
// back closes it without leaving the page, the handle drags it away, and
// Escape closes it (UPGRADE_PLAN.md Phase 2.2).
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/harness/sheet.html");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "ok");
});

const sheet = (page: import("@playwright/test").Page) => page.locator("#island-sheet");
const closes = (page: import("@playwright/test").Page) => page.locator("#close-count");

test("system back closes the sheet and stays on the page", async ({ page }) => {
  await page.locator("#open-sheet").click();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Island sheet" })).toBeFocused();
  await page.goBack();
  await expect(sheet(page)).toBeHidden();
  await expect(closes(page)).toHaveText("1");
  expect(page.url()).toContain("/e2e/harness/sheet.html");
  // And it opens again normally afterwards.
  await page.locator("#open-sheet").click();
  await expect(sheet(page)).toBeVisible();
});

test("closing with its own button leaves no stray history entry", async ({ page }) => {
  const before = await page.evaluate(() => history.length);
  await page.locator("#open-sheet").click();
  await expect.poll(() => page.evaluate(() => history.length)).toBe(before + 1);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(sheet(page)).toBeHidden();
  // The entry the sheet pushed is consumed, so back now leaves this page.
  await expect.poll(() => page.evaluate(() => history.state?.ironlogBackDepth ?? 0)).toBe(0);
  await expect(page.locator("#open-sheet")).toBeFocused();
});

test("dragging the handle down dismisses it", async ({ page }) => {
  await page.locator("#open-sheet").click();
  const handle = sheet(page).locator(".sheet-handle");
  await expect(handle).toBeVisible();
  // The sheet slides in; grab the handle where it comes to rest.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const box = await handle.boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 250, { steps: 8 });
  await page.mouse.up();
  await expect(sheet(page)).toBeHidden();
  await expect(closes(page)).toHaveText("1");
});

test("a press that only ends on the backdrop does not close it", async ({ page }) => {
  await page.locator("#open-sheet").click();
  const done = page.getByRole("button", { name: "Done" });
  await done.hover();
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(sheet(page)).toBeVisible();
  await expect(closes(page)).toHaveText("0");
});

test("Escape and a backdrop tap close it", async ({ page }) => {
  await page.locator("#open-sheet").click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  await page.locator("#open-sheet").click();
  await expect(sheet(page)).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(sheet(page)).toBeHidden();
  await expect(closes(page)).toHaveText("2");
});
