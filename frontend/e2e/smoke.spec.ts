// Mobile smoke suite: the things that must keep working on every change,
// checked in a real browser at phone size. Each test starts signed in, on an
// empty dashboard, with the API mocked (see fixtures.ts).
import { expect, horizontalOverflow, openApp, test } from "./fixtures";

const BOOT_ENDPOINTS = ["GET /targets", "GET /logs", "GET /water/today", "GET /meals", "GET /day", "GET /pet/state"];

test("boots signed in, requests each boot endpoint once, logs no errors", async ({ page, api, consoleErrors }) => {
  await openApp(page);
  await expect(page.locator("#journal-empty-actions")).toBeVisible();
  // Let the lazy warm-ups (Progress, Discover) finish too.
  await page.waitForLoadState("networkidle");
  for (const endpoint of BOOT_ENDPOINTS) {
    expect(api.calls.filter((c) => c === endpoint), endpoint).toHaveLength(1);
  }
  expect(consoleErrors).toEqual([]);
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
  // ingredientsList.js. 20 g protein + 7 g carbs + 4 g fat = 80 + 28 + 36.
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
  const before = api.calls.filter((c) => c === "GET /targets").length;
  await retry.click();
  await expect.poll(() => api.calls.filter((c) => c === "GET /targets").length).toBeGreaterThan(before);
  await expect(page.locator("#journal-empty-actions")).toBeVisible();
});
