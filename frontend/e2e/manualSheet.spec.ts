// The manual-entry sheet in each of its modes: a new entry, editing a logged
// one, editing a saved meal, and the Smart Tools hand-off to the scan sheet and
// back.
import type { Page, Request } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const TODAY = new Date().toISOString().slice(0, 10);
const NOW = `${TODAY}T09:00:00Z`;
const sheet = (page: Page) => page.locator("#manual-sheet");
const toast = (page: Page) => page.locator("#toast");
const field = (page: Page, name: string, row = 0) =>
  page.locator("#manual-ingredients-list .ingredient-row").nth(row).locator(`.ingredient-input[data-field="${name}"]`).first();
const tag = (page: Page, type: string) => page.locator(`#manual-workout-tag [data-type="${type}"]`);

function logBodies(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/logs")) bodies.push(r.postDataJSON());
  });
  return bodies;
}

const logRow = (over: Partial<Schemas["DailyLogResponse"]> = {}) =>
  ({
    id: "a",
    food_name: "Toast",
    weight_g: 60,
    calories: 120,
    protein: 5,
    carbs: 17,
    fats: 4,
    fiber: 2,
    source: "manual",
    saved_meal_id: null,
    log_date: TODAY,
    logged_at: NOW,
    workout_tag: "regular",
    ingredients: [{ food_name: "Toast", weight_g: 60, calories: 120, protein: 5, carbs: 17, fats: 4, fiber: 2, sugar: 2, sodium: 220 }],
    ...over,
  }) as unknown as Schemas["DailyLogResponse"];

async function openNew(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  await expect(sheet(page)).toBeVisible();
}

async function openLog(page: Page, id = "a") {
  await page.locator(`.journal-card[data-id="${id}"] .journal-card-content`).click();
  await expect(sheet(page)).toBeVisible();
}

test.describe("a new entry", () => {
  test("shows every control; a post-workout favorite logs the entry and saves the product", async ({ page, api }) => {
    const bodies = logBodies(page);
    await openApp(page);
    await openNew(page);
    await expect(page.locator("#manual-sheet-title")).toHaveText("Manual entry");
    await expect(page.locator("#manual-submit-btn")).toHaveText("Log food");
    await expect(page.locator("#manual-day-picker")).toBeVisible();
    await expect(page.locator("#manual-smart-tools")).toBeVisible();
    await expect(page.locator("#manual-save-favorite-row")).toBeVisible();
    await expect(page.locator("#manual-workout-tag-row")).toBeVisible();
    await expect(tag(page, "regular")).toHaveClass(/active/);
    await expect(page.locator("#manual-favorite-type")).toBeHidden();

    await page.locator("#manual-name").fill("Protein shake");
    await tag(page, "post_workout").click();
    await expect(tag(page, "post_workout")).toHaveClass(/active/);
    await expect(tag(page, "regular")).not.toHaveClass(/active/);
    await page.locator("#manual-save-favorite-row").click();
    await expect(page.locator("#manual-save-favorite")).toBeChecked();
    await expect(page.locator("#manual-favorite-type")).toBeVisible();
    await page.locator('#manual-favorite-type [data-type="product"]').click();
    await field(page, "weight_g").fill("300");
    await field(page, "protein").fill("30");
    await field(page, "carbs").fill("10");
    await field(page, "fats").fill("3");
    await page.locator("#manual-submit-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ food_name: "Protein shake", source: "manual", workout_tag: "post_workout", weight_g: 300, calories: 187, protein: 30 });
    expect(bodies[0]).toMatchObject({ log_date: TODAY });
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals").length).toBe(1);
    expect(api.writes.find((w) => w.key === "POST /meals")?.body).toMatchObject({ name: "Protein shake", type: "product" });
    await expect(page.locator("#log-list")).toContainText("Protein shake");
  });

  test("with no weight it says so and keeps the sheet", async ({ page, api }) => {
    await openApp(page);
    await openNew(page);
    await page.locator("#manual-name").fill("Mystery");
    await field(page, "calories").fill("200");
    await page.locator("#manual-submit-btn").click();
    await expect(toast(page)).toContainText("Enter a weight for at least one ingredient");
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator("#manual-name")).toHaveValue("Mystery");
    expect(api.logs).toHaveLength(0);
  });

  test("a reopened sheet starts clean: no favorite, regular timing", async ({ page, api: _api }) => {
    await openApp(page);
    await openNew(page);
    await tag(page, "pre_workout").click();
    await page.locator("#manual-save-favorite-row").click();
    await page.locator('#manual-sheet [data-close="manual-sheet"]').first().click();
    await expect(sheet(page)).toBeHidden();
    await openNew(page);
    await expect(page.locator("#manual-save-favorite")).not.toBeChecked();
    await expect(page.locator("#manual-favorite-type")).toBeHidden();
    await expect(tag(page, "regular")).toHaveClass(/active/);
  });
});

test.describe("editing a logged entry", () => {
  test("the form says so; a direct edit is applied at once and sent as typed", async ({ page, api }) => {
    api.logs = [logRow({ workout_tag: "pre_workout" })];
    await openApp(page);
    await openLog(page);
    await expect(page.locator("#manual-sheet-title")).toHaveText("Edit food");
    await expect(page.locator("#manual-submit-btn")).toHaveText("Save changes");
    await expect(page.locator("#manual-day-picker")).toBeHidden();
    await expect(page.locator("#manual-save-favorite-row")).toBeHidden();
    await expect(page.locator("#manual-smart-tools")).toBeVisible();
    await expect(page.locator("#manual-workout-tag-row")).toBeVisible();
    await expect(tag(page, "pre_workout")).toHaveClass(/active/);
    await expect(page.locator("#manual-name")).toHaveValue("Toast");
    await field(page, "calories").fill("150");
    await page.locator("#manual-submit-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect(toast(page)).toContainText("Updated!");
    await expect(page.locator('.journal-card[data-id="a"]')).toContainText("150");
    await expect.poll(() => api.writes.filter((w) => w.key === "PATCH /logs/:id").length).toBe(1);
    expect(api.writes.find((w) => w.key === "PATCH /logs/:id")?.body).toMatchObject({
      log: "a",
      food_name: "Toast",
      calories: 150,
      weight_g: 60,
      workout_tag: "pre_workout",
    });
  });

  test("a correction saved as a custom food says it will be remembered", async ({ page, api }) => {
    api.logs = [logRow()];
    api.customFoodSaved = true;
    await openApp(page);
    await openLog(page);
    await field(page, "protein").fill("6");
    await page.locator("#manual-submit-btn").click();
    await expect(toast(page)).toContainText("Saved — we'll use your values for this food next time");
    expect(api.writes.find((w) => w.key === "PATCH /logs/:id")?.body).toMatchObject({ corrected: [0] });
  });

  test("a new weight alone is not sent as a correction", async ({ page, api }) => {
    api.logs = [logRow()];
    await openApp(page);
    await openLog(page);
    await field(page, "weight_g").fill("120");
    await page.locator("#manual-submit-btn").click();
    await expect.poll(() => api.writes.find((w) => w.key === "PATCH /logs/:id")?.body).toMatchObject({ weight_g: 120, corrected: [] });
  });

  test("a new name waits for the re-estimate, and sends only the name, the weight and the timing", async ({ page, api }) => {
    api.logs = [logRow()];
    await openApp(page);
    await openLog(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/logs/a", async (route) => {
      if (route.request().method() === "PATCH") await held;
      await route.fallback();
    });
    await page.locator("#manual-name").fill("Rye bread");
    await page.locator("#manual-submit-btn").click();
    // The re-estimate cannot be faked, so the sheet waits, and says so.
    await expect(page.locator("#manual-submit-btn")).toHaveText("Updating…");
    await expect(page.locator("#manual-submit-btn")).toBeDisabled();
    await expect(sheet(page)).toBeVisible();
    release();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('.journal-card[data-id="a"]')).toContainText("Rye bread");
    // The mock re-estimates at 2 kcal/g: 60 g → 120.
    const body = api.writes.find((w) => w.key === "PATCH /logs/:id")?.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["food_name", "log", "weight_g", "workout_tag"]);
    expect(body).toMatchObject({ food_name: "Rye bread", weight_g: 60, workout_tag: "regular" });
    await expect(page.locator("#manual-submit-btn")).toHaveText("Save changes");
  });

  test("a failed edit puts the entry back and says so", async ({ page, api }) => {
    api.logs = [logRow()];
    api.failing.add("PATCH /logs/a");
    await openApp(page);
    await openLog(page);
    await field(page, "calories").fill("999");
    await page.locator("#manual-submit-btn").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(page.locator('.journal-card[data-id="a"] .journal-card-content')).not.toContainText("999");
    await expect(page.locator('.journal-card[data-id="a"]')).toContainText("120");
  });
});

test.describe("editing a saved meal", () => {
  test("is a saved meal's form, and keeps its type and servings", async ({ page, api }) => {
    api.savedMeals = [
      { id: "m1", name: "Granola", weight_g: 80, calories: 360, protein: 8, carbs: 50, fats: 14, fiber: 6, type: "product", servings: 2, created_at: NOW } as Schemas["SavedMealResponse"],
    ];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect(page.locator("#view-saved")).toBeVisible();
    await page.locator('[data-id="m1"] .pantry-more').click();
    await page.locator("#pantry-item-edit").click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator("#manual-sheet-title")).toHaveText("Edit saved meal");
    await expect(page.locator("#manual-submit-btn")).toHaveText("Save changes");
    await expect(page.locator("#manual-day-picker")).toBeHidden();
    await expect(page.locator("#manual-workout-tag-row")).toBeHidden();
    await expect(page.locator("#manual-save-favorite-row")).toBeHidden();
    await expect(page.locator("#manual-smart-tools")).toBeVisible();
    await field(page, "calories").fill("340");
    await page.locator("#manual-submit-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect(toast(page)).toContainText("Updated!");
    expect(api.writes.find((w) => w.key === "PUT /meals/:id")?.body).toMatchObject({ meal: "m1", name: "Granola", calories: 340, type: "product", servings: 2 });
    expect(api.logs).toHaveLength(0);
  });
});

test.describe("a saved meal", () => {
  async function openPantry(page: Page) {
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect(page.locator("#view-saved")).toBeVisible();
  }

  test("composed from + New has no day, no timing, no favorite and no Smart Tools", async ({ page, api: _api }) => {
    await openPantry(page);
    await page.locator("#new-saved-meal-btn").click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator("#manual-sheet-title")).toHaveText("New saved meal");
    await expect(page.locator("#manual-submit-btn")).toHaveText("Save as favorite");
    await expect(page.locator("#manual-day-picker")).toBeHidden();
    await expect(page.locator("#manual-workout-tag-row")).toBeHidden();
    await expect(page.locator("#manual-save-favorite-row")).toBeHidden();
    await expect(page.locator("#manual-smart-tools")).toBeHidden();
  });

  test("a failed update keeps the form, its values and a working button", async ({ page, api }) => {
    api.savedMeals = [
      { id: "m1", name: "Granola", weight_g: 80, calories: 360, protein: 8, carbs: 50, fats: 14, fiber: 6, type: "meal", servings: 1, created_at: NOW } as Schemas["SavedMealResponse"],
    ];
    api.failing.add("PUT /meals/m1");
    await openPantry(page);
    await page.locator('[data-id="m1"] .pantry-more').click();
    await page.locator("#pantry-item-edit").click();
    await field(page, "calories").fill("340");
    await page.locator("#manual-submit-btn").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(sheet(page)).toBeVisible();
    await expect(field(page, "calories")).toHaveValue("340");
    await expect(page.locator("#manual-submit-btn")).toHaveText("Save changes");
    await expect(page.locator("#manual-submit-btn")).toBeEnabled();
  });
});

test.describe("the draft", () => {
  test("a tap on the backdrop forgets it, like Cancel", async ({ page, api: _api }) => {
    await openApp(page);
    await openNew(page);
    await page.locator("#manual-name").fill("Half-typed");
    await page.mouse.click(10, 10);
    await expect(sheet(page)).toBeHidden();
    await openNew(page);
    await expect(page.locator("#manual-name")).toHaveValue("");
  });
});

test.describe("Smart Tools", () => {
  test("hand a new entry's day to the scan sheet, and keep what was typed", async ({ page, api: _api }) => {
    await openApp(page);
    await openNew(page);
    await page.locator("#manual-name").fill("Half-typed");
    await page.locator("#manual-day-picker .log-day-pill").click();
    await page.locator("#manual-day-picker .log-day-chip").nth(5).click();
    await page.locator('#manual-smart-tools [data-scan-mode="describe"]').click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator(".scan-mode-tab.active")).toHaveAttribute("data-mode", "describe");
    await expect(page.locator("#scan-day-picker .log-day-pill")).toHaveClass(/is-past/);
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').first().click();
    await expect(page.locator("#scan-sheet")).toBeHidden();
    await openNew(page);
    await expect(page.locator("#manual-name")).toHaveValue("Half-typed");
  });

  test("while editing, a described addition merges into the entry and comes back to its form", async ({ page, api }) => {
    api.logs = [logRow()];
    await openApp(page);
    await openLog(page);
    await page.locator('#manual-smart-tools [data-scan-mode="describe"]').click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await expect(page.locator("#scan-day-picker")).toBeHidden();
    await page.locator("#scan-describe-text").fill("two eggs and a slice of toast");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-confirm-btn")).toHaveText("Add to entry");
    // Nothing new to favorite, and the entry keeps its own timing.
    // The attribute, not toBeHidden(): the button has its text before the
    // result arrives, while the whole stage is still hidden.
    await expect(page.locator("#scan-save-favorite-row")).toHaveAttribute("hidden", "");
    await expect(page.locator("#scan-workout-tag-row")).toHaveAttribute("hidden", "");
    await page.locator("#scan-confirm-btn").click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator("#manual-sheet-title")).toHaveText("Edit food");
    await expect(page.locator("#manual-ingredients-list .ingredient-row")).toHaveCount(3);
    await expect(page.locator("#manual-ingredients-totals .chip-calories")).toHaveText("440 Calories");
    await page.locator("#manual-submit-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => api.writes.filter((w) => w.key === "PATCH /logs/:id").length).toBe(1);
    const body = api.writes.find((w) => w.key === "PATCH /logs/:id")?.body as { ingredients: unknown[]; calories: number };
    expect(body.ingredients).toHaveLength(3);
    expect(body.calories).toBe(440);
    expect(api.logs).toHaveLength(1);
  });
});
