// What belongs to whom, and to which day: answers that come after signing out,
// a midnight without a connection, an offline start the next morning, a photo
// from an edit that was given up. Written against the old code in js/app.js
// first, then kept.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { installDevices, photo } from "./scanDevices";

type Log = components["schemas"]["DailyLogResponse"];

/** A local day, as the app writes it, and noon on it. */
const DAY = 86_400_000;
const noon = (daysFromNow = 0) => {
  const at = new Date(Date.now() + daysFromNow * DAY);
  at.setHours(12, 0, 0, 0);
  return at;
};
const dateOf = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

const log = (id: string, food_name: string, at: Date, calories = 300) =>
  ({
    id, food_name, calories, weight_g: 100, protein: 5, carbs: 10, fats: 2, fiber: 1, source: "manual", saved_meal_id: null,
    log_date: dateOf(at), logged_at: at.toISOString(), workout_tag: "regular", ingredients: null,
  }) as unknown as Log;

const list = (page: Page) => page.locator("#log-list");
const remaining = (page: Page) => page.locator("#cal-remaining");
const toast = (page: Page) => page.locator("#toast");
const manual = (page: Page) => page.locator("#manual-sheet");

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

async function signOut(page: Page) {
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await expect(page.locator("#logout-btn")).toBeVisible();
  await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
  await expect(page.locator("#auth-screen")).toBeVisible();
}

/** The dashboards kept on the device for an offline start. */
const cached = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open("ironlog-query");
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("cache")) return resolve("");
          const req = db.transaction("cache").objectStore("cache").getAll();
          req.onsuccess = () => {
            db.close();
            resolve(JSON.stringify(req.result));
          };
        };
      }),
  );

test.describe("an answer that comes after signing out", () => {
  test("a refresh still on its way shows nothing of the account that left", async ({ page, api }) => {
    await openApp(page);
    await expect(remaining(page)).toHaveText("2,200");
    api.logs = [log("late", "Secret snack", new Date(), 700)];
    const release = hold(api, "GET /bootstrap");
    const asked = api.calls.length;
    // The offline queue's "connection is back" does not reload; the pull does.
    await page.evaluate(() => {
      const view = document.getElementById("view-dashboard") as HTMLElement;
      const at = (y: number) => [new Touch({ identifier: 1, target: view, clientX: 200, clientY: y })];
      const fire = (type: string, y: number) =>
        view.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : at(y), targetTouches: type === "touchend" ? [] : at(y), changedTouches: at(y) }));
      fire("touchstart", 200);
      for (let y = 220; y <= 520; y += 20) fire("touchmove", y);
      fire("touchend", 520);
    });
    await expect.poll(() => api.calls.slice(asked).includes("GET /bootstrap")).toBe(true);
    await signOut(page);
    release();
    await page.waitForTimeout(1500);
    await expect(list(page)).not.toContainText("Secret snack");
    await expect(toast(page)).not.toHaveClass(/show/);
    expect((await toast(page).textContent())?.trim()).toBe("");
    await expect(page.locator("h1.greeting")).not.toContainText("Test User");
    expect(await cached(page)).not.toContain("Secret snack");
  });

  test("the Progress tab keeps nothing that arrives after they have gone", async ({ page, api }) => {
    api.weights = [{ id: "w1", log_date: dateOf(new Date()), weight_kg: 93.7, created_at: new Date().toISOString() }] as unknown as MockApi["weights"];
    const release = hold(api, "GET /trends");
    await openApp(page);
    // Fetched by itself, soon after the start.
    await expect.poll(() => api.calls.includes("GET /weight"), { timeout: 15_000 }).toBe(true);
    await signOut(page);
    release();
    await page.waitForTimeout(1000);
    expect(await page.locator("#view-progress").textContent()).not.toContain("93.7");
  });
});

test.describe("a new day", () => {
  test("with no connection at midnight, the app still turns the page, and catches up later", async ({ page, api }) => {
    const lateToday = noon();
    lateToday.setHours(23, 58, 30);
    await page.clock.install({ time: lateToday });
    api.day = { date: dateOf(lateToday), ended: true };
    api.logs = [log("a", "Late pizza", lateToday)];
    await openApp(page);
    await expect(list(page)).toContainText("Late pizza");
    await expect(remaining(page)).toHaveText("1,900");

    api.down = true;
    await page.clock.runFor(180_000);
    await expect(list(page)).not.toContainText("Late pizza");
    await expect(remaining(page)).toHaveText("2,200");

    // Back online: the server's own word for the day, asked for again.
    const tomorrow = new Date(lateToday.getTime() + 180_000);
    api.down = false;
    api.day = { date: dateOf(tomorrow), ended: false };
    api.targets = { ...api.targets, effective_daily_calories: 2000 } as MockApi["targets"];
    await page.clock.runFor(120_000);
    // "Trim tomorrow" was for this day: its smaller budget is in effect.
    await expect(remaining(page)).toHaveText("2,000");
  });

  test("a trim made yesterday applies when the day turns, without reopening the app", async ({ page, api }) => {
    const late = noon();
    late.setHours(23, 58, 30);
    await page.clock.install({ time: late });
    api.day = { date: dateOf(late), ended: false };
    await openApp(page);
    await expect(remaining(page)).toHaveText("2,200");
    api.day = { date: dateOf(new Date(late.getTime() + 180_000)), ended: false };
    api.targets = { ...api.targets, effective_daily_calories: 2000 } as MockApi["targets"];
    await page.clock.runFor(180_000);
    await expect(remaining(page)).toHaveText("2,000");
  });

  test("opened offline the next morning, it is a new day: empty, open, and logged to today", async ({ page, api }) => {
    test.setTimeout(60_000);
    api.day = { date: dateOf(noon()), ended: true };
    api.logs = [log("a", "Last night's pizza", noon())];
    await openApp(page);
    await expect(list(page)).toContainText("Last night's pizza");
    await expect.poll(() => cached(page)).toContain("Last night's pizza");

    api.down = true;
    const morning = noon(1);
    await page.clock.setSystemTime(morning);
    await page.reload();
    await expect(toast(page)).toContainText(/last synced data/i, { timeout: 25_000 });
    await expect(list(page)).not.toContainText("Last night's pizza");
    await expect(remaining(page)).toHaveText("2,200");

    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    await manual(page).locator("#manual-name").fill("Breakfast");
    await manual(page).locator('.ingredient-input[data-field="weight_g"]').first().fill("100");
    await manual(page).locator('.ingredient-input[data-field="calories"]').first().fill("250");
    await manual(page).locator("#manual-submit-btn").click();
    await expect(list(page)).toContainText("Breakfast");
    const dates = await page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const poll = () => {
            const open = indexedDB.open("ironlog-db");
            open.onsuccess = () => {
              const req = open.result.transaction("writeQueue").objectStore("writeQueue").getAll();
              req.onsuccess = () => {
                open.result.close();
                if (req.result.length) resolve(req.result.map((w) => w.payload.log_date));
                else setTimeout(poll, 100);
              };
            };
          };
          poll();
        }),
    );
    expect(dates).toEqual([dateOf(morning)]);
  });
});

test.describe("a photo added while editing an entry", () => {
  const card = (page: Page, id: string) => page.locator(`.journal-card[data-id="${id}"]`);
  const edited = (api: MockApi) => api.writes.filter((w) => w.key === "PATCH /logs/:id").length;

  /** Edits Toast, adds a photo, and is back in Toast's form. */
  async function withPhoto(page: Page, api: MockApi) {
    await installDevices(page);
    api.logs = [log("a", "Toast", new Date()), log("b", "Soup", new Date())];
    await openApp(page);
    await card(page, "a").locator(".journal-card-content").click();
    await page.locator('#manual-smart-tools [data-scan-mode="photo"]').click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 800, 600));
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await page.locator("#scan-confirm-btn").click();
    await expect(page.locator("#scan-sheet")).toBeHidden();
    await expect(manual(page)).toBeVisible();
  }

  test("goes to that entry when it is saved", async ({ page, api }) => {
    await withPhoto(page, api);
    await page.locator("#manual-submit-btn").click();
    await expect.poll(() => edited(api)).toBe(1);
    await expect(card(page, "a").locator(".journal-card-photo")).toHaveAttribute("src", /^blob:/);
  });

  for (const [id, next] of [["b", "to the next entry edited"], ["a", "to the same one, edited again"]] as const)
  test(`given up by pulling the sheet down, it does not go ${next}`, async ({ page, api }) => {
    await withPhoto(page, api);
    await page.waitForTimeout(600); // it slides up first
    const handle = await manual(page).locator(".sheet-handle").first().boundingBox();
    if (!handle) throw new Error("no handle");
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 450, { steps: 12 });
    await page.mouse.up();
    await expect(manual(page)).toBeHidden();
    await card(page, id).locator(".journal-card-content").click();
    await expect(manual(page)).toBeVisible();
    await manual(page).locator('.ingredient-input[data-field="calories"]').first().fill("210");
    await page.locator("#manual-submit-btn").click();
    await expect.poll(() => edited(api)).toBe(1);
    await page.waitForTimeout(1500);
    await expect(card(page, id).locator(".journal-card-photo")).toHaveCount(0);
  });
});

test("Ollie's 3D model is downloaded ahead, once the app is idle", async ({ page, api: _api }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/\/ollie-[\w-]{8}\.glb$/.test(r.url())) asked.push(r.url());
  });
  await openApp(page);
  await expect.poll(() => asked.length, { timeout: 10_000 }).toBe(1);
});
