// A food log on its way to the server: shown at once, waiting offline, sent
// later, refused, deleted or edited before it is there. Written against the
// old code in js/app.js first, then kept.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test, USER_ID } from "./fixtures";
import { seed } from "./progressWeek";

type Log = components["schemas"]["DailyLogResponse"];
const NOW = new Date().toISOString();
const log = (id: string, food_name: string, calories = 100, over: Partial<Log> = {}) =>
  ({ id, food_name, calories, weight_g: 100, protein: 5, carbs: 10, fats: 2, fiber: 1, source: "manual", saved_meal_id: null, log_date: NOW.slice(0, 10), logged_at: NOW, workout_tag: "regular", ingredients: null, ...over }) as unknown as Log;
const meal = (over = {}) => ({ id: "m1", name: "Oat bowl", weight_g: 200, calories: 400, protein: 20, carbs: 50, fats: 10, fiber: 5, type: "meal", servings: 1, ingredients: null, created_at: NOW, ...over }) as unknown as MockApi["savedMeals"][number];

const list = (page: Page) => page.locator("#log-list");
const cards = (page: Page) => list(page).locator(".journal-card:not(.is-divider)");
const named = (page: Page, name: string) => cards(page).filter({ hasText: name });
const manual = (page: Page) => page.locator("#manual-sheet");
const toast = (page: Page) => page.locator("#toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Undo" });
const count = (api: MockApi, call: string) => api.calls.filter((c) => c === call).length;
const field = (page: Page, f: string) => manual(page).locator(`.ingredient-input[data-field="${f}"]`).first();
const remove = (page: Page, name: string) => named(page, name).locator('[data-action="swipe-delete"]').dispatchEvent("click");
const online = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("online")));

async function logFood(page: Page, name: string, calories = "90") {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  await manual(page).locator("#manual-name").fill(name);
  await field(page, "weight_g").fill("100");
  await field(page, "calories").fill(calories);
  await manual(page).locator("#manual-submit-btn").click();
  await expect(manual(page)).toBeHidden();
}

/** Holds a route's answer; the returned function lets it through. */
function hold(api: MockApi, route: string) {
  let release = () => {};
  api.holding.set(route, new Promise((resolve) => {
    release = () => resolve();
  }));
  return () => {
    api.holding.delete(route);
    release();
  };
}

const queued = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ type: string; ownerId: string | null; payload: { food_name?: string; calories?: number } }[]>((resolve) => {
        const open = indexedDB.open("ironlog-db");
        open.onsuccess = () => {
          const req = open.result.transaction("writeQueue").objectStore("writeQueue").getAll();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result);
          };
        };
      }),
  );
const markers = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]"), `ironlog_pending_log_deletes:${USER_ID}`);

async function offlineCake(page: Page, api: MockApi) {
  await openApp(page);
  api.down = true;
  await logFood(page, "Cake");
  await expect(named(page, "Cake")).toHaveClass(/journal-card-pending/);
  await expect(toast(page)).toContainText("You're offline");
}

test.describe("refused", () => {
  test("the meal comes off again, and the day with it", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await openApp(page);
    api.failWith.set("POST /logs", { status: 422, detail: "Too heavy" });
    await logFood(page, "Cake");
    await expect(toast(page)).toContainText("Too heavy");
    await expect(named(page, "Cake")).toHaveCount(0);
    await expect(page.locator("#cal-remaining")).toHaveText("2,100");
    await expect(named(page, "Apple")).toHaveCount(1);
  });

  test("by an ended day, in its own words", async ({ page, api }) => {
    await openApp(page);
    api.failWith.set("POST /logs", { status: 409, detail: "Today has been ended" });
    await logFood(page, "Cake");
    await expect(toast(page)).toContainText("resume at midnight");
    await expect(cards(page)).toHaveCount(0);
  });
});

test.describe("offline", () => {
  test("it waits, says so, and is sent once when the connection is back", async ({ page, api }) => {
    await offlineCake(page, api);
    await expect(page.locator("#offline-banner")).toContainText("1 waiting");
    // It is no wall in front of the header: that can last all day.
    await page.locator("#settings-btn").click({ trial: true });
    api.down = false;
    await online(page);
    await expect(named(page, "Cake")).not.toHaveClass(/journal-card-pending/);
    await expect(toast(page)).toContainText("Synced 1");
    await expect(page.locator("#offline-banner")).toBeHidden();
    await expect(cards(page)).toHaveCount(1);
    expect(api.logs.map((l) => l.food_name)).toEqual(["Cake"]);
    expect(await queued(page)).toEqual([]);
  });

  test("the app reopened with the connection back sends it, and shows it once", async ({ page, api }) => {
    await offlineCake(page, api);
    api.down = false;
    const release = hold(api, "POST /logs");
    await page.reload();
    await expect(named(page, "Cake")).toHaveCount(1);
    await expect(named(page, "Cake")).toHaveClass(/journal-card-pending/);
    release();
    await expect.poll(() => api.logs.length).toBe(1);
    await expect(named(page, "Cake")).not.toHaveClass(/journal-card-pending/);
    await expect(cards(page)).toHaveCount(1);
  });

  test("deleted again, it is never sent, and nothing is left behind", async ({ page, api }) => {
    await offlineCake(page, api);
    await page.clock.install();
    await remove(page, "Cake");
    await expect(undo(page)).toBeVisible();
    await page.clock.runFor(8000);
    await expect(cards(page)).toHaveCount(0);
    await expect.poll(() => queued(page)).toEqual([]);
    await expect.poll(() => markers(page)).toEqual([]);
    await expect(toast(page)).not.toHaveClass(/error/);
    api.down = false;
    await online(page);
    await page.waitForTimeout(400);
    expect(api.logs).toEqual([]);
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  test("a delete of a waiting meal, finished by a reload, does not go to the server either", async ({ page, api }) => {
    await offlineCake(page, api);
    await remove(page, "Cake");
    await expect(undo(page)).toBeVisible();
    api.down = false;
    await page.reload();
    await expect(page.locator("#journal-empty-actions")).toBeVisible();
    await expect.poll(() => queued(page)).toEqual([]);
    expect(await markers(page)).toEqual([]);
    await page.waitForTimeout(500);
    expect(api.logs).toEqual([]);
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  test("the server stumbling over it is not a reason to lose it", async ({ page, api }) => {
    await offlineCake(page, api);
    api.down = false;
    for (const status of [503, 500, 429]) {
      api.failWith.set("POST /logs", { status, detail: "busy" });
      const before = count(api, "POST /logs");
      await online(page);
      await expect.poll(() => count(api, "POST /logs")).toBeGreaterThan(before);
      await page.waitForTimeout(250);
      await expect(named(page, "Cake")).toHaveCount(1);
    }
    api.failWith.clear();
    await online(page);
    await expect.poll(() => api.logs.length).toBe(1);
  });

  test("the server saying no to it is: it comes off, and says so", async ({ page, api }) => {
    await offlineCake(page, api);
    api.down = false;
    api.failWith.set("POST /logs", { status: 422, detail: "no" });
    await online(page);
    await expect(toast(page)).toContainText("couldn't be saved");
    await expect(cards(page)).toHaveCount(0);
    expect(await queued(page)).toEqual([]);
  });

  test("a change to a waiting meal goes with it", async ({ page, api }) => {
    await offlineCake(page, api);
    await named(page, "Cake").locator(".journal-card-content").click();
    await field(page, "calories").fill("444");
    await manual(page).locator("#manual-submit-btn").click();
    await expect(manual(page)).toBeHidden();
    await expect(named(page, "Cake")).toContainText("444");
    await page.waitForTimeout(400);
    await expect(named(page, "Cake")).toContainText("444");
    expect((await queued(page)).map((q) => q.payload.calories)).toEqual([444]);
    api.down = false;
    await online(page);
    await expect.poll(() => api.logs.map((l) => l.calories)).toEqual([444]);
    expect(api.calls.filter((c) => c.startsWith("PATCH"))).toEqual([]);
  });

  test("a saved meal waits too", async ({ page, api }) => {
    api.savedMeals = [meal()];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    api.down = true;
    await page.locator('.pantry-card[data-id="m1"] .pantry-card-hit').click();
    await expect(toast(page)).toContainText("You're offline");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(named(page, "Oat bowl")).toHaveClass(/journal-card-pending/);
    api.down = false;
    await online(page);
    await expect.poll(() => api.logs.map((l) => [l.food_name, l.saved_meal_id])).toEqual([["Oat bowl", "m1"]]);
  });

  test("news of it does not take an Undo off the screen", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await offlineCake(page, api);
    await remove(page, "Apple");
    await expect(undo(page)).toBeVisible();
    api.down = false;
    await online(page);
    await expect.poll(() => api.logs.length).toBe(2);
    await page.waitForTimeout(300);
    await expect(undo(page)).toBeVisible();
  });

  test("it is never sent as the next account's", async ({ page, api }) => {
    await openApp(page);
    const release = hold(api, "POST /logs");
    await logFood(page, "Cake");
    await expect.poll(() => count(api, "POST /logs")).toBe(1);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    api.down = true;
    release();
    await expect.poll(() => queued(page)).toMatchObject([{ type: "createLog", ownerId: USER_ID, payload: { food_name: "Cake" } }]);
    await expect(list(page)).not.toContainText("Cake");
  });
});

test.describe("before the server has answered", () => {
  test("a meal deleted is deleted there too", async ({ page, api }) => {
    await openApp(page);
    const release = hold(api, "POST /logs");
    await page.clock.install();
    await logFood(page, "Cake");
    await remove(page, "Cake");
    await page.clock.runFor(1000);
    await expect(cards(page)).toHaveCount(0);
    release();
    await expect.poll(() => api.logs.length).toBe(1);
    await page.clock.runFor(8000);
    await expect.poll(() => api.calls.filter((c) => c.startsWith("DELETE"))).toEqual(["DELETE /logs/log-1"]);
    await expect(cards(page)).toHaveCount(0);
    await expect.poll(() => markers(page)).toEqual([]);
    await expect(toast(page)).not.toHaveClass(/error/);
  });

  test("undone, it is the real one: it can be edited", async ({ page, api }) => {
    await openApp(page);
    const release = hold(api, "POST /logs");
    await logFood(page, "Cake");
    await remove(page, "Cake");
    await expect(undo(page)).toBeVisible();
    release();
    await expect.poll(() => api.logs.length).toBe(1);
    await page.waitForTimeout(200);
    await undo(page).click();
    await expect(named(page, "Cake")).toHaveCount(1);
    expect(await markers(page)).toEqual([]);
    await named(page, "Cake").locator(".journal-card-content").click();
    await field(page, "calories").fill("333");
    await manual(page).locator("#manual-submit-btn").click();
    await expect.poll(() => api.calls.filter((c) => c.startsWith("PATCH"))).toEqual(["PATCH /logs/log-1"]);
  });

  test("one opened to be edited is edited there, whenever the answer comes", async ({ page, api }) => {
    await openApp(page);
    const release = hold(api, "POST /logs");
    await logFood(page, "Cake");
    await named(page, "Cake").locator(".journal-card-content").click();
    await field(page, "calories").fill("333");
    release();
    await expect.poll(() => api.logs.length).toBe(1);
    await page.waitForTimeout(200);
    await manual(page).locator("#manual-submit-btn").click();
    await expect.poll(() => api.calls.filter((c) => c.startsWith("PATCH"))).toEqual(["PATCH /logs/log-1"]);
    await expect(named(page, "Cake")).toContainText("333");
    await expect(toast(page)).not.toHaveClass(/error/);
    await expect(cards(page)).toHaveCount(1);
  });

  test("a saved meal's Undo takes it off at once, and off the server when it is there", async ({ page, api }) => {
    api.savedMeals = [meal()];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    const release = hold(api, "POST /meals/m1/log");
    await page.locator('.pantry-card[data-id="m1"] .pantry-card-hit').click();
    await undo(page).click();
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(cards(page)).toHaveCount(0);
    release();
    await expect.poll(() => api.logs).toEqual([]);
    await expect.poll(() => api.calls.filter((c) => c.startsWith("DELETE"))).toEqual(["DELETE /logs/log-1"]);
    await expect(cards(page)).toHaveCount(0);
  });
});

test.describe("deleting", () => {
  test("twice from a past day is one delete", async ({ page, api }) => {
    seed(api);
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await page.locator("#bento-tile-calories").click();
    await page.locator("#day-history-list .day-history-item").nth(2).click();
    const row = page.locator("#day-detail-list .log-item", { hasText: "Pizza" });
    await row.locator('[data-action="delete"]').evaluate((b: HTMLElement) => {
      b.click();
      b.click();
    });
    await expect(row).toHaveCount(0);
    await expect.poll(() => api.calls.filter((c) => c.startsWith("DELETE")).length, { timeout: 9000 }).toBe(1);
    await page.waitForTimeout(600);
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toHaveLength(1);
  });

  test("a deleted meal is gone from the offline copy too", async ({ page, api }) => {
    test.setTimeout(60_000);
    api.logs = [log("a", "Apple"), log("b", "Bread")];
    await openApp(page);
    await remove(page, "Apple");
    await expect(named(page, "Apple")).toHaveCount(0);
    // The copy is written a second behind.
    await page.waitForTimeout(1500);
    api.down = true;
    await page.reload();
    await expect(named(page, "Bread")).toBeVisible({ timeout: 25_000 });
    await expect(named(page, "Apple")).toHaveCount(0);
  });
});
