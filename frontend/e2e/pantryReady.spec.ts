// The Pantry's Ready now band and the recipe builder (UPGRADE_PLAN.md Phase
// 3.5b).
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const band = (page: Page) => page.locator("#ready-now");
const ready = (page: Page) => page.locator("#suggestions-food-list .ready-card");
const toast = (page: Page) => page.locator("#toast");
const recipe = (page: Page) => page.locator("#recipe-sheet");
const TODAY = new Date().toISOString().slice(0, 10);

const meal = (id: string, name: string, calories: number, protein: number, over: Partial<Schemas["SavedMealResponse"]> = {}) =>
  ({
    id,
    name,
    weight_g: 200,
    calories,
    protein,
    carbs: 30,
    fats: 10,
    fiber: 2,
    type: "meal",
    servings: 1,
    created_at: "2026-11-01T10:00:00Z",
    ...over,
  }) as Schemas["SavedMealResponse"];

const todayLog = (calories: number, protein: number): Schemas["DailyLogResponse"] =>
  ({
    id: `t-${calories}-${protein}`,
    food_name: "Earlier today",
    weight_g: 100,
    calories,
    protein,
    carbs: 0,
    fats: 0,
    fiber: 0,
    source: "manual",
    log_date: TODAY,
    logged_at: new Date().toISOString(),
  }) as Schemas["DailyLogResponse"];

/** An earlier, unrelated log so the "First Log" celebration is not the toast. */
const yesterday = (): Schemas["DailyLogResponse"] =>
  ({
    ...todayLog(50, 0),
    id: "y-1",
    log_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    logged_at: new Date(Date.now() - 86400000).toISOString(),
  }) as Schemas["DailyLogResponse"];

async function openPantry(page: Page) {
  await openApp(page);
  await page.locator("#fab-add").click();
  await page.locator("#opt-saved").click();
  await expect(page.locator("#view-saved")).toBeVisible();
}

const readyIds = (page: Page) => ready(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));

test.describe("Ready now", () => {
  test("hidden when nothing is saved: the list below already says so", async ({ page, api: _api }) => {
    await openPantry(page);
    await expect(band(page)).toBeHidden();
  });

  test("three cards at most, the most protein first while protein is the gap; what is left, said", async ({ page, api }) => {
    api.logs = [yesterday()];
    api.savedMeals = [meal("a", "Rice", 500, 10), meal("b", "Chicken", 400, 45), meal("c", "Eggs", 300, 25), meal("d", "Tuna", 250, 35), meal("z", "Feast", 3000, 90)];
    await openPantry(page);
    await expect(band(page)).toBeVisible();
    await expect(page.locator(".ready-now-title")).toHaveText("Ready now");
    await expect(page.locator("#suggestions-remaining-stat")).toHaveText("2200 kcal left today");
    await expect.poll(() => readyIds(page)).toEqual(["b", "d", "c"]);
    const top = ready(page).first();
    await expect(top.locator(".ready-card-cal")).toHaveText("400");
    await expect(top.locator(".ready-card-unit")).toHaveText("kcal");
    await expect(top.locator(".ready-card-name")).toHaveText("Chicken");
    await expect(top.locator(".ready-card-macros")).toHaveText("P45 C30 F10");
    await expect(top.locator(".ready-card-reason")).toHaveText("Covers 45g of your remaining protein");
    await expect(top.locator(".ready-card-reason")).toHaveClass(/is-protein/);
    await expect(top.locator(".ready-card-btn")).toHaveAccessibleName("Log Chicken");
    await expect(page.locator("#suggestions-food-empty")).toBeHidden();
  });

  test("a meal that blows the carb or fat budget ranks after one that fits", async ({ page, api }) => {
    api.savedMeals = [meal("fat", "Burger", 700, 60, { fats: 90 }), meal("ok", "Bowl", 500, 30)];
    await openPantry(page);
    await expect.poll(() => readyIds(page)).toEqual(["ok", "fat"]);
  });

  test("protein met: the biggest that fits, and the reason says calories", async ({ page, api }) => {
    api.logs = [todayLog(800, 148)];
    api.savedMeals = [meal("s", "Small", 200, 20), meal("l", "Large", 900, 5)];
    await openPantry(page);
    await expect(page.locator("#suggestions-remaining-stat")).toHaveText("1400 kcal left today");
    await expect.poll(() => readyIds(page)).toEqual(["l", "s"]);
    await expect(ready(page).first().locator(".ready-card-reason")).toHaveText("Fits your remaining 900 kcal");
    await expect(ready(page).first().locator(".ready-card-reason")).not.toHaveClass(/is-protein/);
  });

  test("a multi-serving recipe is shown and ranked per serving, and a tap logs one serving", async ({ page, api }) => {
    api.logs = [yesterday()];
    api.savedMeals = [meal("r", "Meal prep", 2400, 160, { servings: 4, weight_g: 1600 })];
    await openPantry(page);
    await expect(ready(page).first().locator(".ready-card-cal")).toHaveText("600");
    await expect(ready(page).first().locator(".ready-card-macros")).toHaveText("P40 C8 F3");
    await ready(page).first().locator(".ready-card-btn").click();
    await expect.poll(() => api.logs.length).toBe(2);
    expect(api.logs[1]).toMatchObject({ food_name: "Meal prep", calories: 600, saved_meal_id: "r" });
  });

  test("a tap logs the meal, with Undo, and the band re-ranks against what is left", async ({ page, api }) => {
    api.logs = [yesterday()];
    api.savedMeals = [meal("b", "Chicken", 1500, 45), meal("c", "Eggs", 300, 25)];
    // A 1500 kcal meal wakes Damage Control, which is not what this is about.
    api.failing.add("GET /coach/damage-control");
    await openPantry(page);
    await ready(page).first().locator(".ready-card-btn").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals/:id/log").map((w) => w.body)).toEqual([{ meal: "b" }]);
    await expect(toast(page)).toContainText("Logged!");
    await expect(page.locator("#suggestions-remaining-stat")).toHaveText("700 kcal left today");
    // Chicken (1500) no longer fits 120% of 700.
    await expect.poll(() => readyIds(page)).toEqual(["c"]);
    // The library's own card counts it too.
    await expect(page.locator('#saved-meals-list .pantry-card[data-id="b"] .pantry-count')).toHaveText("1×");
  });

  test("a card that still fits after its log comes back, and two quick taps log once", async ({ page, api }) => {
    api.logs = [yesterday()];
    api.savedMeals = [meal("c", "Eggs", 300, 25)];
    await openPantry(page);
    const card = ready(page).first();
    // The second lands while the first card is still leaving.
    await card.locator(".ready-card-btn").evaluate((b) => {
      (b as HTMLButtonElement).click();
      (b as HTMLButtonElement).click();
    });
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals/:id/log").length).toBe(1);
    await expect(page.locator("#suggestions-remaining-stat")).toHaveText("1900 kcal left today");
    await expect(ready(page)).toHaveCount(1);
    await expect(ready(page).first()).not.toHaveClass(/removing/);
    await page.waitForTimeout(400);
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log")).toHaveLength(1);
  });

  test("the day's budget spent: no number, and a line that says so", async ({ page, api }) => {
    api.logs = [todayLog(2300, 100)];
    api.savedMeals = [meal("a", "Rice", 500, 10)];
    await openPantry(page);
    await expect(band(page)).toBeVisible();
    await expect(page.locator("#suggestions-remaining-stat")).toHaveAttribute("hidden", "");
    await expect(ready(page)).toHaveCount(0);
    await expect(page.locator("#suggestions-food-empty-text")).toHaveText("Today's calorie budget is already spent — nice work! Nothing left to suggest.");
  });

  test("nothing saved fits what is left", async ({ page, api }) => {
    api.logs = [todayLog(2000, 100)];
    api.savedMeals = [meal("a", "Feast", 900, 40)];
    await openPantry(page);
    await expect(page.locator("#suggestions-remaining-stat")).toHaveText("200 kcal left today");
    await expect(page.locator("#suggestions-food-empty-text")).toHaveText("None of your saved meals fit what's left today. Try logging manually instead.");
  });
});

test.describe("Ready now in Romanian", () => {
  test.use({ lang: "ro" });
  test("follows the language", async ({ page, api }) => {
    api.savedMeals = [meal("b", "Pui", 400, 45)];
    await openPantry(page);
    await expect(page.locator("#suggestions-remaining-stat")).not.toHaveText("2200 kcal left today");
    await expect(page.locator("#suggestions-remaining-stat")).toContainText("2200");
    await expect(ready(page).first().locator(".ready-card-macros")).toHaveText("P45 C30 G10");
  });
});

test.describe("the recipe builder", () => {
  test("with nothing saved it says how to start, and cannot save", async ({ page, api: _api }) => {
    await openPantry(page);
    await page.locator("#new-recipe-btn").click();
    await expect(recipe(page)).toBeVisible();
    await expect(recipe(page).locator("h2")).toHaveText("Build a recipe");
    await expect(page.locator("#recipe-ingredient-empty")).toBeVisible();
    await expect(page.locator("#recipe-save-btn")).toBeDisabled();
    await expect(page.locator("#recipe-preview")).toBeHidden();
  });

  test("two or more meals and a name: the summed preview, per serving, and the saved recipe", async ({ page, api }) => {
    api.savedMeals = [meal("a", "Rice", 500.4, 10.26), meal("b", "Chicken", 400, 45.12), meal("c", "Salad", 120, 3)];
    await openPantry(page);
    await page.locator("#new-recipe-btn").click();
    const rows = recipe(page).locator(".recipe-ingredient-item");
    await expect(rows).toHaveCount(3);
    await expect(rows.first().locator(".log-item-name")).toHaveText("Rice");
    await expect(rows.first().locator(".log-item-meta")).toHaveText("200g · 500 kcal");
    const save = page.locator("#recipe-save-btn");
    await rows.nth(0).locator("input[type=checkbox]").check();
    await expect(page.locator("#recipe-preview")).toBeVisible();
    await expect(page.locator("#recipe-preview-calories")).toHaveText("500");
    await page.locator("#recipe-name").fill("Bowl");
    await expect(save).toBeDisabled(); // one meal is not a recipe
    await rows.nth(1).locator("input[type=checkbox]").check();
    await expect(save).toBeEnabled();
    await expect(page.locator("#recipe-preview-calories")).toHaveText("900");
    await expect(page.locator("#recipe-preview-protein")).toHaveText("55 g");
    await expect(page.locator("#recipe-preview-carbs")).toHaveText("60 g");
    await expect(page.locator("#recipe-preview-fats")).toHaveText("20 g");
    await expect(page.locator("#recipe-preview-per-serving-row")).toBeHidden();
    await page.locator("#recipe-servings").fill("2");
    await expect(page.locator("#recipe-preview-per-serving-row")).toBeVisible();
    await expect(page.locator("#recipe-preview-per-serving")).toHaveText("450 kcal");
    await page.locator("#recipe-name").fill("");
    await expect(save).toBeDisabled();
    await page.locator("#recipe-name").fill("  Bowl  ");
    await save.click();
    await expect(recipe(page)).toBeHidden();
    await expect(toast(page)).toContainText("Recipe saved to your favorites");
    const sent = api.writes.find((w) => w.key === "POST /meals")?.body as Record<string, unknown>;
    expect(sent).toEqual({
      name: "Bowl",
      weight_g: 400,
      calories: 900,
      protein: 55.4,
      carbs: 60,
      fats: 20,
      fiber: 4,
      sugar: 0,
      sodium: 0,
      ingredients: [
        { food_name: "Rice", weight_g: 200, calories: 500.4, protein: 10.26, carbs: 30, fats: 10, fiber: 2, sugar: 0, sodium: 0 },
        { food_name: "Chicken", weight_g: 200, calories: 400, protein: 45.12, carbs: 30, fats: 10, fiber: 2, sugar: 0, sodium: 0 },
      ],
      type: "meal",
      servings: 2,
    });
    // It joins the library.
    await expect(page.locator('#saved-meals-list .pantry-name', { hasText: "Bowl" })).toHaveCount(1);
  });

  test("a named dialog that Escape closes, each tick box named for its meal", async ({ page, api }) => {
    api.savedMeals = [meal("a", "Rice", 500, 10), meal("b", "Chicken", 400, 45)];
    await openPantry(page);
    await page.locator("#new-recipe-btn").click();
    await expect(recipe(page).getByRole("dialog")).toHaveAccessibleName("Build a recipe");
    await expect(recipe(page).getByRole("checkbox", { name: "Chicken" })).toBeVisible();
    await expect(page.locator("#recipe-name")).toHaveAttribute("placeholder", "e.g. Meal prep bowl");
    await page.keyboard.press("Escape");
    await expect(recipe(page)).toBeHidden();
  });

  test("a failed save says why and keeps the sheet; a reopen starts empty", async ({ page, api }) => {
    api.savedMeals = [meal("a", "Rice", 500, 10), meal("b", "Chicken", 400, 45)];
    api.failing.add("POST /meals");
    await openPantry(page);
    await page.locator("#new-recipe-btn").click();
    const rows = recipe(page).locator(".recipe-ingredient-item");
    await rows.nth(0).locator("input[type=checkbox]").check();
    await rows.nth(1).locator("input[type=checkbox]").check();
    await page.locator("#recipe-name").fill("Bowl");
    await page.locator("#recipe-save-btn").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(recipe(page)).toBeVisible();
    await expect(page.locator("#recipe-save-btn")).toBeEnabled();
    await recipe(page).locator("[data-close='recipe-sheet']").click();
    await expect(recipe(page)).toBeHidden();
    await page.locator("#new-recipe-btn").click();
    await expect(page.locator("#recipe-name")).toHaveValue("");
    await expect(page.locator("#recipe-servings")).toHaveValue("1");
    await expect(rows.locator("input:checked")).toHaveCount(0);
    await expect(page.locator("#recipe-preview")).toBeHidden();
  });
});

test.describe("Ready now at sign-out", () => {
  test("the next account does not see this one's suggestions", async ({ page, api }) => {
    api.savedMeals = [meal("b", "Chicken", 400, 45)];
    await openPantry(page);
    await expect(ready(page)).toHaveCount(1);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(ready(page)).toHaveCount(0);
  });
});
