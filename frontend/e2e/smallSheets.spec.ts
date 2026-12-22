// A past day's sheet and its "From Saved" list, "Save as…", a saved food's
// editor and the trust badges' explainer. Written against the old code in
// js/app.js first (Phase 3.8f parity), then kept.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { dateAgo, seed, shortDate } from "./progressWeek";

type Meal = MockApi["savedMeals"][number];
const NOW = new Date().toISOString();
const meal = (id: string, name: string, over: Partial<Meal> = {}) =>
  ({ id, name, weight_g: 400, calories: 800, protein: 60, carbs: 80, fats: 24, fiber: 8, sugar: 12, sodium: 900, type: "meal", servings: 1, ingredients: null, created_at: NOW, ...over }) as Meal;
const food = (over = {}) =>
  ({
    id: "c1", display_name: "Telemea", food_key: "telemea", calories_per_100g: 250, protein_per_100g: 17, carbs_per_100g: 1, fats_per_100g: 20,
    fiber_per_100g: 0, sugar_per_100g: 1, sodium_per_100g: 1200, use_count: 2, created_at: NOW, updated_at: NOW, ...over,
  }) as unknown as components["schemas"]["CustomFoodResponse"];
const log = (id: string, food_name: string) =>
  ({ id, food_name, calories: 300, weight_g: 100, protein: 5, carbs: 10, fats: 2, fiber: 1, source: "manual", saved_meal_id: null, log_date: NOW.slice(0, 10), logged_at: NOW, workout_tag: "regular" }) as unknown as MockApi["logs"][number];

const day = (page: Page) => page.locator("#day-detail-sheet");
const rows = (page: Page) => page.locator("#day-detail-list .log-item");
const picker = (page: Page) => page.locator("#day-detail-saved-sheet");
const choice = (page: Page) => page.locator("#save-favorite-choice-sheet");
const editor = (page: Page) => page.locator("#custom-food-sheet");
const manual = (page: Page) => page.locator("#manual-sheet");
const toast = (page: Page) => page.locator("#toast");
const bodies = (api: MockApi, key: string) => api.writes.filter((w) => w.key === key).map((w) => w.body as Record<string, unknown>);
const field = (page: Page, sheet: string, f: string) => page.locator(`${sheet} .ingredient-input[data-field="${f}"]`).first();

/** The meals sent to POST /logs. */
function sentLogs(page: Page) {
  const sent: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/logs")) sent.push(r.postDataJSON());
  });
  return sent;
}

async function openDay(page: Page, n: number) {
  await page.locator("#day-history-list .day-history-item").nth(n).click();
  await expect(day(page)).toBeVisible();
}
async function openHistory(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
  await page.locator("#bento-tile-calories").click();
}
async function signOut(page: Page) {
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").evaluate((b: HTMLElement) => b.click());
  await expect(page.locator("#auth-screen")).toBeVisible();
}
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

test.describe("a past day", () => {
  test("Escape closes one sheet at a time: the form, then the day", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    await page.locator("#day-detail-add-btn").click();
    await expect(page.locator("#manual-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#manual-sheet")).toBeHidden();
    await expect(day(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(day(page)).toBeHidden();
    await expect(page.locator("#progress-detail-sheet")).toBeVisible();
  });

  test("its entries, newest first, and their sum; an empty one says so", async ({ page, api }) => {
    seed(api);
    const there = api.logs.filter((l) => l.log_date === dateAgo(2));
    await openHistory(page);
    await openDay(page, 2);
    await expect(page.locator("#day-detail-title")).toHaveText(shortDate(dateAgo(2)));
    await expect(rows(page).locator(".log-item-name")).toHaveText(there.map((l) => l.food_name));
    const sum = (k: "calories" | "protein" | "carbs" | "fats") => Math.round(there.reduce((s, l) => s + l[k], 0));
    await expect(page.locator("#day-detail-cal")).toHaveText(sum("calories").toLocaleString("en-US"));
    await expect(page.locator("#day-detail-protein")).toHaveText(`${sum("protein")}g`);
    await expect(page.locator("#day-detail-carbs")).toHaveText(`${sum("carbs")}g`);
    await expect(page.locator("#day-detail-fats")).toHaveText(`${sum("fats")}g`);
    const first = there[0];
    if (!first) throw new Error("no logs that day");
    await expect(rows(page).first().locator(".log-item-meta")).toHaveText(`${first.weight_g}g · P${Math.round(first.protein)} C${Math.round(first.carbs)} F${Math.round(first.fats)}`);
    await expect(page.locator("#day-detail-empty")).toBeHidden();
    // Emptied, it says so.
    for (let left = there.length; left > 0; left--) {
      await rows(page).first().getByRole("button", { name: "Delete" }).click();
      await expect(rows(page)).toHaveCount(left - 1);
    }
    await expect(page.locator("#day-detail-empty")).toBeVisible();
    await expect(day(page)).toContainText("Nothing logged this day.");
    await expect(page.locator("#day-detail-cal")).toHaveText("0");
  });

  test("another day's numbers never flash by on opening", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    await expect(page.locator("#day-detail-cal")).not.toHaveText("0");
    await day(page).locator(".sheet-close, .sheet > button").last().click();
    await expect(day(page)).toBeHidden();
    const first = await page.evaluate(() => {
      const list = document.querySelectorAll<HTMLElement>("#day-history-list .day-history-item");
      list[3]?.click();
      return new Promise<string>((resolve) => requestAnimationFrame(() => resolve(document.getElementById("day-detail-cal")?.textContent ?? "")));
    });
    const own = Math.round(api.logs.filter((l) => l.log_date === dateAgo(3)).reduce((s, l) => s + l.calories, 0));
    expect(first).toBe(own.toLocaleString("en-US"));
  });

  test("a row's Edit opens it; what changes there changes here", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    const row = rows(page).filter({ hasText: "Pizza" });
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(manual(page)).toBeVisible();
    await field(page, "#manual-sheet", "calories").fill("111");
    await manual(page).locator("#manual-submit-btn").click();
    await expect(manual(page)).toBeHidden();
    await expect(row.locator(".log-item-cal")).toHaveText("111");
  });

  test("workout tags are shown, and a name is text, never markup", async ({ page, api }) => {
    seed(api);
    const there = api.logs.filter((l) => l.log_date === dateAgo(2));
    Object.assign(there[0] as object, { food_name: "<b>Bold</b> & <img src=x>", workout_tag: "post_workout" });
    await openHistory(page);
    await openDay(page, 2);
    await expect(rows(page).first().locator(".log-item-name")).toHaveText("<b>Bold</b> & <img src=x>");
    await expect(rows(page).first().locator(".workout-tag-badge-post_workout")).toBeVisible();
    await expect(rows(page).nth(1).locator(".workout-tag-badge")).toHaveCount(0);
  });

  test("is a named dialog that Escape closes", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    await expect(page.getByRole("dialog", { name: shortDate(dateAgo(2)) })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(day(page)).toBeHidden();
    await expect(page.locator("#progress-detail-sheet")).toBeVisible();
  });

  test("at sign-out it closes and nothing of it is left on the page", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    await expect(rows(page).first()).toBeVisible();
    await signOut(page);
    await expect(day(page)).toBeHidden();
    await expect(rows(page)).toHaveCount(0);
  });
});

test.describe("from saved", () => {
  const withMeals = (api: MockApi) => {
    seed(api);
    api.savedMeals = [meal("m1", "Oat bowl"), meal("m2", "Prep", { servings: 4, weight_g: 1600, calories: 2000, protein: 100, carbs: 202, fats: 60, fiber: 20, sugar: 40, sodium: 2000 })];
  };
  async function openPicker(page: Page) {
    await openHistory(page);
    await openDay(page, 2);
    await page.locator("#day-detail-saved-btn").click();
    await expect(picker(page)).toBeVisible();
  }

  test("says which day, and a tap logs the meal there", async ({ page, api }) => {
    withMeals(api);
    const sent = sentLogs(page);
    await openPicker(page);
    await expect(picker(page)).toContainText(shortDate(dateAgo(2)));
    await expect(page.locator("#day-detail-saved-list .log-item-name")).toHaveText(["Oat bowl", "Prep"]);
    await page.locator("#day-detail-saved-list .log-item", { hasText: "Oat bowl" }).click();
    await expect(picker(page)).toBeHidden();
    await expect(toast(page)).toContainText(shortDate(dateAgo(2)));
    await expect(rows(page).filter({ hasText: "Oat bowl" })).toBeVisible();
    await expect.poll(() => sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ food_name: "Oat bowl", calories: 800, sugar: 12, sodium: 900, source: "saved_meal", log_date: dateAgo(2) });
  });

  test("a recipe logs one serving, all of it", async ({ page, api }) => {
    withMeals(api);
    const sent = sentLogs(page);
    await openPicker(page);
    const prep = page.locator("#day-detail-saved-list .log-item", { hasText: "Prep" });
    await expect(prep.locator(".log-item-servings")).toContainText("500");
    await prep.click();
    await expect.poll(() => sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ food_name: "Prep", weight_g: 400, calories: 500, protein: 25, carbs: 50.5, fats: 15, fiber: 5, sugar: 10, sodium: 500, log_date: dateAgo(2) });
  });

  test("the meals logged most come first", async ({ page, api }) => {
    withMeals(api);
    const old = api.logs.find((l) => l.log_date === dateAgo(3));
    Object.assign(old as object, { source: "saved_meal", food_name: "Prep" });
    await openPicker(page);
    await expect(page.locator("#day-detail-saved-list .log-item-name")).toHaveText(["Prep", "Oat bowl"]);
  });

  test("works from a keyboard", async ({ page, api }) => {
    withMeals(api);
    const sent = sentLogs(page);
    await openPicker(page);
    await page.getByRole("button", { name: /Oat bowl/ }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => sent).toHaveLength(1);
  });

  test("nothing saved says so; Cancel goes back to the day", async ({ page, api }) => {
    seed(api);
    await openPicker(page);
    await expect(picker(page)).toContainText("No saved meals yet");
    await picker(page).getByRole("button", { name: "Cancel" }).click();
    await expect(picker(page)).toBeHidden();
    await expect(day(page)).toBeVisible();
  });

  test("today, once ended, takes nothing more", async ({ page, api }) => {
    withMeals(api);
    api.day = { ...api.day, ended: true };
    await openHistory(page);
    await openDay(page, 0);
    await page.locator("#day-detail-saved-btn").click();
    await expect(toast(page)).toContainText("Day is ended");
    await expect(picker(page)).toBeHidden();
    await page.locator("#day-detail-add-btn").click();
    await expect(manual(page)).toBeHidden();
  });
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("the day and the saved list", async ({ page, api }) => {
    seed(api);
    await openHistory(page);
    await openDay(page, 2);
    await expect(day(page)).toContainText("Proteine");
    await page.locator("#day-detail-saved-btn").click();
    await expect(picker(page)).toContainText("Nu ai mese salvate încă");
  });
});

test.describe("save as…", () => {
  async function openChoice(page: Page, id: string) {
    await page.locator(`#log-list .journal-card[data-id="${id}"]`).getByRole("button", { name: "Save", includeHidden: true }).dispatchEvent("click");
    await expect(choice(page)).toBeVisible();
  }

  test("a product is saved as one, with the entry's numbers", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await openApp(page);
    await openChoice(page, "a");
    await page.locator("#save-favorite-as-product-btn").click();
    await expect(choice(page)).toBeHidden();
    await expect(toast(page)).toContainText("Saved as favorite");
    expect(bodies(api, "POST /meals")).toMatchObject([{ name: "Apple", type: "product", calories: 300, weight_g: 100, fiber: 1 }]);
  });

  test("saved, even if the list cannot be read again", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await openApp(page);
    api.failWith.set("GET /meals", { status: 500, detail: "no" });
    await openChoice(page, "a");
    await page.locator("#save-favorite-as-meal-btn").click();
    await expect(toast(page)).toContainText("Saved as favorite");
  });

  test("a second entry chosen while the first is on its way is saved too", async ({ page, api }) => {
    api.logs = [log("a", "Apple"), log("b", "Bread")];
    await openApp(page);
    const release = hold(api, "POST /meals");
    await openChoice(page, "a");
    await page.locator("#save-favorite-as-meal-btn").click();
    await openChoice(page, "b");
    release();
    await expect(toast(page)).toContainText("Saved as favorite");
    await page.waitForTimeout(300);
    await page.locator("#save-favorite-as-meal-btn").click();
    await expect.poll(() => bodies(api, "POST /meals").map((b) => b.name)).toEqual(["Apple", "Bread"]);
  });

  test("a refusal says why; Escape closes the choice", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await openApp(page);
    api.failWith.set("POST /meals", { status: 422, detail: "Too many saved" });
    await openChoice(page, "a");
    await page.locator("#save-favorite-as-meal-btn").click();
    await expect(toast(page)).toContainText("Too many saved");
    await openChoice(page, "a");
    await page.keyboard.press("Escape");
    await expect(choice(page)).toBeHidden();
  });
});

test.describe("a new saved meal", () => {
  test("refused, then tried again, is still a saved meal and not today's food", async ({ page, api }) => {
    api.logs = [log("a", "Apple")];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await page.locator("#new-saved-meal-btn").click();
    await expect(manual(page)).toBeVisible();
    await page.waitForTimeout(500);
    await manual(page).locator("#manual-name").fill("Kefir");
    await field(page, "#manual-sheet", "weight_g").fill("200");
    await field(page, "#manual-sheet", "calories").fill("120");
    api.failWith.set("POST /meals", { status: 500, detail: "Try again" });
    await manual(page).locator("#manual-submit-btn").click();
    await expect(toast(page)).toContainText("Try again");
    await expect(manual(page)).toBeVisible();
    api.failWith.clear();
    await manual(page).locator("#manual-submit-btn").click();
    await expect(manual(page)).toBeHidden();
    await page.waitForTimeout(300);
    expect(api.calls.filter((c) => c === "POST /logs")).toEqual([]);
    expect(bodies(api, "POST /meals")).toMatchObject([{ name: "Kefir" }]);
  });

  test("still on its way, it does not close the form opened after it", async ({ page, api }) => {
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await page.locator("#new-saved-meal-btn").click();
    await manual(page).locator("#manual-name").fill("Kefir");
    await field(page, "#manual-sheet", "weight_g").fill("200");
    const release = hold(api, "POST /meals");
    await manual(page).locator("#manual-submit-btn").click();
    await manual(page).getByRole("button", { name: "Cancel" }).click();
    await page.locator("#new-saved-meal-btn").click();
    await expect(manual(page)).toBeVisible();
    await manual(page).locator("#manual-name").fill("Yogurt");
    release();
    await expect(toast(page)).toContainText("Saved as favorite");
    await page.waitForTimeout(300);
    await expect(manual(page)).toBeVisible();
    await expect(manual(page).locator("#manual-name")).toHaveValue("Yogurt");
  });

  test("editing one keeps its sugar and sodium", async ({ page, api }) => {
    api.savedMeals = [meal("m1", "Oat bowl")];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    const sent = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/meals/m1"));
    api.failWith.set("PUT /meals/m1", { status: 500 });
    await page.locator('.pantry-card[data-id="m1"] .pantry-more').click();
    await page.locator("#pantry-item-edit").click();
    await manual(page).locator("#manual-name").fill("Oats");
    await manual(page).locator("#manual-submit-btn").click();
    expect((await sent).postDataJSON()).toMatchObject({ name: "Oats", sugar: 12, sodium: 900 });
  });
});

test.describe("a saved food", () => {
  async function openFood(page: Page, id = "c1") {
    await page.locator(`.pantry-card[data-id="${id}"] .pantry-card-hit`).click();
    await expect(editor(page)).toBeVisible();
  }
  async function openPantry(page: Page, api: MockApi) {
    api.customFoods = [food(), food({ id: "c2", display_name: "Kefir", food_key: "kefir" })];
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect(page.locator('.pantry-card[data-id="c1"]')).toBeVisible();
  }
  const save = (page: Page) => editor(page).locator("#custom-food-save");

  test("opens on its values per 100 g; typed per 30 g, they are kept per 100 g", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    await expect(editor(page).locator("#custom-food-name")).toHaveValue("Telemea");
    await expect(field(page, "#custom-food-sheet", "weight_g")).toHaveValue("100");
    await expect(field(page, "#custom-food-sheet", "calories")).toHaveValue("250");
    await expect(editor(page).locator("#custom-food-basis")).toHaveText(/per 100 ?g/i);
    await field(page, "#custom-food-sheet", "weight_g").fill("30");
    await expect(editor(page).locator("#custom-food-basis")).toContainText("30");
    await expect(editor(page).locator("#custom-food-basis")).toHaveClass(/is-rescaled/);
    await field(page, "#custom-food-sheet", "protein").fill("6");
    await field(page, "#custom-food-sheet", "calories").fill("90");
    await editor(page).locator("#custom-food-name").fill("  Telemea de oaie ");
    await save(page).click();
    await expect(editor(page)).toBeHidden();
    expect(bodies(api, "PATCH /foods/custom/:id")).toMatchObject([{ display_name: "Telemea de oaie", calories_per_100g: 300, protein_per_100g: 20, sodium_per_100g: 1200 }]);
    await expect(page.locator('.pantry-card[data-id="c1"]')).toContainText("Telemea de oaie");
  });

  test("no weight is refused here; what the server refuses is said and the form stays", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    await field(page, "#custom-food-sheet", "weight_g").fill("0");
    await save(page).click();
    await expect(toast(page)).toHaveClass(/error/);
    expect(bodies(api, "PATCH /foods/custom/:id")).toEqual([]);
    await field(page, "#custom-food-sheet", "weight_g").fill("100");
    api.failWith.set("PATCH /foods/custom/c1", { status: 422, detail: "You already have that name" });
    await save(page).click();
    await expect(toast(page)).toContainText("You already have that name");
    await expect(editor(page)).toBeVisible();
    await expect(save(page)).toBeEnabled();
  });

  test("in Romanian, a refusal is not said in the server's English", async ({ page, api }) => {
    await page.addInitScript(() => localStorage.setItem("ironlog_lang", "ro"));
    await openPantry(page, api);
    await openFood(page);
    api.failWith.set("PATCH /foods/custom/c1", { status: 422, code: "food_value_invalid", detail: "protein_g must be…", values: { max: 100 } });
    await save(page).click();
    await expect(toast(page)).toContainText("la 100 g poate fi cel mult 100");
  });

  test("a blank name is not sent", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    await editor(page).locator("#custom-food-name").fill("");
    await save(page).click();
    await expect(editor(page)).toBeVisible();
    expect(bodies(api, "PATCH /foods/custom/:id")).toEqual([]);
  });

  test("a save on its way does not close another food opened meanwhile", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    const release = hold(api, "PATCH /foods/custom/c1");
    await save(page).click();
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await openFood(page, "c2");
    await expect(save(page)).toBeEnabled();
    release();
    await expect.poll(() => bodies(api, "PATCH /foods/custom/:id").length).toBe(1);
    await page.waitForTimeout(400);
    await expect(editor(page)).toBeVisible();
    await expect(editor(page).locator("#custom-food-name")).toHaveValue("Kefir");
  });

  test("Forget takes it away, with an Undo", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    await editor(page).locator("#custom-food-delete").click();
    await expect(editor(page)).toBeHidden();
    await expect(page.locator('.pantry-card[data-id="c1"]')).toHaveCount(0);
    await page.locator("#toast-action").click();
    await expect(page.locator('.pantry-card[data-id="c1"]')).toHaveCount(1);
  });

  test("is a named dialog that Escape closes, and is empty after sign-out", async ({ page, api }) => {
    await openPantry(page, api);
    await openFood(page);
    await expect(page.getByRole("dialog", { name: "Edit saved food" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeHidden();
    await openFood(page);
    await signOut(page);
    await expect(editor(page)).toBeHidden();
    expect(await page.evaluate(() => (document.querySelector("#custom-food-name") as HTMLInputElement | null)?.value ?? "")).toBe("");
  });
});
