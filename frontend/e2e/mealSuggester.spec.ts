// The Smart Meal Suggester sheet (UPGRADE_PLAN.md Phase 3.6b).
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const sheet = (page: Page) => page.locator("#meal-suggester-sheet");
const cards = (page: Page) => page.locator("#meal-suggestions-list .meal-suggestion-card");
const getBtn = (page: Page) => page.locator("#meal-suggester-get-btn");
const toast = (page: Page) => page.locator("#toast");
const TODAY = new Date().toISOString().slice(0, 10);

const ing = (food_name: string, weight_g: number, calories: number, protein: number, carbs: number, fats: number): Schemas["IngredientItem"] =>
  ({ food_name, weight_g, calories, protein, carbs, fats, fiber: 2, sugar: 4, sodium: 300 }) as Schemas["IngredientItem"];

const suggestions = (): Schemas["MealSuggestionsResponse"] => ({
  suggestions: [
    {
      name: "Chicken & rice",
      note: "High protein, fits your carbs.",
      weight_g: 350,
      calories: 520,
      protein: 45,
      carbs: 60,
      fats: 9,
      fiber: 4,
      sugar: 8,
      sodium: 600,
      ingredients: [ing("Chicken breast", 150.4, 240, 40, 0, 5), ing("Rice", 200, 280, 5, 60, 4)],
    },
    { name: "Greek yogurt bowl", note: "", weight_g: 250, calories: 300, protein: 20, carbs: 30, fats: 8, fiber: 3, sugar: 18, sodium: 120, ingredients: null },
  ],
});

async function openSuggester(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-suggest").click();
  await expect(sheet(page)).toBeVisible();
}

test.describe("the meal suggester", () => {
  test("opens on what is left today, with no filter on and the hint", async ({ page, api }) => {
    api.logs = [
      {
        id: "t1",
        food_name: "Breakfast",
        weight_g: 100,
        calories: 700,
        protein: 30,
        carbs: 80,
        fats: 95,
        fiber: 0,
        source: "manual",
        log_date: TODAY,
        logged_at: new Date().toISOString(),
      } as Schemas["DailyLogResponse"],
    ];
    await openApp(page);
    await openSuggester(page);
    await expect(sheet(page).locator("h2")).toHaveText("Suggest a meal");
    await expect(page.locator("#msr-calories")).toHaveText("1500");
    await expect(page.locator("#msr-protein")).toHaveText("120");
    await expect(page.locator("#msr-carbs")).toHaveText("160");
    // Over on fats: what is left reads 0, never negative.
    await expect(page.locator("#msr-fats")).toHaveText("0");
    await expect(page.locator("#meal-suggester-filters .filter-pill")).toHaveCount(4);
    await expect(page.locator("#meal-suggester-filters .filter-pill.active")).toHaveCount(0);
    await expect(page.locator("#meal-suggester-empty")).toHaveText("Pick a filter (or not) and tap Get ideas.");
    await expect(getBtn(page)).toHaveText("Get ideas");
  });

  test("the filters go with the request; the cards show the scaled totals and their ingredients", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    await openApp(page);
    await openSuggester(page);
    await page.locator('#meal-suggester-filters [data-filter="high_protein"]').click();
    await page.locator('#meal-suggester-filters [data-filter="fast_prep"]').click();
    await page.locator('#meal-suggester-filters [data-filter="fast_prep"]').click();
    await page.locator('#meal-suggester-filters [data-filter="budget"]').click();
    await getBtn(page).click();
    await expect(cards(page)).toHaveCount(2);
    expect(api.writes.find((w) => w.key === "POST /coach/suggest-meals")?.body).toEqual({ filters: ["high_protein", "budget"], language: "en" });
    const first = cards(page).first();
    await expect(first.locator(".meal-suggestion-name")).toHaveText("Chicken & rice");
    await expect(first.locator(".meal-suggestion-note")).toHaveText("High protein, fits your carbs.");
    await expect(first.locator('.meal-suggestion-macros [data-field="calories"]')).toHaveText("520");
    await expect(first.locator('.meal-suggestion-macros [data-field="protein"]')).toHaveText("45g");
    await expect(first.locator('.meal-suggestion-macros [data-field="fats"]')).toHaveText("9g");
    await expect(first.locator('[data-field="fiber"]').last()).toHaveText("4g");
    await expect(first.locator('[data-field="sodium"]').last()).toHaveText("600mg");
    await expect(first.locator(".meal-suggestion-ingredients summary")).toHaveText("Ingredients (2)");
    const rows = first.locator(".meal-suggestion-ingredient-row");
    await first.locator(".meal-suggestion-ingredients summary").click();
    await expect(rows.first().locator(".meal-suggestion-ingredient-name")).toHaveText("Chicken breast");
    await expect(rows.first().locator("input")).toHaveValue("150");
    await expect(rows.first().locator("input")).toHaveAccessibleName("Portion weight in grams for Chicken breast");
    await expect(rows.first().locator('[data-field="calories"]')).toHaveText("240 Cal");
    // A suggestion without ingredients becomes its own single ingredient.
    await expect(cards(page).nth(1).locator(".meal-suggestion-ingredients summary")).toHaveText("Ingredients (1)");
    await expect(cards(page).nth(1).locator(".meal-suggestion-ingredient-name")).toHaveText("Greek yogurt bowl");
    await expect(page.locator("#meal-suggester-empty")).toBeHidden();
  });

  test("a changed weight rescales its row and the card; logging sends what is on screen and leaves the sheet open", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    // An earlier log, so "First Log" does not take over the toast.
    api.logs = [
      {
        id: "y1",
        food_name: "Apple",
        weight_g: 100,
        calories: 50,
        protein: 0,
        carbs: 12,
        fats: 0,
        fiber: 2,
        source: "manual",
        log_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
        logged_at: new Date(Date.now() - 86400000).toISOString(),
      } as Schemas["DailyLogResponse"],
    ];
    await openApp(page);
    await openSuggester(page);
    await getBtn(page).click();
    const first = cards(page).first();
    await first.locator(".meal-suggestion-ingredients summary").click();
    const rice = first.locator(".meal-suggestion-ingredient-row").nth(1).locator("input");
    await rice.fill("100");
    await expect(first.locator(".meal-suggestion-ingredient-row").nth(1).locator('[data-field="calories"]')).toHaveText("140 Cal");
    await expect(first.locator('.meal-suggestion-macros [data-field="calories"]')).toHaveText("380");
    await first.locator(".meal-suggestion-log-btn").click();
    await expect(first.locator(".meal-suggestion-log-btn")).toHaveText("Logged");
    await expect(first.locator(".meal-suggestion-log-btn")).toBeDisabled();
    await expect(sheet(page)).toBeVisible();
    await expect(cards(page).nth(1).locator(".meal-suggestion-log-btn")).toBeEnabled();
    await expect.poll(() => api.logs.length).toBe(2);
    // The untouched chicken counts at its exact suggested weight.
    expect(api.logs[1]).toMatchObject({ food_name: "Chicken & rice", calories: 380, weight_g: 250.4, source: "ai" });
    await expect(toast(page)).toContainText("Logged");
  });

  test("a zeroed ingredient is left out; all zero asks for a weight", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    await openApp(page);
    await openSuggester(page);
    await getBtn(page).click();
    const first = cards(page).first();
    await first.locator(".meal-suggestion-ingredients summary").click();
    const inputs = first.locator(".meal-suggestion-ingredient-row input");
    await inputs.nth(0).fill("0");
    await inputs.nth(1).fill("");
    await expect(first.locator('.meal-suggestion-macros [data-field="calories"]')).toHaveText("0");
    await first.locator(".meal-suggestion-log-btn").click();
    await expect(toast(page)).toContainText("Enter a portion weight before logging");
    await expect(first.locator(".meal-suggestion-log-btn")).toBeEnabled();
    await inputs.nth(1).fill("200");
    await first.locator(".meal-suggestion-log-btn").click();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(api.logs[0]).toMatchObject({ calories: 280, weight_g: 200 });
  });

  test("while it works: the button is busy and the cards are skeletons; afterwards a short cooldown", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    let release: () => void = () => {};
    await page.route("**/coach/suggest-meals", async (route) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fallback();
    });
    await openApp(page);
    await openSuggester(page);
    await getBtn(page).click();
    await expect(getBtn(page)).toBeDisabled();
    await expect(page.locator("#meal-suggester-get-btn-label")).toHaveText("Finding ideas…");
    await expect(page.locator("#meal-suggester-get-btn-spinner")).toBeVisible();
    await expect(page.locator("#meal-suggester-loading")).toBeVisible();
    await expect(page.locator("#meal-suggester-loading-text")).toHaveText("Consulting the AI chef…");
    release();
    await expect(cards(page)).toHaveCount(2);
    await expect(page.locator("#meal-suggester-loading")).toBeHidden();
    await expect(page.locator("#meal-suggester-get-btn-label")).toHaveText("Get ideas");
    await expect(getBtn(page)).toBeDisabled();
    await expect(getBtn(page)).toBeEnabled({ timeout: 4000 });
  });

  test("nothing found, and a failure, say so; a failure can be retried at once", async ({ page, api }) => {
    await openApp(page);
    await openSuggester(page);
    await getBtn(page).click();
    await expect(page.locator("#meal-suggester-empty")).toHaveText("Couldn't come up with anything that fits — try adjusting your filters.");
    await expect(getBtn(page)).toBeEnabled({ timeout: 4000 });
    api.failing.add("POST /coach/suggest-meals");
    await getBtn(page).click();
    await expect(page.locator("#meal-suggester-error")).toHaveText("Something broke on our side");
    await expect(getBtn(page)).toBeEnabled();
  });

  test("in Romanian, the request asks for it", async ({ page, api }) => {
    await page.addInitScript(() => localStorage.setItem("ironlog_lang", "ro"));
    api.mealSuggestions = suggestions();
    await openApp(page);
    await openSuggester(page);
    await expect(getBtn(page)).toHaveText("Arată-mi idei");
    await getBtn(page).click();
    await expect(cards(page)).toHaveCount(2);
    expect((api.writes.find((w) => w.key === "POST /coach/suggest-meals")?.body as { language: string }).language).toBe("ro");
    await expect(cards(page).first().locator(".meal-suggestion-log-btn")).toHaveText("Înregistrează masa");
  });

  test("a named dialog that Escape closes; the filters say which are on; results stay for a reopen", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    await openApp(page);
    await openSuggester(page);
    await expect(sheet(page).getByRole("dialog")).toHaveAccessibleName("Suggest a meal");
    const pill = page.locator('#meal-suggester-filters [data-filter="low_fat"]');
    await expect(pill).toHaveAttribute("aria-pressed", "false");
    await pill.click();
    await expect(pill).toHaveAttribute("aria-pressed", "true");
    await getBtn(page).click();
    await expect(cards(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await openSuggester(page);
    await expect(cards(page)).toHaveCount(2);
    await expect(pill).toHaveAttribute("aria-pressed", "true");
  });

  test("sign-out leaves no suggestions behind", async ({ page, api }) => {
    api.mealSuggestions = suggestions();
    await openApp(page);
    await openSuggester(page);
    await getBtn(page).click();
    await expect(cards(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await page.locator("#meal-suggester-sheet [data-close]").last().click({ timeout: 2000 }).catch(() => {});
    await expect(sheet(page)).toBeHidden();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });
});
