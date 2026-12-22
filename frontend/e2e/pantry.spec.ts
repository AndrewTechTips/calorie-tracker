// The Pantry (UPGRADE_PLAN.md Phase 3.5): the saved-meals library, its
// filter chips, tap-to-log with undo, the per-item sheet and the info sheet.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const list = (page: Page) => page.locator("#saved-meals-list");
const cards = (page: Page) => list(page).locator(".pantry-card:not(.is-band):not(.is-rotation)");
const card = (page: Page, id: string) => list(page).locator(`.pantry-card[data-id="${id}"]`);
const chip = (page: Page, filter: string) => page.locator(`#saved-filter-chips [data-filter="${filter}"]`);
const toast = (page: Page) => page.locator("#toast");
const itemSheet = (page: Page) => page.locator("#pantry-item-sheet");

const meal = (id: string, name: string, calories: number, over: Partial<Schemas["SavedMealResponse"]> = {}): Schemas["SavedMealResponse"] =>
  ({
  id,
  name,
  weight_g: 250,
  calories,
  protein: 30,
  carbs: 40,
  fats: 10,
  fiber: 4,
  type: "meal",
  servings: 1,
  created_at: "2026-11-01T10:00:00Z",
  ...over,
  }) as Schemas["SavedMealResponse"];
const custom = (id: string, name: string): Schemas["CustomFoodResponse"] => ({
  id,
  display_name: name,
  calories_per_100g: 264,
  protein_per_100g: 17,
  carbs_per_100g: 1,
  fats_per_100g: 21,
  fiber_per_100g: 0,
  sugar_per_100g: 0,
  sodium_per_100g: 1100,
  updated_at: "2026-11-01T10:00:00Z",
});

function library(api: {
  savedMeals: Schemas["SavedMealResponse"][];
  customFoods: Schemas["CustomFoodResponse"][];
  logs: Schemas["DailyLogResponse"][];
}) {
  // One earlier, unrelated log, so "First Log" is already earned and its
  // celebration toast does not land on top of the log's own Undo toast.
  api.logs = [
    {
      id: "old-1",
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
  api.savedMeals = [
    meal("m1", "Oat bowl", 410),
    meal("m2", "Chicken rice", 620),
    meal("m3", "Greek yogurt", 150, { type: "product", weight_g: 170 }),
    meal("m4", "Meal prep", 1800, { servings: 4, weight_g: 1600 }),
  ];
  api.customFoods = [custom("c1", "Telemea")];
}

async function enterPantry(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-saved").click();
  await expect(page.locator("#view-saved")).toBeVisible();
}

async function openPantry(page: Page) {
  await openApp(page);
  await page.locator("#fab-add").click();
  await page.locator("#opt-saved").click();
  await expect(page.locator("#view-saved")).toBeVisible();
}

/** Writes use tallies and photos into the app's own IndexedDB, then reloads
 *  so the app reads them at boot, as it would on a real device. */
async function seedDevice(
  page: Page,
  stats: { mealId: string; count: number; parts?: number[]; months?: Record<string, number> }[],
  photos: string[] = [],
) {
  await page.evaluate(
    async ({ stats, photos }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("ironlog-db");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const put = (store: string, row: unknown) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(store, "readwrite");
          tx.objectStore(store).put(row);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      for (const s of stats) {
        await put("savedMealStats", { mealId: s.mealId, count: s.count, lastLoggedAt: Date.now(), parts: s.parts ?? [0, s.count, 0], months: s.months ?? {} });
      }
      // A 1x1 PNG.
      const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
      for (const mealId of photos) await put("savedMealPhotos", { mealId, thumbnail: new Blob([png], { type: "image/png" }), savedAt: Date.now() });
      db.close();
    },
    { stats, photos },
  );
  await page.reload();
  await expect(page.locator("#view-dashboard")).toBeVisible();
}

function previousMonthKey() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

test.describe("the Pantry", () => {
  test("empty: the heading, its buttons, the chips off, and the empty line", async ({ page, api: _api }) => {
    await openPantry(page);
    await expect(page.locator("#view-saved h2")).toHaveText("Your Pantry");
    await expect(page.locator("#pantry-back-btn")).toHaveAccessibleName("Back to dashboard");
    await expect(page.locator("#pantry-info-btn")).toHaveAccessibleName("About your Pantry");
    await expect(page.locator("#new-recipe-btn")).toHaveText("+ Recipe");
    await expect(page.locator("#new-saved-meal-btn")).toHaveText("+ New");
    await expect(page.locator("#saved-filter-chips button")).toHaveText(["Meals", "Products", "My Foods"]);
    for (const f of ["meal", "product", "custom"]) await expect(chip(page, f)).toHaveAttribute("aria-pressed", "false");
    await expect(cards(page)).toHaveCount(0);
    await expect(page.locator("#saved-empty")).toBeVisible();
    await expect(page.locator("#saved-empty-text")).toHaveText("No saved meals yet. Save any logged item as a favorite for instant re-logging.");
  });

  test("every card: name, weight and macros, calories; a recipe shows its servings; My Foods after the meals", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await expect(page.locator("#saved-empty")).toBeHidden();
    expect(await cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))).toEqual(["m1", "m2", "m3", "m4", "c1"]);
    const oat = card(page, "m1");
    await expect(oat.locator(".pantry-name")).toHaveText("Oat bowl");
    await expect(oat.locator(".pantry-meta")).toHaveText("250g · P30 C40 F10");
    await expect(oat.locator(".pantry-cal")).toHaveText("410kcal");
    await expect(oat.locator(".pantry-count")).toHaveCount(0);
    await expect(oat.locator(".pantry-card-hit")).toHaveAccessibleName("Log Oat bowl");
    await expect(oat.locator(".pantry-card-hit")).toHaveAttribute("data-wear", "0");
    // The mark: a faint track per macro, and an arc sweeping its calorie
    // share (P30 C40 F10 → 120, 160, 90 kcal of 370).
    await expect(oat.locator(".pantry-mark svg")).toHaveCount(1);
    const arcs = await oat.locator(".pantry-mark circle[stroke-linecap='round']").evaluateAll((els) =>
      els.map((e) => [e.getAttribute("stroke"), e.getAttribute("stroke-dasharray")]),
    );
    const dash = (share: number, r: number) => {
      const c = 2 * Math.PI * r;
      const len = share * c * 0.84;
      return `${len.toFixed(2)} ${(c - len).toFixed(2)}`;
    };
    expect(arcs).toEqual([
      ["var(--c-protein)", dash(120 / 370, 17)],
      ["var(--c-carbs)", dash(160 / 370, 12.2)],
      ["var(--c-fats)", dash(90 / 370, 7.4)],
    ]);
    await expect(oat.locator(".pantry-mark circle")).toHaveCount(6);
    await expect(oat.locator(".pantry-more")).toHaveAccessibleName("More options for Oat bowl");
    const prep = card(page, "m4");
    await expect(prep.locator(".pantry-tag")).toHaveText("4 servings · 450 kcal/serving");
    await expect(prep.locator(".pantry-card-hit")).toHaveAccessibleName("Log one serving of Meal prep");
    const tele = card(page, "c1");
    await expect(tele).toHaveClass(/is-custom/);
    await expect(tele.locator(".pantry-meta")).toHaveText("per 100g · P17 C1 F21");
    await expect(tele.locator(".pantry-cal")).toHaveText("264kcal");
    await expect(tele.locator(".pantry-tag-custom")).toHaveText("Your label");
    await expect(tele.locator(".pantry-card-hit")).toHaveAccessibleName("Edit Telemea");
  });

  test("the chips filter additively, and each empty case says the right thing", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await chip(page, "product").click();
    await expect(chip(page, "product")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "product")).toHaveClass(/is-on/);
    expect(await cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))).toEqual(["m3"]);
    await chip(page, "custom").click();
    expect(await cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))).toEqual(["m3", "c1"]);
    await chip(page, "product").click();
    await chip(page, "custom").click();
    await expect(cards(page)).toHaveCount(5);
    // Nothing of a kind.
    api.savedMeals = api.savedMeals.filter((m) => m.type !== "product");
    api.customFoods = [];
    // A reload stays on the Pantry (its address is #/pantry).
    await page.reload();
    await expect(page.locator("#view-saved")).toBeVisible();
    await chip(page, "product").click();
    await expect(page.locator("#saved-empty-text")).toHaveText("Nothing saved of that kind yet. Tap the chip again to see everything.");
    await chip(page, "product").click();
    await chip(page, "custom").click();
    await expect(page.locator("#saved-empty-text")).toHaveText(
      "Nothing saved yet. Correct a logged food's macros and we'll remember your values for it from then on.",
    );
  });

  test("tapping a card logs it, lifts +kcal off it, counts it; Undo takes it back", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    const oat = card(page, "m1");
    await oat.locator(".pantry-card-hit").click();
    await expect(oat.locator(".pantry-pop")).toHaveText("+410 kcal");
    await expect(toast(page)).toContainText("Logged!");
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals/:id/log").length).toBe(1);
    await expect(oat.locator(".pantry-count")).toHaveText("1×");
    await expect(oat.locator(".pantry-card-hit")).toHaveAccessibleName("Log Oat bowl. You've logged this once");
    await expect(oat.locator(".pantry-card-hit")).toHaveAttribute("data-wear", "1");
    await page.locator("#toast-action").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /logs/:id").length).toBe(1);
    await expect(oat.locator(".pantry-count")).toHaveCount(0);
    await expect(oat.locator(".pantry-card-hit")).toHaveAccessibleName("Log Oat bowl");
  });

  test("a multi-serving recipe logs one serving", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "m4").locator(".pantry-card-hit").click();
    await expect(card(page, "m4").locator(".pantry-pop")).toHaveText("+450 kcal");
    await expect.poll(() => api.logs.length).toBe(2);
    expect(api.logs[1]).toMatchObject({ food_name: "Meal prep", calories: 450, weight_g: 400, source: "saved_meal", saved_meal_id: "m4" });
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log")).toHaveLength(0);
  });

  test("the order holds while you are on the screen, and is re-ranked when you come back", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    const ids = () => cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
    expect(await ids()).toEqual(["m1", "m2", "m3", "m4", "c1"]);
    await card(page, "m3").locator(".pantry-card-hit").click();
    await expect(card(page, "m3").locator(".pantry-count")).toHaveText("1×");
    expect(await ids()).toEqual(["m1", "m2", "m3", "m4", "c1"]);
    await page.locator("#pantry-back-btn").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator("#fab-add").click();
    await page.locator("#opt-saved").click();
    await expect.poll(ids).toEqual(["m3", "m1", "m2", "m4", "c1"]);
  });

  test("worn cards, photo tiles, time-of-day bands and last month's rotation", async ({ page, api }) => {
    library(api);
    api.savedMeals.push(meal("m5", "Toast", 300));
    await openApp(page);
    const prev = previousMonthKey();
    await seedDevice(
      page,
      [
        { mealId: "m1", count: 12, parts: [12, 0, 0], months: { [prev]: 6 } },
        { mealId: "m2", count: 26, parts: [0, 26, 0], months: { [prev]: 4 } },
        { mealId: "m3", count: 3, parts: [3, 0, 0] },
        { mealId: "m5", count: 2, parts: [0, 0, 2] },
      ],
      ["m2"],
    );
    await enterPantry(page);
    // Most-logged first, inside each band; Anytime last.
    expect(
      await list(page)
        .locator(":scope > .pantry-card")
        .evaluateAll((els) => els.map((e) =>
            e.classList.contains("is-band")
              ? `[${e.querySelector(".pantry-band-label")?.textContent} ${e.querySelector(".pantry-band-count")?.textContent}]`
              : (e as HTMLElement).dataset.id,
          )),
    ).toEqual(["[Mornings 2]", "m1", "m3", "[Middays 1]", "m2", "[Evenings 1]", "m5", "[Anytime 1]", "m4", "c1", `rotation:${prev}`]);
    await expect(list(page).locator(".pantry-band").first()).toHaveAttribute("aria-label", "Mornings, 2 items");
    await expect(card(page, "m1").locator(".pantry-card-hit")).toHaveAttribute("data-wear", "2");
    await expect(card(page, "m1").locator(".pantry-count")).toHaveText("12×");
    await expect(card(page, "m2").locator(".pantry-card-hit")).toHaveAttribute("data-wear", "3");
    await expect(card(page, "m2").locator(".pantry-card-hit")).toHaveAccessibleName("Log Chicken rice. You've logged this 26 times");
    await expect(card(page, "m2").locator(".pantry-mark.is-photo img")).toHaveCount(1);
    await expect(card(page, "m1").locator(".pantry-mark.is-photo")).toHaveCount(0);
    const rotation = list(page).locator(".pantry-card.is-rotation");
    const month = new Date(Number(prev.slice(0, 4)), Number(prev.slice(5)) - 1, 1).toLocaleDateString("en-US", { month: "long" });
    await expect(rotation.locator(".pantry-rotation-lead")).toHaveText(`In ${month} you leaned on 2 of your saved meals.`);
    await expect(rotation.locator(".pantry-rotation-sub")).toHaveText("Oat bowl did the heavy lifting, 6 times.");
    // A filter hides the rotation, which describes the whole pantry.
    await chip(page, "meal").click();
    await expect(rotation).toHaveCount(0);
  });

  test("an Undo the server refuses puts the logged meal back", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "m1").locator(".pantry-card-hit").click();
    await expect.poll(() => api.logs.length).toBe(2);
    api.failWith.set(`DELETE /logs/${api.logs[1]?.id}`, { status: 500, detail: "no" });
    await page.locator("#toast-action").click();
    await expect(toast(page)).toHaveClass(/error/);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(page.locator("#log-list")).toContainText("Oat bowl");
  });

  test("the achievement a first log earns waits for that log's Undo", async ({ page, api }) => {
    library(api);
    api.logs = [];
    await openPantry(page);
    // The shelf must have been seen once with nothing earned (the Progress
    // tab's boot warm-up), or a first log is not news.
    await expect.poll(() => api.calls.includes("GET /trends")).toBe(true);
    await page.waitForTimeout(500);
    await card(page, "m1").locator(".pantry-card-hit").click();
    await expect(toast(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await expect.poll(() => api.logs.length).toBe(1);
    await page.waitForTimeout(1200);
    await expect(toast(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(toast(page)).toContainText("First Log", { timeout: 9000 });
    await expect(toast(page).getByRole("button", { name: "Undo" })).toBeHidden();
  });

  test("the … sheet edits or deletes a meal; Undo brings it back", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "m2").locator(".pantry-more").click();
    await expect(itemSheet(page)).toBeVisible();
    await expect(page.locator("#pantry-item-sheet-title")).toHaveText("Chicken rice");
    await expect(page.locator("#pantry-item-sheet-sub")).toHaveText("Tap the card itself to log this.");
    await expect(page.locator("#pantry-item-edit")).toContainText("Change its name, weight or macros");
    await expect(page.locator("#pantry-item-delete")).toContainText("Remove it from your saved items");
    await page.locator("#pantry-item-edit").click();
    await expect(itemSheet(page)).toBeHidden();
    await expect(page.locator("#manual-sheet")).toBeVisible();
    await expect(page.locator("#manual-sheet-title")).toHaveText("Edit saved meal");
    await expect(page.locator("#manual-name")).toHaveValue("Chicken rice");
    await page.keyboard.press("Escape");
    await page.locator("#manual-sheet [data-close='manual-sheet']").first().click({ trial: false }).catch(() => {});
    await expect(page.locator("#manual-sheet")).toBeHidden();

    await card(page, "m2").locator(".pantry-more").click();
    await page.locator("#pantry-item-delete").click();
    await expect(card(page, "m2")).toHaveCount(0);
    await expect(toast(page)).toContainText("Removed");
    await page.locator("#toast-action").click();
    await expect(card(page, "m2")).toHaveCount(1);
    await page.waitForTimeout(6500);
    expect(api.writes.filter((w) => w.key === "DELETE /meals/:id")).toHaveLength(0);
  });

  test("both sheets are named dialogs that Escape closes", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "m1").locator(".pantry-more").click();
    await expect(itemSheet(page).getByRole("dialog")).toHaveAccessibleName("Oat bowl");
    await page.keyboard.press("Escape");
    await expect(itemSheet(page)).toBeHidden();
    await page.locator("#pantry-info-btn").click();
    await expect(page.locator("#pantry-info-sheet-overlay").getByRole("dialog")).toHaveAccessibleName("Your Pantry");
    await page.keyboard.press("Escape");
    await expect(page.locator("#pantry-info-sheet-overlay")).toBeHidden();
  });

  test("the cards below a deleted one glide up into its place", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await page.evaluate(() => {
      const w = window as unknown as { __moved: Set<string> };
      w.__moved = new Set();
      new MutationObserver((records) => {
        for (const r of records) {
          const li = r.target as HTMLElement;
          if (li.classList.contains("pantry-card") && li.style.transform.startsWith("translate(")) w.__moved.add(li.dataset.id ?? "");
        }
      }).observe(document.getElementById("saved-meals-list") as Node, { attributes: true, attributeFilter: ["style"], subtree: true });
    });
    await card(page, "m1").locator(".pantry-more").click();
    await page.locator("#pantry-item-delete").click();
    await expect(card(page, "m1")).toHaveCount(0);
    const moved = await page.evaluate(() => [...(window as unknown as { __moved: Set<string> }).__moved].sort());
    expect(moved).toEqual(["c1", "m2", "m3", "m4"]);
    // And they land where they belong, with nothing left on them.
    await expect.poll(() => card(page, "m2").evaluate((e) => (e as HTMLElement).style.transform)).toBe("");
  });

  test("a deleted meal is really deleted once the undo window passes", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "m1").locator(".pantry-more").click();
    await page.locator("#pantry-item-delete").click();
    await expect(card(page, "m1")).toHaveCount(0);
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /meals/:id").map((w) => w.body), { timeout: 9000 }).toEqual([{ meal: "m1" }]);
  });

  test("My Foods: the card and Edit open its editor; Delete forgets it", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await card(page, "c1").locator(".pantry-card-hit").click();
    await expect(page.locator("#custom-food-sheet")).toBeVisible();
    await expect(page.locator("#custom-food-name")).toHaveValue("Telemea");
    await page.locator("#custom-food-sheet .sheet-close, #custom-food-sheet [data-close]").first().click();
    await expect(page.locator("#custom-food-sheet")).toBeHidden();
    await card(page, "c1").locator(".pantry-more").click();
    await expect(page.locator("#pantry-item-sheet-sub")).toHaveText("Your own nutrition values for this food.");
    await expect(page.locator("#pantry-item-edit")).toContainText("Correct the values you saved");
    await page.locator("#pantry-item-delete").click();
    await expect(card(page, "c1")).toHaveCount(0);
    await expect(toast(page)).toContainText("Forgotten");
    await page.locator("#toast-action").click();
    await expect(card(page, "c1")).toHaveCount(1);
    await card(page, "c1").locator(".pantry-more").click();
    await page.locator("#pantry-item-delete").click();
    await expect(card(page, "c1")).toHaveCount(0);
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /foods/custom/:id").length, { timeout: 9000 }).toBe(1);
  });

  test("My Foods failing to load says so and the meals still show", async ({ page, api }) => {
    library(api);
    api.failing.add("GET /foods/custom");
    await openPantry(page);
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(cards(page)).toHaveCount(4);
  });

  test("the info sheet explains the screen", async ({ page, api: _api }) => {
    await openPantry(page);
    await page.locator("#pantry-info-btn").click();
    const sheet = page.locator("#pantry-info-sheet-overlay");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Everything you eat often, kept in one place");
    await expect(sheet).toContainText("My Foods");
    await expect(sheet).toContainText("Ready now");
    await sheet.locator("[data-close]").first().click();
    await expect(sheet).toBeHidden();
  });

  test("+ New creates a saved meal, a product when only Products is on; back returns to the dashboard", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await page.locator("#new-saved-meal-btn").click();
    await expect(page.locator("#manual-sheet")).toBeVisible();
    await expect(page.locator("#manual-sheet-title")).toHaveText("New saved meal");
    await page.locator("#manual-sheet [data-close='manual-sheet']").first().click();
    await expect(page.locator("#manual-sheet")).toBeHidden();
    await page.locator("#pantry-back-btn").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#view-saved")).toBeHidden();
  });
});

test.describe("the Pantry → + New", () => {
  for (const [chips, type] of [
    [["product"], "product"],
    [["meal"], "meal"],
    [["product", "meal"], "meal"],
    [[], "meal"],
  ] as const) {
    test(`with ${chips.length ? chips.join(" and ") : "no chip"} on it saves a ${type}, and logs nothing`, async ({ page, api }) => {
      library(api);
      await openPantry(page);
      for (const f of chips) await chip(page, f).click();
      await page.locator("#new-saved-meal-btn").click();
      const sheet = page.locator("#manual-sheet");
      await expect(sheet).toBeVisible();
      await sheet.locator("#manual-name").fill("Kefir");
      const field = (name: string) => sheet.locator(`.ingredient-input[data-field="${name}"]`).first();
      await field("weight_g").fill("200");
      await field("calories").fill("120");
      await sheet.locator("#manual-submit-btn").click();
      await expect(sheet).toBeHidden();
      await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals").length).toBe(1);
      expect(api.writes.find((w) => w.key === "POST /meals")?.body).toMatchObject({ name: "Kefir", type });
      expect(api.logs).toHaveLength(1); // only the earlier, unrelated one
    });
  }
});

test.describe("the Pantry in Romanian", () => {
  test.use({ lang: "ro" });
  test("the screen and the cards follow the language", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await expect(page.locator("#saved-filter-chips button")).toHaveText(["Mese", "Produse", "Alimentele mele"]);
    await expect(card(page, "m1").locator(".pantry-meta")).toHaveText("250g · P30 C40 G10");
    await expect(card(page, "c1").locator(".pantry-meta")).toContainText("100");
  });
});

test.describe("the Pantry at sign-out", () => {
  test("the next account does not see this one's library", async ({ page, api }) => {
    library(api);
    await openPantry(page);
    await expect(cards(page)).toHaveCount(5);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });
});
