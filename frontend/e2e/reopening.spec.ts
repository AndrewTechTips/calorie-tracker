// Opened again: what was there last time at once, and what the server says
// over it when it comes, without undoing what was tapped meanwhile.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { food } from "./progressWeek";

const list = (page: Page) => page.locator("#log-list");
const remaining = (page: Page) => page.locator("#cal-remaining");

function hold(api: MockApi, route: string) {
  let release = () => {};
  api.holding.set(route, new Promise((resolve) => (release = () => resolve())));
  return () => {
    api.holding.delete(route);
    release();
  };
}
/** Until the copy on the device has it. */
const keptOnDevice = (page: Page, text: string) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const open = indexedDB.open("ironlog-query");
            open.onsuccess = () => {
              const all = open.result.transaction("cache").objectStore("cache").getAll();
              all.onsuccess = () => {
                open.result.close();
                resolve(JSON.stringify(all.result));
              };
            };
          }),
      ),
    )
    .toContain(text);

test("last time's day is there before the server answers, then today's word on it", async ({ page, api }) => {
  api.logs = [food("Oats", 0, 300, 10, 54, 5, 8)];
  await openApp(page);
  await expect(remaining(page)).toHaveText("1,900");
  await keptOnDevice(page, "Oats");

  const answer = hold(api, "GET /bootstrap");
  api.logs = [food("Soup eaten elsewhere", 0, 200, 10, 20, 5, 2), ...api.logs];
  await page.reload();
  await expect(list(page)).toContainText("Oats");
  await expect(remaining(page)).toHaveText("1,900");
  await expect(page.locator("#dashboard-skeleton")).toBeHidden();
  await expect(page.locator("#toast")).not.toContainText(/last synced/i);
  answer();
  await expect(list(page)).toContainText("Soup eaten elsewhere");
  await expect(remaining(page)).toHaveText("1,700");
});

test("a meal and a glass logged before the answer stay, once each", async ({ page, api }) => {
  api.logs = [food("Oats", 0, 300, 10, 54, 5, 8), food("Oats", 1, 300, 10, 54, 5, 8), food("Oats", 2, 300, 10, 54, 5, 8)];
  await openApp(page);
  await keptOnDevice(page, "Oats");

  const answer = hold(api, "GET /bootstrap");
  api.staleWater = true;
  await page.reload();
  await expect(list(page)).toContainText("Oats");
  await page.locator("#water-add-btn").click();
  await expect(page.locator("#water-current")).toContainText("250");
  await page.locator(".log-again-card").first().click();
  await expect(list(page).locator(".journal-card-name")).toHaveCount(2);
  await expect.poll(() => [api.logs.length, api.waterEntries.length]).toEqual([4, 1]);
  answer();
  await page.waitForTimeout(500);
  await expect(list(page).locator(".journal-card-name")).toHaveCount(2);
  await expect(page.locator("#water-current")).toContainText("250");
  await expect(remaining(page)).toHaveText("1,600");
});

test("yesterday's day is not shown as today's", async ({ page, api }) => {
  api.logs = [food("Oats", 0, 300, 10, 54, 5, 8)];
  await openApp(page);
  await keptOnDevice(page, "Oats");
  hold(api, "GET /bootstrap");
  await page.clock.setSystemTime(Date.now() + 86_400_000);
  await page.reload();
  await expect(remaining(page)).toHaveText("2,200");
  await expect(list(page)).not.toContainText("Oats");
});
