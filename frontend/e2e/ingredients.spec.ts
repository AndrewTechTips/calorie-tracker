// The shared ingredient editor (manual entry, editing a log, the scan
// review), driven the way a user drives it. Written against the legacy
// js/ingredientsList.js first, so the React port has to match it.
import type { Page, Request } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

const TODAY = new Date().toISOString().slice(0, 10);
const NOW = `${TODAY}T09:00:00Z`;

async function openManual(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const sheet = page.locator("#manual-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

const rows = (page: Page, list = "#manual-ingredients-list") => page.locator(`${list} .ingredient-row`);
const fieldIn = (page: Page, row: number, name: string, list = "#manual-ingredients-list") =>
  rows(page, list).nth(row).locator(`.ingredient-input[data-field="${name}"]`).first();

/** The body of every POST /logs the app sends. */
function logBodies(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/logs")) bodies.push(r.postDataJSON());
  });
  return bodies;
}

test.describe("one ingredient (the plain form)", () => {
  test("a flat row: weight first, macros recompute calories, totals and the more-nutrients line follow", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveClass(/ingredient-row-flat/);
    // No name field, no remove/duplicate on the lone row.
    await expect(sheet.locator(".ingredient-name")).toHaveCount(0);
    await expect(sheet.locator(".ingredient-remove")).toHaveCount(0);
    await fieldIn(page, 0, "weight_g").fill("150");
    // Typed key by key: "12." must survive on its way to "12.5".
    await fieldIn(page, 0, "protein").focus();
    await page.keyboard.type("12.5");
    // A decimal survives being typed (the field is never rewritten under the cursor).
    await expect(fieldIn(page, 0, "protein")).toHaveValue("12.5");
    await fieldIn(page, 0, "carbs").fill("30");
    await fieldIn(page, 0, "fats").fill("2");
    await expect(fieldIn(page, 0, "calories")).toHaveValue("188");
    await fieldIn(page, 0, "fiber").fill("4");
    await expect(page.locator("#manual-ingredients-totals .ingredient-total-chip")).toHaveText([
      "188 Calories",
      "12.5g P",
      "30g C",
      "2g F",
      "4g Fiber",
      "150g",
    ]);
  });

  test("calories typed off a label stay when the macros are filled in after them", async ({ page, api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await sheet.locator("#manual-name").fill("Protein bar");
    await fieldIn(page, 0, "weight_g").fill("60");
    await fieldIn(page, 0, "calories").fill("198");
    await fieldIn(page, 0, "protein").fill("20");
    await fieldIn(page, 0, "carbs").fill("22");
    const note = sheet.locator(".ingredient-calories-note");
    await expect(note).toHaveCount(0); // 168: near enough
    await fieldIn(page, 0, "fats").fill("9");
    await expect(fieldIn(page, 0, "calories")).toHaveValue("198");
    await expect(note).toContainText("The macros add up to 249.");
    await note.getByRole("button", { name: "Use the macros" }).click();
    await expect(fieldIn(page, 0, "calories")).toHaveValue("249");
    await expect(note).toHaveCount(0);
    await fieldIn(page, 0, "calories").fill("198");
    await sheet.locator("#manual-submit-btn").click();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(api.logs[0]).toMatchObject({ calories: 198, protein: 20, carbs: 22, fats: 9 });
  });

  test("a resting zero clears on focus and comes back when left empty", async ({ page, api: _api }) => {
    await openApp(page);
    await openManual(page);
    const fats = fieldIn(page, 0, "fats");
    await expect(fats).toHaveValue("0");
    await fats.focus();
    await expect(fats).toHaveValue("");
    await fieldIn(page, 0, "carbs").focus();
    await expect(fats).toHaveValue("0");
  });

  test("household measures follow the name, set the weight, and a second tap clears it", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    // The lone row is named by the sheet's own name field; the chips read the
    // row's name, which is synced on submit, so the universal measures show.
    const chips = sheet.locator(".portion-chip");
    await expect(chips).toHaveCount(2);
    await expect(chips.locator(".portion-chip-grams")).toHaveText(["15g", "240g"]);
    await chips.nth(1).click();
    await expect(fieldIn(page, 0, "weight_g")).toHaveValue("240");
    await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(chips.nth(1)).toHaveClass(/is-active/);
    await chips.nth(1).click();
    await expect(fieldIn(page, 0, "weight_g")).toHaveValue("0");
    await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
    // Typing a weight near a measure lights it up.
    await fieldIn(page, 0, "weight_g").fill("17");
    await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true");
  });

  test("Scale from label: the label's numbers at its weight, rescaled to what was eaten", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await fieldIn(page, 0, "protein").fill("10");
    await fieldIn(page, 0, "carbs").fill("20");
    await fieldIn(page, 0, "fats").fill("5");
    await expect(fieldIn(page, 0, "calories")).toHaveValue("165");
    const toggle = sheet.locator(".ingredient-scale-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const ref = sheet.locator(".ingredient-scale-ref");
    await expect(ref).toBeFocused();
    await expect(sheet.locator(".ingredient-scale-status")).toHaveText("Enter both weights to scale automatically");
    // With no weight yet, "You ate" waits empty (its placeholder shows), like "Label says".
    await expect(sheet.locator(".ingredient-scale-actual")).toHaveValue("");
    await expect(ref).toHaveValue("");
    await ref.fill("100");
    await sheet.locator(".ingredient-scale-actual").fill("250");
    await expect(sheet.locator(".ingredient-scale-status")).toHaveText("×2.5 — scaled from 100g to 250g");
    await expect(fieldIn(page, 0, "protein")).toHaveValue("25");
    await expect(fieldIn(page, 0, "fats")).toHaveValue("12.5");
    await expect(fieldIn(page, 0, "calories")).toHaveValue("413");
    // The two weight fields mirror each other.
    await expect(sheet.locator('.ingredient-input-weight')).toHaveValue("250");
    await sheet.locator(".ingredient-input-weight").fill("50");
    await expect(sheet.locator(".ingredient-scale-actual")).toHaveValue("50");
    await expect(fieldIn(page, 0, "carbs")).toHaveValue("10");
    // A hand edit to a macro overrides the tool, which folds away.
    await fieldIn(page, 0, "carbs").fill("11");
    await expect(sheet.locator(".ingredient-scale-panel")).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(fieldIn(page, 0, "carbs")).toHaveValue("11");
  });
});

test.describe("several ingredients", () => {
  test("adding, duplicating and removing rows; what is sent drops an abandoned row", async ({ page, api }) => {
    const bodies = logBodies(page);
    await openApp(page);
    const sheet = await openManual(page);
    await sheet.locator("#manual-name").fill("Lunch");
    await fieldIn(page, 0, "weight_g").fill("100");
    await fieldIn(page, 0, "calories").fill("200");
    await sheet.locator("#manual-ingredients-add-btn").click();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).not.toHaveClass(/ingredient-row-flat/);
    // The new row's name field takes the next keystroke.
    await expect(rows(page).nth(1).locator(".ingredient-name")).toBeFocused();
    await page.keyboard.type("Rice");
    await fieldIn(page, 1, "weight_g").fill("165");
    await fieldIn(page, 1, "calories").fill("190");
    await expect(page.locator("#manual-ingredients-totals .chip-calories")).toHaveText("390 Calories");
    await expect(page.locator("#manual-ingredients-totals .chip-weight")).toHaveText("265g");
    // Duplicate the rice: the copy lands right after it, and keeps the
    // rescale-by-weight a seeded row has (rice has none: hand-typed).
    await rows(page).nth(1).locator(".ingredient-duplicate").click();
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(2).locator(".ingredient-name")).toHaveValue("Rice");
    // Every row's measures follow its own name, and the applied one is lit.
    await expect(rows(page).nth(1).locator(".portion-chip-grams").first()).toHaveText("165g");
    await expect(rows(page).nth(1).locator(".portion-chip").first()).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page).nth(0).locator(".portion-chip-grams").first()).toHaveText("15g");
    await expect(page.locator("#manual-ingredients-totals .chip-calories")).toHaveText("580 Calories");
    await rows(page).nth(2).locator(".ingredient-remove").click();
    await expect(rows(page)).toHaveCount(2);
    // An empty row added and left alone is not sent.
    await sheet.locator("#manual-ingredients-add-btn").click();
    await expect(rows(page)).toHaveCount(3);
    await sheet.locator("#manual-submit-btn").click();
    await expect(sheet).toBeHidden();
    await expect.poll(() => api.logs.length).toBe(1);
    const sent = bodies[0] as { calories: number; weight_g: number; ingredients: { food_name: string; weight_g: number; calories: number }[] };
    expect(sent).toMatchObject({ food_name: "Lunch", calories: 390, weight_g: 265 });
    expect(sent.ingredients.map((i) => [i.food_name, i.weight_g, i.calories])).toEqual([
      ["Ingredient", 100, 200],
      ["Rice", 165, 190],
    ]);
  });

  test("back to one row, the form is plain again; the row that stays is the one left", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await fieldIn(page, 0, "weight_g").fill("100");
    await sheet.locator("#manual-ingredients-add-btn").click();
    await rows(page).nth(1).locator(".ingredient-remove").click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveClass(/ingredient-row-flat/);
    await expect(fieldIn(page, 0, "weight_g")).toHaveValue("100");
    await sheet.locator("#manual-ingredients-add-btn").click();
    // The first row is a folded card now; open it to reach its remove.
    await rows(page).nth(0).locator(".trust-row-summary").click();
    await rows(page).nth(0).locator(".ingredient-remove").click();
    await expect(rows(page)).toHaveCount(1);
    await expect(fieldIn(page, 0, "weight_g")).toHaveValue("0");
  });
});

test.describe("the measures row", () => {
  test("a row with more measures than fit admits it scrolls, at whichever end has more (scroll hint)", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await sheet.locator("#manual-ingredients-add-btn").click();
    await page.keyboard.type("chicken rice bread soup");
    // A duplicate re-renders every row (the legacy editor only then read a new name).
    await rows(page).nth(1).locator(".ingredient-duplicate").click();
    // The specific measures come first, and the row starts at its start.
    await expect(rows(page).nth(1).locator(".portion-chip-grams").first()).toHaveText("165g");
    const scroller = rows(page).nth(1).locator(".portion-chips-scroller");
    await expect(rows(page).nth(1).locator(".portion-chip")).toHaveCount(6);
    await expect(scroller).toHaveClass(/has-scroll-end/);
    await expect(scroller).not.toHaveClass(/has-scroll-start/);
    await scroller.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      el.dispatchEvent(new Event("scroll"));
    });
    await expect(scroller).toHaveClass(/has-scroll-start/);
    await expect(scroller).not.toHaveClass(/has-scroll-end/);
  });
});

test.describe("editing what is already logged", () => {
  test("a seeded row rescales from its own numbers when the weight changes", async ({ page, api }) => {
    api.logs = [
      {
        id: "a",
        food_name: "Chicken and rice",
        weight_g: 200,
        calories: 300,
        protein: 30,
        carbs: 25,
        fats: 8,
        fiber: 2,
        source: "manual",
        saved_meal_id: null,
        log_date: TODAY,
        logged_at: NOW,
        ingredients: [{ food_name: "Chicken and rice", weight_g: 200, calories: 300, protein: 30, carbs: 25, fats: 8, fiber: 2, sugar: 1, sodium: 300, macro_source: "usda" }],
      },
    ] as typeof api.logs;
    await openApp(page);
    await page.locator('.journal-card[data-id="a"] .journal-card-content').first().click();
    const sheet = page.locator("#manual-sheet");
    await expect(sheet).toBeVisible();
    // A lone database row still shows where its numbers came from.
    await expect(sheet.locator(".ingredient-flat-provenance .provenance-chip")).toHaveAttribute("aria-label", "Verified Match");
    await fieldIn(page, 0, "weight_g").fill("100");
    await expect(fieldIn(page, 0, "calories")).toHaveValue("150");
    await expect(fieldIn(page, 0, "protein")).toHaveValue("15");
    await expect(fieldIn(page, 0, "fats")).toHaveValue("4");
    await expect(page.locator("#manual-detail-sugar")).toHaveText("0.5g");
    await expect(page.locator("#manual-detail-sodium")).toHaveText("150mg");
  });
});

test.describe("the scan review: one card per food", () => {
  test("collapsed cards summarise each food, open to edit it, and the summary keeps up", async ({ page, api }) => {
    api.describeResult = {
      food_name: "Omelette with toast",
      weight_g: 180,
      calories: 320,
      protein: 19,
      carbs: 18,
      fats: 19,
      fiber: 2,
      sugar: 3,
      sodium: 400,
      ingredients: [
        { food_name: "Omelette (2 eggs)", weight_g: 120, calories: 200, protein: 14, carbs: 1, fats: 15, fiber: 0, sugar: 1, sodium: 180, macro_source: "ai_estimate" },
        { food_name: "Toast", weight_g: 60, calories: 120, protein: 5, carbs: 17, fats: 4, fiber: 2, sugar: 2, sodium: 220, macro_source: "user_custom" },
      ],
    };
    await openApp(page);
    await page.locator('#journal-empty-actions [data-scan-mode="describe"]').click();
    await page.locator("#scan-describe-text").fill("two eggs and a slice of toast");
    await page.locator("#scan-analyze-btn").click();
    const list = "#scan-ingredients-list";
    const cards = page.locator(`${list} .trust-row`);
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0).locator(".trust-name")).toHaveText("Omelette (2 eggs)");
    await expect(cards.nth(0).locator(".trust-weight")).toHaveText("120g · AI estimate");
    await expect(cards.nth(1).locator(".trust-weight")).toHaveText("60g · Your label");
    await expect(cards.nth(0).locator(".trust-cal")).toHaveText("200");
    await expect(cards.nth(0).locator(".trust-glyph")).toHaveClass(/estimate/);
    await expect(cards.nth(1).locator(".trust-glyph")).toHaveClass(/custom/);
    // The bar's segments are proportional to the grams.
    await expect(cards.nth(0).locator(".trust-bar-protein")).toHaveCSS("flex-grow", "14");
    await expect(cards.nth(0).locator(".trust-bar-fats")).toHaveCSS("flex-grow", "15");
    await expect(page.locator("#scan-nutri-calories")).toHaveText("320");

    const summary = cards.nth(0).locator(".trust-row-summary");
    await expect(summary).toHaveAttribute("aria-expanded", "false");
    await summary.click();
    await expect(cards.nth(0)).toHaveClass(/expanded/);
    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(cards.nth(0).locator(".ingredient-name")).toHaveValue("Omelette (2 eggs)");
    await fieldIn(page, 0, "weight_g", list).fill("60");
    // Rescaled from the scan's own numbers, and the summary follows.
    await expect(fieldIn(page, 0, "calories", list)).toHaveValue("100");
    await expect(cards.nth(0).locator(".trust-cal")).toHaveText("100");
    await expect(cards.nth(0).locator(".trust-weight")).toHaveText("60g · AI estimate");
    await expect(cards.nth(0).locator(".trust-bar-protein")).toHaveCSS("flex-grow", "7");
    await expect(page.locator("#scan-nutri-calories")).toHaveText("220");
    await cards.nth(0).locator(".ingredient-name").fill("Eggs");
    await expect(cards.nth(0).locator(".trust-name")).toHaveText("Eggs");
    await summary.click();
    await expect(cards.nth(0)).not.toHaveClass(/expanded/);
    // An added row opens ready to type into.
    await page.locator("#scan-ingredients-add-btn").click();
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(2)).toHaveClass(/expanded/);
    await expect(cards.nth(2).locator(".trust-name")).toHaveText("Ingredient");
    await expect(cards.nth(2).locator(".ingredient-name")).toBeFocused();
  });
});

test.describe("the manual draft", () => {
  test("a fresh entry survives a reload, and Cancel forgets it", async ({ page, api: _api }) => {
    await openApp(page);
    const sheet = await openManual(page);
    await sheet.locator("#manual-name").fill("Soup");
    await sheet.locator("#manual-ingredients-add-btn").click();
    await page.keyboard.type("Bread");
    await fieldIn(page, 1, "weight_g").fill("35");
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await openManual(page);
    await expect(page.locator("#manual-name")).toHaveValue("Soup");
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(1).locator(".ingredient-name")).toHaveValue("Bread");
    await expect(fieldIn(page, 1, "weight_g")).toHaveValue("35");
    await page.locator('#manual-sheet [data-close="manual-sheet"]').first().click();
    await expect(page.locator("#manual-sheet")).toBeHidden();
    await openManual(page);
    await expect(page.locator("#manual-name")).toHaveValue("");
    await expect(rows(page)).toHaveCount(1);
  });
});
