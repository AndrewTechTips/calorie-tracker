// A delete that is refused, or a write that fails, puts back only its own
// change (src/data/undo.ts): whatever happened meanwhile stays.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test, USER_ID } from "./fixtures";
import { seed } from "./progressWeek";

type Log = components["schemas"]["DailyLogResponse"];
const NOW = new Date().toISOString();
const log = (id: string, food_name: string, calories: number, over: Partial<Log> = {}) =>
  ({ id, food_name, calories, weight_g: 100, protein: 5, carbs: 10, fats: 2, fiber: 1, source: "manual", saved_meal_id: null, log_date: NOW.slice(0, 10), logged_at: NOW, workout_tag: "regular", ingredients: null, ...over }) as unknown as Log;

const total = (page: Page) => page.locator("#water-current");

async function logFood(page: Page, name: string) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const s = page.locator("#manual-sheet");
  await s.locator("#manual-name").fill(name);
  await s.locator('.ingredient-input[data-field="weight_g"]').first().fill("100");
  await s.locator('.ingredient-input[data-field="calories"]').first().fill("90");
  await s.locator("#manual-submit-btn").click();
  await expect(s).toBeHidden();
}

test("a delete the server refuses brings its card back, and keeps a meal logged since", async ({ page, api }) => {
  await page.clock.install();
  api.logs = [log("a", "Apple", 50), log("b", "Bread", 200)];
  api.failWith.set("DELETE /logs/a", { status: 500, detail: "no" });
  await openApp(page);
  const card = (id: string) => page.locator(`#log-list .journal-card[data-id="${id}"]`);
  await expect(card("b")).toBeVisible();
  await card("a").locator('[data-action="swipe-delete"]').dispatchEvent("click");
  await page.clock.runFor(1000);
  await expect(card("a")).toHaveCount(0);
  await logFood(page, "Cake");
  await expect.poll(() => api.logs.length).toBe(3);
  await page.clock.runFor(7000);
  await expect(card("a")).toBeVisible();
  await expect(page.locator("#log-list")).toContainText("Cake");
});

test("a glass of water that fails does not take the next one with it", async ({ page, api }) => {
  let release = () => {};
  api.holding.set(
    "POST /water",
    new Promise((resolve) => {
      release = () => resolve();
    }),
  );
  await openApp(page);
  const shown = async () => Number((await total(page).textContent())?.replace(/\D/g, ""));
  const start = await shown();
  await page.locator("#water-add-btn").click();
  await expect.poll(shown).toBe(start + 250);
  api.holding.delete("POST /water");
  await page.locator("#water-add-btn").click();
  await expect.poll(() => api.calls.filter((c) => c === "POST /water").length).toBe(2);
  await expect.poll(shown).toBe(start + 500);
  await page.waitForTimeout(300);
  api.failWith.set("POST /water", { status: 500, detail: "no" });
  release();
  await expect(page.locator("#toast")).toHaveClass(/error/);
  await expect.poll(shown).toBe(start + 250);
});

test("a delete from a past day is finished after a reload inside the undo window, unless it was undone", async ({ page, api }) => {
  seed(api);
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
  await page.locator("#bento-tile-calories").click();
  await page.locator("#day-history-list .day-history-item").nth(2).click();
  const row = (name: string) => page.locator("#day-detail-list .log-item", { hasText: name });
  const id = api.logs.find((l) => l.food_name === "Pizza" && l.calories === 750)?.id;
  await row("Chicken rice").locator('[data-action="delete"]').click();
  await expect(row("Chicken rice")).toHaveCount(0);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(row("Chicken rice")).toBeVisible();
  await row("Pizza").locator('[data-action="delete"]').click();
  await expect(row("Pizza")).toHaveCount(0);
  await page.reload();
  await expect.poll(() => api.calls.filter((c) => c.startsWith("DELETE /logs/"))).toEqual([`DELETE /logs/${id}`]);
});

test("signing out with an Undo on screen finishes the delete first", async ({ page, api }) => {
  api.logs = [log("a", "Apple", 50), log("b", "Bread", 200)];
  await openApp(page);
  await page.locator('#log-list .journal-card[data-id="a"] [data-action="swipe-delete"]').dispatchEvent("click");
  await expect(page.locator("#toast").getByRole("button", { name: "Undo" })).toBeVisible();
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  expect(api.calls.filter((c) => c.startsWith("DELETE /logs/"))).toEqual(["DELETE /logs/a"]);
  await expect(page.locator("#toast").getByRole("button", { name: "Undo" })).toBeHidden();
  // And not again when its window would have closed.
  await page.waitForTimeout(6000);
  expect(api.calls.filter((c) => c.startsWith("DELETE /logs/"))).toEqual(["DELETE /logs/a"]);
});

test("what another account left on the device is not this one's", async ({ page, api }) => {
  const mine = { deletes: `ironlog_pending_log_deletes:${USER_ID}`, zone: `ironlog_synced_timezone:${USER_ID}` };
  await page.addInitScript((mine) => {
    try {
      localStorage.setItem("ironlog_pending_log_deletes:someone-else", JSON.stringify(["theirs"]));
      localStorage.setItem(mine.deletes, JSON.stringify(["mine"]));
      // The fixtures mark this account's zone as sent already; only the old
      // device-wide mark is left, which may be anyone's.
      const zone = localStorage.getItem(mine.zone);
      localStorage.removeItem(mine.zone);
      if (zone) localStorage.setItem("ironlog_synced_timezone", zone);
    } catch {
      // about:blank
    }
  }, mine);
  await openApp(page);
  await expect.poll(() => api.calls.includes("DELETE /logs/mine")).toBe(true);
  expect(api.calls).not.toContain("DELETE /logs/theirs");
  expect(api.calls).toContain("PUT /day/timezone");
  expect(await page.evaluate(() => localStorage.getItem("ironlog_pending_log_deletes:someone-else"))).toBe('["theirs"]');
});

test("a delete that fails as you sign out puts nothing back on the next screen", async ({ page, api }) => {
  api.logs = [log("a", "Apple", 50)];
  let release = () => {};
  api.holding.set(
    "DELETE /logs/a",
    new Promise((resolve) => {
      release = () => resolve();
    }),
  );
  api.failWith.set("DELETE /logs/a", { status: 500, detail: "too late" });
  await openApp(page);
  await page.locator('#log-list .journal-card[data-id="a"] [data-action="swipe-delete"]').dispatchEvent("click");
  await expect(page.locator("#toast").getByRole("button", { name: "Undo" })).toBeVisible();
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  // The sign-out does not wait for a server that does not answer.
  await expect(page.locator("#auth-screen")).toBeVisible();
  release();
  await page.waitForTimeout(800);
  await expect(page.getByText("too late")).toHaveCount(0);
});

test("a deleted glass comes back with Undo, in its place", async ({ page, api }) => {
  await openApp(page);
  const shown = async () => Number((await total(page).textContent())?.replace(/\D/g, ""));
  const start = await shown();
  for (const n of [1, 2]) {
    await page.locator("#water-add-btn").click();
    await expect.poll(() => api.calls.filter((c) => c === "POST /water").length).toBe(n);
  }
  await page.locator("#water-manage-btn").click();
  const rows = page.locator("#water-entries-list .log-item");
  await expect(rows).toHaveCount(2);
  await rows.nth(1).locator('[data-action="delete-water"]').click();
  await expect(rows).toHaveCount(1);
  await expect.poll(shown).toBe(start + 250);
  await page.locator("#toast-action").click();
  await expect(rows).toHaveCount(2);
  await expect.poll(shown).toBe(start + 500);
  await page.waitForTimeout(6500);
  expect(api.writes.filter((w) => w.key === "DELETE /water/:id")).toHaveLength(0);
});
