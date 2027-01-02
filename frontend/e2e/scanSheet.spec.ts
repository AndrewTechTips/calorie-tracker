// The scan sheet end to end: a photo (picked or taken), a description, a
// barcode, a product attached to a meal, voice input, the review form and what
// it logs, the on-device answer cache, the error copy, the draft, and the End
// Day lock. The camera, the barcode reader and speech are stand-ins
// (./scanDevices).
import type { Page, Request } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";
import { type DeviceOptions, installDevices, photo } from "./scanDevices";

type Schemas = components["schemas"];

const sheet = (page: Page) => page.locator("#scan-sheet");
const toast = (page: Page) => page.locator("#toast");
const tab = (page: Page, mode: string) => page.locator(`.scan-mode-tab[data-mode="${mode}"]`);
const err = (page: Page) => page.locator("#scan-error");
const rows = (page: Page) => page.locator("#scan-ingredients-list .ingredient-row");
const confirm = (page: Page) => page.locator("#scan-confirm-btn");

async function open(page: Page, devices: DeviceOptions = {}) {
  await installDevices(page, devices);
  await openApp(page);
  await page.locator("#fab-add").click();
  await page.locator("#opt-scan").click();
  await expect(sheet(page)).toBeVisible();
}

function logBodies(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/logs")) bodies.push(r.postDataJSON());
  });
  return bodies;
}

const product = (over: Partial<Schemas["ScanResult"]> = {}) =>
  ({
    food_name: "Greek yogurt 2%",
    brand: "Olympus",
    image_url: null,
    weight_g: 100,
    calories: 73,
    protein: 10,
    carbs: 4,
    fats: 2,
    fiber: 0,
    sugar: 4,
    sodium: 40,
    confidence_note: null,
    ingredients: [],
    ...over,
  }) as Schemas["ScanResult"];

async function describe(page: Page, text: string) {
  await tab(page, "describe").click();
  await page.locator("#scan-describe-text").fill(text);
  await page.locator("#scan-analyze-btn").click();
}

test.describe("a photo", () => {
  test("a picked photo is resized, analyzed, reviewed and logged with its thumbnail", async ({ page, api }) => {
    const bodies = logBodies(page);
    await open(page);
    await expect(tab(page, "photo")).toHaveClass(/active/);
    await expect(tab(page, "photo")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#dropzone-label")).toHaveText("Tap to choose a photo");
    await expect(page.locator("#scan-analyze-btn")).toHaveText("Analyze photo");
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 2000, 1500));
    await expect(page.locator("#scan-preview")).toBeVisible();
    await expect(page.locator("#photo-source-row")).toBeHidden();
    // Resized to the 1280px cap before it is ever uploaded.
    await expect.poll(() => page.locator("#scan-preview").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1280);
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator("#scan-context").fill("no oil");
    await page.locator("#scan-analyze-btn").click();

    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await expect(page.locator("#scan-upload-stage")).toBeHidden();
    await expect(page.locator("#scan-result-name")).toHaveValue("Chicken and rice");
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator("#scan-hero-calories")).toHaveText("520");
    await expect(page.locator("#scan-hero-weight")).toHaveText("350g total");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Mixed Sources");
    await expect(page.locator("#scan-confidence-badge")).toHaveClass(/confidence-mixed/);
    await expect(page.locator("#scan-confidence-note")).toHaveText(
      "No verified database match — this is the AI's own estimate. Double-check it or edit with the label's numbers.",
    );
    await expect(page.locator("#scan-bento-protein")).toHaveText("42g");
    // Each bar is that macro's calories against the largest: carbs 232 kcal,
    // protein 168, fats 99.
    await expect(page.locator("#scan-bento-carbs-bar")).toHaveAttribute("style", /width: 100%/);
    await expect(page.locator("#scan-bento-protein-bar")).toHaveAttribute("style", /width: 72%/);
    await expect(page.locator("#scan-bento-fats-bar")).toHaveAttribute("style", /width: 43%/);
    await expect(page.locator("#scan-bento-fiber-sub")).toHaveText("≈10% of a 30g/day guideline");
    await expect(page.locator("#scan-micro-sodium")).toHaveText("380mg");
    await page.locator("#scan-nutrient-detail summary").click();
    await expect(page.locator("#scan-nutri-serving")).toHaveText("Serving size 350g");
    await expect(page.locator("#scan-nutri-provenance")).toHaveText("1 of 2 ingredients database-verified");
    await expect(page.locator("#scan-cache-badge")).toBeHidden();
    await expect(page.locator("#scan-product-header")).toBeHidden();
    await expect(confirm(page)).toHaveText("Confirm & log");

    await page.locator('#scan-workout-tag [data-type="pre_workout"]').click();
    await confirm(page).click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ food_name: "Chicken and rice", source: "ai", calories: 520, weight_g: 350, workout_tag: "pre_workout" });
    expect((bodies[0]?.ingredients as unknown[]).length).toBe(2);
    expect(bodies[0]).toMatchObject({ log_date: new Date().toISOString().slice(0, 10) });
    // The card keeps its optimistic DOM key; the photo is found by the real id.
    await expect(page.locator("#log-list .journal-card-photo")).toHaveAttribute("src", /^blob:/);
  });

  test("the same photo and context again is answered from the device, and says so", async ({ page, api }) => {
    await open(page);
    const file = await photo(page, 800, 600);
    await page.locator("#scan-file-input").setInputFiles(file);
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await page.locator("#scan-file-input").setInputFiles(file);
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await expect(page.locator("#scan-cache-badge")).toBeVisible();
    expect(api.calls.filter((c) => c === "POST /scan")).toHaveLength(1);
    // A different context is a different question.
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await page.locator("#scan-file-input").setInputFiles(file);
    await page.locator("#scan-context").fill("extra sauce");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await expect(page.locator("#scan-cache-badge")).toBeHidden();
    expect(api.calls.filter((c) => c === "POST /scan")).toHaveLength(2);
  });

  test("the in-page camera takes a photo, and its close button goes back", async ({ page, api: _api }) => {
    await open(page);
    await page.locator("#open-photo-camera-btn").click();
    await expect(page.locator("#photo-camera-viewport")).toBeVisible();
    await expect(page.locator("#photo-source-row")).toBeHidden();
    await page.locator("#photo-camera-close-btn").click();
    await expect(page.locator("#photo-camera-viewport")).toBeHidden();
    await expect(page.locator("#photo-source-row")).toBeVisible();
    await page.locator("#open-photo-camera-btn").click();
    await expect.poll(() => page.locator("#photo-camera-video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
    await page.locator("#photo-capture-btn").click();
    await expect(page.locator("#scan-preview")).toBeVisible();
    await expect(page.locator("#photo-camera-viewport")).toBeHidden();
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
  });

  test("a camera that is refused says so", async ({ page, api: _api }) => {
    await open(page, { camera: false });
    await page.locator("#open-photo-camera-btn").click();
    await expect(err(page)).toBeVisible();
    await expect(page.locator("#photo-camera-viewport")).toBeHidden();
  });

  for (const [name, failure, copy] of [
    ["capacity", { status: 503, headers: { "X-AI-Error": "capacity" } }, "AI scanning is at capacity right now. Try again a bit later, or log manually."],
    ["a timeout", { status: 503, headers: { "X-AI-Error": "timeout" } }, "The AI didn't finish analyzing that photo this time. It didn't count against your scans — please try again."],
    ["no food", { status: 422 }, "Couldn't identify food in that photo — try a clearer shot of your plate, or type a quick description instead."],
  ] as const) {
    test(`a photo the AI fails on (${name}) explains itself and keeps the photo`, async ({ page, api }) => {
      api.failWith.set("POST /scan", failure);
      await open(page);
      await page.locator("#scan-file-input").setInputFiles(await photo(page, 600, 400));
      await page.locator("#scan-analyze-btn").click();
      await expect(err(page)).toHaveText(copy);
      await expect(page.locator("#scan-upload-stage")).toBeVisible();
      await expect(page.locator("#scan-preview")).toBeVisible();
      await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    });
  }
});

test.describe("a description", () => {
  test("counts, enables, estimates, and logs with a favorite and its timing", async ({ page, api }) => {
    const bodies = logBodies(page);
    await open(page);
    await tab(page, "describe").click();
    await expect(page.locator("#scan-describe-mode")).toBeVisible();
    await expect(page.locator("#scan-photo-mode")).toBeHidden();
    await expect(page.locator("#scan-analyze-btn")).toHaveText("Analyze description");
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await page.locator("#scan-describe-text").fill("two eggs and toast");
    await expect(page.locator("#scan-describe-count")).toHaveText("18 / 800");
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator("#scan-describe-text").fill("   ");
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await page.locator("#scan-describe-text").fill("two eggs and toast");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-name")).toHaveValue("Omelette with toast");
    await expect(rows(page)).toHaveCount(2);
    await page.locator('#scan-workout-tag [data-type="post_workout"]').click();
    await expect(page.locator("#scan-favorite-type")).toBeHidden();
    await page.locator("#scan-save-favorite-row").click();
    await expect(page.locator("#scan-favorite-type")).toBeVisible();
    await page.locator('#scan-favorite-type [data-type="product"]').click();
    await confirm(page).click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ food_name: "Omelette with toast", source: "ai", workout_tag: "post_workout", calories: 320 });
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals").length).toBe(1);
    expect(api.writes.find((w) => w.key === "POST /meals")?.body).toMatchObject({ name: "Omelette with toast", type: "product" });
  });

  for (const [name, failure, copy] of [
    ["charged", { status: 503, headers: { "X-AI-Error": "timeout", "X-AI-Charged": "1" } }, "The AI didn't finish estimating that meal. You've had several failed attempts today, so this one counted as a description — try again, or log this meal another way."],
    ["a 503 with no cause", { status: 503 }, "The AI didn't finish estimating that meal this time. It didn't count against your scans — please try again."],
    ["no food", { status: 422 }, "Couldn't quite figure out the food in that description — try rephrasing it, or log the details manually."],
    ["the daily cap", { status: 429, detail: "Daily limit reached" }, "You've used all of today's AI meal descriptions. They reset at midnight UTC — you can still log this meal from a photo, a saved meal, or manually."],
    ["a server error", { status: 500 }, "Couldn't process that description right now. Give it another try."],
  ] as const) {
    test(`a description the AI fails on (${name}) explains itself and keeps the text`, async ({ page, api }) => {
      api.failWith.set("POST /scan/describe", failure);
      await open(page);
      await describe(page, "a bowl of soup");
      await expect(err(page)).toHaveText(copy);
      await expect(page.locator("#scan-describe-text")).toHaveValue("a bowl of soup");
      await expect(page.locator("#scan-result-stage")).toBeHidden();
    });
  }

  test("the same description again comes from the device", async ({ page, api }) => {
    await open(page);
    await describe(page, "Two  eggs");
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await describe(page, "two eggs");
    await expect(page.locator("#scan-cache-badge")).toBeVisible();
    expect(api.calls.filter((c) => c === "POST /scan/describe")).toHaveLength(1);
  });

  test("survives the page being reloaded, which reopens the sheet; Cancel forgets it", async ({ page, api: _api }) => {
    await open(page);
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("leftover pasta");
    await page.reload();
    await expect(sheet(page)).toBeVisible();
    await expect(tab(page, "describe")).toHaveClass(/active/);
    await expect(page.locator("#scan-describe-text")).toHaveValue("leftover pasta");
    await expect(page.locator("#scan-describe-count")).toHaveText("14 / 800");
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(sheet(page)).toBeHidden();
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await expect(tab(page, "photo")).toHaveClass(/active/);
    await tab(page, "describe").click();
    await expect(page.locator("#scan-describe-text")).toHaveValue("");
  });
});

test.describe("the review", () => {
  test("opening an ingredient to look at it is not an edit", async ({ page, api }) => {
    await open(page);
    api.describeResult = { ...api.scanResult };
    await describe(page, "eggs");
    const label = page.locator("#scan-confidence-label");
    const row = rows(page).nth(1);
    await row.locator(".trust-row-summary").click();
    await expect(row).toHaveClass(/expanded/);
    await expect(label).toHaveText("Mixed Sources");
    await expect(page.locator("#scan-confidence-note")).not.toContainText("You edited this");
    await row.locator('.ingredient-input[data-field="weight_g"]').fill("150");
    await expect(label).toHaveText("Manually Verified");
  });

  test("an edit makes it the user's own number; no weight is refused", async ({ page, api }) => {
    await open(page);
    api.describeResult = { ...api.scanResult };
    await describe(page, "eggs");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Mixed Sources");
    await page.locator("#scan-result-name").fill("Eggs on toast");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Manually Verified");
    await expect(page.locator("#scan-confidence-badge")).toHaveClass(/confidence-db-verified/);
    await expect(page.locator("#scan-confidence-note")).toHaveText("You edited this — treated as an exact value, not an AI estimate.");
    for (const i of [0, 1]) await rows(page).nth(i).locator('.ingredient-input[data-field="weight_g"]').fill("0");
    await confirm(page).click();
    await expect(toast(page)).toContainText("Enter a weight for at least one ingredient");
    await expect(sheet(page)).toBeVisible();
    expect(api.logs).toHaveLength(0);
  });

  test("a figure put right before logging is sent as the user's own, and is said to be kept", async ({ page, api }) => {
    await open(page);
    api.describeResult = { ...api.scanResult };
    api.customFoodSaved = true;
    await describe(page, "eggs");
    const input = (row: number, name: string) => rows(page).nth(row).locator(`.ingredient-input[data-field="${name}"]`).first();
    await input(0, "weight_g").fill("77");
    // Folded rows open for the figures.
    if (!(await input(1, "protein").isVisible())) await rows(page).nth(1).locator("[aria-expanded]").first().click();
    await input(1, "protein").fill("9");
    const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/logs"));
    await confirm(page).click();
    expect((await sent).postDataJSON().corrected).toEqual([1]);
    await expect(toast(page)).toContainText("we'll use your values for this food next time", { timeout: 15_000 });
  });

  test("adding a row is an edit too", async ({ page, api }) => {
    api.describeResult = { ...api.scanResult };
    await open(page);
    await describe(page, "dinner");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Mixed Sources");
    await page.locator("#scan-ingredients-add-btn").click();
    await expect(page.locator("#scan-confidence-label")).toHaveText("Manually Verified");
  });

  test("a reopened sheet forgets the last review's favorite and timing", async ({ page, api: _api }) => {
    await open(page);
    await describe(page, "eggs");
    await page.locator('#scan-workout-tag [data-type="post_workout"]').click();
    await page.locator("#scan-save-favorite-row").click();
    await page.locator('#scan-favorite-type [data-type="product"]').click();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await describe(page, "toast");
    await expect(page.locator("#scan-save-favorite")).not.toBeChecked();
    await expect(page.locator("#scan-favorite-type")).toBeHidden();
    await expect(page.locator('#scan-workout-tag [data-type="regular"]')).toHaveClass(/active/);
  });

  for (const [name, result, label, tier, note] of [
    [
      "every ingredient verified",
      { ingredients: [{ food_name: "Rice", weight_g: 200, calories: 260, protein: 5, carbs: 56, fats: 1, fiber: 1, macro_source: "usda" }] },
      "Database Verified",
      "db-verified",
      null,
    ],
    [
      "the model's own doubt",
      { confidence_note: "The photo is blurry, rough estimate.", ingredients: [{ food_name: "Rice", weight_g: 200, calories: 260, protein: 5, carbs: 56, fats: 1, fiber: 1, macro_source: "usda" }] },
      "Low Confidence",
      "uncertain",
      "The photo is blurry, rough estimate.",
    ],
    [
      "nothing verified",
      { ingredients: [{ food_name: "Stew", weight_g: 300, calories: 400, protein: 20, carbs: 30, fats: 20, fiber: 4, macro_source: "ai_estimate" }] },
      "AI Estimated",
      "ai-estimated",
      "No verified database match — this is the AI's own estimate. Double-check it or edit with the label's numbers.",
    ],
  ] as const) {
    test(`says how far to trust it: ${name}`, async ({ page, api }) => {
      api.describeResult = { food_name: "Dinner", weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, confidence_note: null, ...result } as unknown as Schemas["ScanResult"];
      await open(page);
      await describe(page, "dinner");
      await expect(page.locator("#scan-confidence-label")).toHaveText(label);
      await expect(page.locator("#scan-confidence-badge")).toHaveClass(new RegExp(`confidence-${tier}`));
      await expect(page.locator("#scan-hero-halo")).toHaveClass(new RegExp(`confidence-${tier}`));
      if (note) await expect(page.locator("#scan-confidence-note")).toHaveText(note);
      else await expect(page.locator("#scan-confidence-note")).toBeHidden();
    });
  }

  test("the trust info button explains the badges", async ({ page, api: _api }) => {
    await open(page);
    await describe(page, "eggs");
    await page.locator("#scan-trust-info-btn").click();
    const trust = page.getByRole("dialog", { name: "Trust Tiers" });
    await expect(trust).toBeVisible();
    await expect(trust.locator(".trust-info-row")).toHaveCount(4);
    // Closing it, however, goes back to the answer, still the AI's own.
    const badge = await page.locator("#scan-confidence-label").textContent();
    await trust.getByRole("button", { name: "Close" }).click();
    await expect(trust).toBeHidden();
    await page.locator("#scan-trust-info-btn").click();
    await expect(trust).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trust).toBeHidden();
    await expect(page.locator("#scan-result-form")).toBeVisible();
    await expect(page.locator("#scan-confidence-label")).toHaveText(badge ?? "");
  });
});

test.describe("a barcode", () => {
  test("a code held steady is looked up and reviewed as a verified match", async ({ page, api }) => {
    const bodies = logBodies(page);
    api.barcodes["5201234567890"] = product();
    await open(page);
    await tab(page, "barcode").click();
    await expect(page.locator("#scan-barcode-mode")).toBeVisible();
    await expect(page.locator("#scan-analyze-btn")).toBeHidden();
    await expect(page.locator("#scan-attach-section")).toBeHidden();
    await expect(page.locator("#barcode-hint")).toHaveText("Point your camera at a barcode");
    await page.evaluate(() => {
      window.__barcode = "5201234567890";
    });
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await expect(page.locator("#scan-result-name")).toHaveValue("Greek yogurt 2%");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Verified Match");
    await expect(page.locator("#scan-confidence-badge")).toHaveClass(/confidence-verified/);
    await expect(page.locator("#scan-product-header")).toBeVisible();
    await expect(page.locator("#scan-product-brand")).toHaveText("Olympus");
    await expect(page.locator("#scan-hero-calories")).toHaveText("73");
    // Editing a verified match does not make it any more verified.
    await page.locator("#scan-result-name").fill("Yogurt");
    await expect(page.locator("#scan-confidence-label")).toHaveText("Verified Match");
    await confirm(page).click();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ food_name: "Yogurt", source: "ai", calories: 73 });
  });

  test("an unknown code says so and the camera keeps looking", async ({ page, api }) => {
    api.barcodes["4000000000001"] = product({ food_name: "Oat drink", brand: null });
    await open(page);
    await tab(page, "barcode").click();
    await page.evaluate(() => {
      window.__barcode = "1111111111111";
    });
    await expect(err(page)).toHaveText(
      "This product isn't in our barcode database yet. Try the Photo or Describe tab instead — it only takes a few seconds.",
    );
    await page.evaluate(() => {
      window.__barcode = "4000000000001";
    });
    await expect(page.locator("#scan-result-name")).toHaveValue("Oat drink");
    await expect(page.locator("#scan-product-header")).toBeHidden();
  });

  test("after 8 s with no code the hint turns actionable, and is back to normal next time", async ({ page, api: _api }) => {
    await page.clock.install();
    await open(page);
    await tab(page, "barcode").click();
    await expect(page.locator("#barcode-hint")).toHaveText("Point your camera at a barcode");
    await page.clock.runFor(8100);
    await expect(page.locator("#barcode-hint")).toHaveText("Still searching… try better lighting, hold steady, or enter it manually.");
    await tab(page, "photo").click();
    await tab(page, "barcode").click();
    await expect(page.locator("#barcode-hint")).toHaveText("Point your camera at a barcode");
  });

  test("a browser with no barcode reader says so", async ({ page, api: _api }) => {
    await open(page, { barcode: false });
    await tab(page, "barcode").click();
    await expect(err(page)).toHaveText("Barcode scanning isn't supported in this browser. Try AI photo scan or manual entry instead.");
  });

  test("its close button goes back to Photo", async ({ page, api: _api }) => {
    await open(page);
    await tab(page, "barcode").click();
    await page.locator("#scan-barcode-close-btn").click();
    await expect(tab(page, "photo")).toHaveClass(/active/);
    await expect(page.locator("#scan-barcode-mode")).toBeHidden();
  });
});

test.describe("a product attached to a meal", () => {
  test("is weighed, previewed, sent with the description, and can be removed", async ({ page, api }) => {
    api.barcodes["5201234567890"] = product();
    const describeBodies: Record<string, unknown>[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/scan/describe")) describeBodies.push(r.postDataJSON());
    });
    await open(page);
    await tab(page, "describe").click();
    await page.locator("#scan-attach-btn").click();
    await expect(page.locator("#scan-attach-camera-stage")).toBeVisible();
    await expect(page.locator("#scan-upload-stage")).toBeHidden();
    await page.evaluate(() => {
      window.__barcode = "5201234567890";
    });
    await expect(page.locator("#scan-attach-confirm-stage")).toBeVisible();
    await expect(page.locator("#scan-attach-confirm-name")).toHaveText("Greek yogurt 2%");
    await expect(page.locator("#scan-attach-confirm-weight")).toHaveValue("100");
    await expect(page.locator("#scan-attach-confirm-macros")).toHaveText("73 Calories · 10g P · 4g C · 2g F");
    await page.locator("#scan-attach-confirm-weight").fill("200");
    await expect(page.locator("#scan-attach-confirm-macros")).toHaveText("146 Calories · 20g P · 8g C · 4g F");
    await page.locator("#scan-attach-confirm-add-btn").click();
    await expect(page.locator("#scan-upload-stage")).toBeVisible();
    await expect(page.locator(".attached-item-chip")).toHaveCount(1);
    await expect(page.locator(".attached-item-chip")).toContainText("Greek yogurt 2%");
    await expect(page.locator(".attached-item-chip")).toContainText("200g · 146 kcal");
    // An attached product alone is enough to analyze.
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator("#scan-describe-text").fill("and a banana");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    expect(describeBodies[0]).toMatchObject({
      description: "and a banana",
      attached_items: [{ food_name: "Greek yogurt 2%", weight_g: 200, calories: 146, protein: 20 }],
    });
  });

  test("a chip's × removes it; a zero weight becomes the 1 g floor; Cancel adds nothing", async ({ page, api }) => {
    api.barcodes["5201234567890"] = product();
    await open(page);
    await page.locator("#scan-attach-btn").click();
    await page.evaluate(() => {
      window.__barcode = "5201234567890";
    });
    // The number guard (src/lib/numberInputs.ts) lifts a value under the field's min on blur.
    await page.locator("#scan-attach-confirm-weight").fill("0");
    await page.locator("#scan-attach-confirm-weight").blur();
    await expect(page.locator("#scan-attach-confirm-weight")).toHaveValue("1");
    await page.locator("#scan-attach-confirm-cancel-btn").click();
    await expect(page.locator(".attached-item-chip")).toHaveCount(0);
    await page.locator("#scan-attach-btn").click();
    await page.locator("#scan-attach-confirm-add-btn").click();
    await expect(page.locator(".attached-item-chip")).toHaveCount(1);
    await page.locator(".attached-item-remove").click();
    await expect(page.locator(".attached-item-chip")).toHaveCount(0);
  });

  test("an unknown code says so on the camera, and Cancel goes back", async ({ page, api: _api }) => {
    await open(page);
    await page.locator("#scan-attach-btn").click();
    await page.evaluate(() => {
      window.__barcode = "1111111111111";
    });
    await expect(page.locator("#scan-attach-camera-error")).toHaveText("No product found for that barcode.");
    await page.locator("#scan-attach-camera-cancel-btn").click();
    await expect(page.locator("#scan-attach-camera-stage")).toBeHidden();
    await expect(page.locator("#scan-upload-stage")).toBeVisible();
  });
});

test.describe("voice", () => {
  test("dictates into the description, after what was typed, in the app's language", async ({ page, api: _api }) => {
    await open(page);
    await tab(page, "describe").click();
    await expect(page.locator("#scan-mic-btn")).toBeVisible();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-mic-btn").click();
    await expect(page.locator("#scan-mic-btn")).toHaveClass(/listening/);
    await expect(page.locator("#scan-mic-hint")).toBeVisible();
    expect(await page.evaluate(() => window.__speech.lang)).toBe("en-US");
    await page.evaluate(() => window.__speech.say("and toast"));
    await expect(page.locator("#scan-describe-text")).toHaveValue("eggs and toast");
    await expect(page.locator("#scan-describe-count")).toHaveText("14 / 800");
    await expect(page.locator("#scan-mic-btn")).not.toHaveClass(/listening/);
    await expect(page.locator("#scan-mic-hint")).toBeHidden();
  });

  test("a refused microphone says so; the photo's context field has its own", async ({ page, api: _api }) => {
    await open(page);
    await expect(page.locator("#scan-photo-mic-btn")).toBeVisible();
    await page.locator("#scan-photo-mic-btn").click();
    await expect(page.locator("#scan-photo-mic-hint")).toBeVisible();
    await page.evaluate(() => window.__speech.fail("not-allowed"));
    await expect(err(page)).toBeVisible();
    await expect(page.locator("#scan-photo-mic-hint")).toBeHidden();
  });

  test("is not offered by a browser without speech", async ({ page, api: _api }) => {
    await open(page, { speech: false });
    await expect(page.locator("#scan-photo-mic-btn")).toBeHidden();
    await tab(page, "describe").click();
    await expect(page.locator("#scan-mic-btn")).toBeHidden();
  });
});

test.describe("the End Day lock", () => {
  test("an ended today cannot be scanned into", async ({ page, api }) => {
    api.day.ended = true;
    await installDevices(page);
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-scan").click();
    await expect(toast(page)).toContainText("Day is ended — reopen it to add food.");
    await expect(sheet(page)).toBeHidden();
  });
});
