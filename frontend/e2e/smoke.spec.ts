// Mobile smoke suite: the things that must keep working on every change,
// checked in a real browser at phone size. Each test starts signed in, on an
// empty dashboard, with the API mocked (see fixtures.ts).
import { expect, horizontalOverflow, openApp, test } from "./fixtures";

const BOOT_ENDPOINTS = [
  "GET /targets",
  "GET /logs",
  "GET /water/today",
  "GET /meals",
  "GET /day",
  "GET /pet/state",
  "GET /routines/weekly-plan",
];

test("boots signed in with ONE boot request, logs no errors", async ({ page, api, consoleErrors }) => {
  await openApp(page);
  await expect(page.locator("#journal-empty-actions")).toBeVisible();
  // Let the lazy warm-ups (Progress, Discover) finish too.
  await page.waitForLoadState("networkidle");
  expect(api.calls.filter((c) => c === "GET /bootstrap")).toHaveLength(1);
  for (const endpoint of BOOT_ENDPOINTS) {
    expect(api.calls.filter((c) => c === endpoint), endpoint).toHaveLength(0);
  }
  expect(consoleErrors).toEqual([]);
});

test("a backend without /bootstrap still boots, one request per slice", async ({ page, api }) => {
  api.bootstrapMissing = true;
  await openApp(page);
  await expect(page.locator("#journal-empty-actions")).toBeVisible();
  await page.waitForLoadState("networkidle");
  for (const endpoint of BOOT_ENDPOINTS) {
    expect(api.calls.filter((c) => c === endpoint), endpoint).toHaveLength(1);
  }
});

test("logs water and the total updates", async ({ page, api }) => {
  await openApp(page);
  await page.locator("#water-add-btn").click();
  await expect(page.locator("#water-current")).toHaveText(/250/);
  await expect.poll(() => api.calls.filter((c) => c === "POST /water").length).toBe(1);
});

test("logs a food manually and it appears in the journal", async ({ page, api }) => {
  await openApp(page);
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const sheet = page.locator("#manual-sheet");
  await expect(sheet).toBeVisible();
  await sheet.locator("#manual-name").fill("Greek yogurt");
  const field = (name: string) => sheet.locator(`.ingredient-input[data-field="${name}"]`).first();
  await field("weight_g").fill("200");
  // Typing a macro recomputes calories (4/4/9) — by design, see
  // src/log/IngredientsView.tsx. 20 g protein + 7 g carbs + 4 g fat = 80 + 28 + 36.
  await field("protein").fill("20");
  await field("carbs").fill("7");
  await field("fats").fill("4");
  await expect(field("calories")).toHaveValue("144");
  // Calories typed last are kept as typed (a label's own figure).
  await field("calories").fill("146");
  await sheet.locator("#manual-submit-btn").click();
  await expect(sheet).toBeHidden();
  await expect(page.locator("#log-list")).toContainText("Greek yogurt");
  await expect.poll(() => api.logs.length).toBe(1);
  expect(api.logs[0]).toMatchObject({ food_name: "Greek yogurt", calories: 146, protein: 20, carbs: 7, fats: 4 });
});

test("the empty journal opens the scan sheet in each mode", async ({ page, api: _api }) => {
  await openApp(page);
  for (const mode of ["describe", "photo"]) {
    await page.locator(`#journal-empty-actions [data-scan-mode="${mode}"]`).click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await expect(page.locator(".scan-mode-tab.active")).toHaveAttribute("data-mode", mode);
    await page.goBack();
    await expect(page.locator("#scan-sheet")).toBeHidden();
  }
});

test("every tab opens", async ({ page, api: _api }) => {
  await openApp(page);
  for (const view of ["progress", "discover", "train", "dashboard"]) {
    await page.locator(`.nav-btn[data-view="${view}"]`).click();
    await expect(page.locator(`#view-${view}`)).toBeVisible();
  }
});

test.describe("system back", () => {
  test("closes stacked sheets one at a time, then stays in the app", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await page.locator("#settings-sheet").getByRole("button", { name: /daily targets/i }).click();
    await page.locator("#open-calculator-btn").click();
    await expect(page.locator("#calculator-sheet")).toBeVisible();

    await page.goBack();
    await expect(page.locator("#calculator-sheet")).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();

    await page.goBack();
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect(page.locator("#view-dashboard")).toBeVisible();
  });

  test("returns from a tab, and from the Pantry, to the dashboard", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(page.locator("#view-train")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#view-dashboard")).toBeVisible();

    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect(page.locator("#view-saved")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#view-dashboard")).toBeVisible();
  });

  test("a sheet closed by its own button leaves nothing behind for back", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator('[data-close="add-sheet"]').click();
    await expect(page.locator("#add-sheet")).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.ironlogBackDepth ?? 0)).toBe(0);
  });
});

test.describe("routes", () => {
  const hash = (page: import("@playwright/test").Page) => page.evaluate(() => location.hash);

  test("the address bar follows the screen, and back clears it", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#view-progress")).toBeVisible();
    await expect.poll(() => hash(page)).toBe("#/progress");
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect.poll(() => hash(page)).toBe("#/train");
    await page.goBack();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect.poll(() => hash(page)).toBe("");
  });

  test("a reload stays on the same screen", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect.poll(() => hash(page)).toBe("#/discover");
    await page.reload();
    await expect(page.locator("#view-discover")).toBeVisible();
    await expect(page.locator('.nav-btn[data-view="discover"]')).toHaveClass(/active/);
  });

  test("a link straight to a screen opens it, and back after a tap goes home", async ({ page, api: _api }) => {
    // Playwright's navigations count as user-activated; a real cold launch
    // or reload does not. Model the real one: no activation until a tap.
    await page.addInitScript(() => {
      let active = false;
      for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => (active = true), true);
      Object.defineProperty(navigator, "userActivation", {
        get: () => ({ hasBeenActive: active, isActive: active }),
      });
    });
    await page.goto("/#/pantry");
    await expect(page.locator("#view-saved")).toBeVisible();
    // No tap yet, so nothing was pushed (a push without a gesture would make
    // Chrome skip the app on the next back).
    expect(await page.evaluate(() => history.state?.ironlogBackDepth ?? 0)).toBe(0);
    await page.keyboard.press("Shift"); // any gesture that changes nothing
    await expect.poll(() => page.evaluate(() => history.state?.ironlogBackDepth ?? 0)).toBe(1);
    await page.goBack();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect.poll(() => hash(page)).toBe("");
  });

  test("?view= from a notification lands on the screen and is removed from the URL", async ({ page, api: _api }) => {
    await page.goto("/?view=train");
    await expect(page.locator("#view-train")).toBeVisible();
    await expect.poll(() => page.evaluate(() => location.search + location.hash)).toBe("#/train");
  });

  test("a notification tapped while the app is open switches screen in place", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await page.evaluate(() =>
      navigator.serviceWorker.dispatchEvent(
        new MessageEvent("message", { data: { type: "ironlog:notification-navigate", view: "progress" } }),
      ),
    );
    await expect(page.locator("#view-progress")).toBeVisible();
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect.poll(() => hash(page)).toBe("#/progress");
  });

  test("opening straight onto each screen, before its data, logs no errors", async ({ page, api: _api, consoleErrors }) => {
    for (const [route, view] of [["progress", "progress"], ["discover", "discover"], ["train", "train"], ["pantry", "saved"]]) {
      // A fresh query string forces a real load; a hash-only goto would not (see routes.ts).
      await page.goto(`/?fresh=${route}#/${route}`);
      await expect(page.locator(`#view-${view}`)).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
    expect(consoleErrors).toEqual([]);
  });

  test("an unknown route is just the dashboard", async ({ page, api: _api }) => {
    await page.goto("/#/nope");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect.poll(() => hash(page)).toBe(""); // route-shaped, so the router corrects it
  });
});

for (const lang of ["en", "ro"] as const) {
  test.describe(`layout in ${lang}`, () => {
    test.use({ lang });
    for (const width of [320, 360, 375, 412]) {
      test(`no horizontal overflow at ${width}px`, async ({ page, api: _api }) => {
        await page.setViewportSize({ width, height: 800 });
        await openApp(page);
        for (const view of ["dashboard", "progress", "discover", "train"]) {
          await page.locator(`.nav-btn[data-view="${view}"]`).click();
          await expect(page.locator(`#view-${view}`)).toBeVisible();
          expect(await horizontalOverflow(page), `${view} at ${width}px`).toEqual([]);
        }
      });
    }
  });
}

test("an unreachable server ends in an honest message with a working retry", async ({ page, api }) => {
  // ~12 s of reachability retries before the failure is shown, by design.
  test.setTimeout(60_000);
  api.down = true;
  await page.goto("/");
  await expect(page.locator("#app")).toBeVisible();
  // The old copy promised a server "waking up" for up to a minute.
  await expect(page.locator("#toast")).not.toContainText(/waking|minute/i);
  // The reachability wait gives up after ~12s, then the load fails with a retry.
  const retry = page.locator("#toast-action");
  await expect(retry).toBeVisible({ timeout: 20_000 });
  await expect(retry).toHaveText(/try again/i);

  // The retry must still be there a while later — it is the only way out.
  await page.waitForTimeout(8_000);
  await expect(retry).toBeVisible();

  api.down = false;
  const before = api.calls.filter((c) => c === "GET /bootstrap").length;
  await retry.click();
  await expect.poll(() => api.calls.filter((c) => c === "GET /bootstrap").length).toBeGreaterThan(before);
  await expect(page.locator("#journal-empty-actions")).toBeVisible();
});

// Phase 2.1: the dashboard is cached per account in IndexedDB (src/data/
// persist.ts), and that cache is what an offline cold start renders.
const cachedAccounts = (page: import("@playwright/test").Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open("ironlog-query");
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("cache")) return resolve([]);
          const req = db.transaction("cache").objectStore("cache").getAllKeys();
          req.onsuccess = () => resolve(req.result.map(String));
        };
        open.onerror = () => resolve([]);
      }),
  );

test("an offline cold start shows this account's last dashboard", async ({ page, api }) => {
  test.setTimeout(60_000);
  api.logs.push({
    id: "log-1",
    food_name: "Cached oats",
    weight_g: 80,
    calories: 300,
    protein: 10,
    carbs: 54,
    fats: 5,
    fiber: 8,
    source: "manual",
    log_date: new Date().toISOString().slice(0, 10),
    logged_at: new Date().toISOString(),
  } as (typeof api.logs)[number]);
  await openApp(page);
  await expect(page.locator("#log-list")).toContainText("Cached oats");
  await expect.poll(() => cachedAccounts(page)).toHaveLength(1);

  api.down = true;
  await page.reload();
  // At once, and once the wait for the server is given up (~12 s), how old it is.
  await expect(page.locator("#log-list")).toContainText("Cached oats");
  await expect(page.locator("#toast")).toContainText(/last synced data/i, { timeout: 25_000 });
});

test("signing out deletes the account's cached dashboard", async ({ page, api: _api }) => {
  await openApp(page);
  await expect.poll(() => cachedAccounts(page)).toHaveLength(1);
  await page.locator("#settings-btn").click();
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect.poll(() => cachedAccounts(page)).toEqual([]);
});
