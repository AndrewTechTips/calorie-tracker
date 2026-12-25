// Ways into the app from the phone itself (UPGRADE_PLAN.md 6.16): the
// shortcuts on its icon, and a photo shared from the gallery.
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

/** What the service worker does with one (public/sw.js), then opens the app. */
async function sharePhoto(page: Page) {
  await page.goto("/privacy.html"); // same place, nothing of the app
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
    canvas.getContext("2d")?.fillRect(0, 0, 40, 30);
    const photo = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg"));
    const cache = await caches.open("ironlog-shared-v1");
    await cache.put("/shared-photo", new Response(photo, { headers: { "Content-Type": "image/jpeg" } }));
  });
  await page.goto("/index.html?view=shared_photo");
}
const keptPhotos = (page: Page) => page.evaluate(async () => (await caches.has("ironlog-shared-v1")) && (await (await caches.open("ironlog-shared-v1")).keys()).length);

test("Scan opens the camera's sheet, once: not again on a reload", async ({ page, api: _api, consoleErrors }) => {
  await page.goto("/index.html?view=scan");
  await expect(page.locator("#scan-sheet")).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.search)).toBe("");
  await page.keyboard.press("Escape");
  await expect(page.locator("#scan-sheet")).toBeHidden();
  await page.reload();
  await expect(page.locator("#view-dashboard")).toBeVisible();
  await expect(page.locator("#scan-sheet")).toBeHidden();
  expect(consoleErrors).toEqual([]);
});

test("Water opens the amounts, and one tap adds it", async ({ page, api }) => {
  await page.goto("/index.html?view=water");
  await expect(page.locator("#water-sheet")).toBeVisible();
  await page.locator('#water-quick-amounts [data-amount="500"]').click();
  await expect.poll(() => api.waterEntries.map((w) => w.amount_ml)).toEqual([500]);
  expect(api.calls.filter((c) => c === "GET /water/today")).toEqual([]); // the boot's answer is enough
});

test("a shared photo waits in the scan, not yet looked at, and is not kept", async ({ page, api, consoleErrors }) => {
  await sharePhoto(page);
  await expect(page.locator("#scan-sheet")).toBeVisible();
  await expect(page.locator("#scan-sheet img[src^='blob:']").first()).toBeVisible();
  await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
  expect(api.calls).not.toContain("POST /scan");
  expect(await keptPhotos(page)).toBe(0);
  await page.locator("#scan-analyze-btn").click();
  await expect.poll(() => api.calls).toContain("POST /scan");
  expect(consoleErrors).toEqual([]);
});

test("one that did not arrive says so", async ({ page, api: _api }) => {
  await page.goto("/index.html?view=shared_photo");
  await expect(page.locator("#scan-sheet")).toContainText("The photo didn't arrive. Pick it here.");
});

test("a scan left halfway does not cover what was asked for", async ({ page, api: _api }) => {
  await openApp(page);
  await page.evaluate(() => sessionStorage.setItem("ironlog_scan_draft", JSON.stringify({ open: true, mode: "describe", describeText: "two eggs" })));
  await page.goto("/index.html?view=water");
  await expect(page.locator("#water-sheet")).toBeVisible();
  await expect(page.locator("#scan-sheet")).toBeHidden();
});
